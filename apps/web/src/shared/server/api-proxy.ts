import {
  ApiErrorSchema,
  EXPECTED_USER_HEADER,
  TokenPairSchema,
  UPLOAD_OFFSET_HEADER,
  type TokenPair,
} from '@ftth/shared';
import { isTrustedProxyMutation } from '@/features/auth/model/csrf-guard';

/**
 * BFF proxy for project-scoped API calls. The browser sends only its httpOnly session cookies;
 * this module adds the Bearer token, refreshes it once when missing/expired, and streams request
 * and response bodies (uploads of 100 MB and file downloads are never buffered).
 */

export interface SessionStore {
  accessToken(): string | undefined;
  refreshToken(): string | undefined;
  save(pair: TokenPair): void;
  clear(): void;
}

export interface ProxyDeps {
  /** Base URL of the API without trailing slash. */
  apiUrl: string;
  fetchImpl?: typeof fetch;
  session: SessionStore;
  /** Maps the catch-all segments to an upstream path (null = not exposed). Default: `upstreamPath`. */
  resolvePath?: (segments: readonly string[]) => string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_SEGMENT = /^[A-Za-z0-9._~-]{1,128}$/;
/** Resources a project-scoped proxied call may reach (everything else is not exposed). */
const ALLOWED_RESOURCES = new Set([
  'work-orders',
  'cad-files',
  // ADR-049 part B: drawings per site and the checklist of a site.
  'site-drawings',
  'sites',
  'design-revisions',
  'contract',
  'contractors',
  'asbuilt',
  // Supervisor GPS point proposals: list, photo, accept / reject (ADR-037).
  'gps-proposals',
  // ADR-059: read-only list of recorded updates and their photos.
  'execution-updates',
  // ADR-063 part 4: client certificates (options, drafts, issue, revisions, client approval).
  'certificates',
]);
// ADR-063: the line review decisions have their own resource (POST only, see `reviewMethodOk`).
const REVIEW_RESOURCE = 'execution-review';
const CABINET_MATERIALS = 'cabinet-materials';
// ADR-063 part 6: contractor certificates are a strict allow-list of routes (see below).
const CONTRACTOR_CERTIFICATES = 'contractor-certificates';
// ADR-067: the recording screen of the web uses the same sync contract as the phone.
const SYNC_RESOURCE = 'sync';
// ADR-068 / ADR-089: the cross-connection sheets are three exact GET routes.
const CROSS_CONNECTION = 'cross-connection';
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

// `range` lets PMTiles clients read byte ranges of `…/tiles.pmtiles` (the API answers 206).
const FORWARDED_REQUEST_HEADERS = [
  'content-type',
  'content-length',
  'accept',
  'accept-language',
  'range',
  // ADR-067: the resumable photo upload tells the server where a chunk goes.
  UPLOAD_OFFSET_HEADER,
];
const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-disposition',
  'etag',
  'last-modified',
  'content-range',
  'accept-ranges',
];

function errorResponse(status: number, code: string, message: string): Response {
  return Response.json({ code, message }, { status, headers: { 'cache-control': 'no-store' } });
}

/**
 * ADR-054: only `[p, 'supervisor-sites']` (GET) and `[p, 'supervisors', <uuid>, 'sites']` (PUT)
 * are exposed; the method is checked by `supervisorSitesMethodOk`.
 */
function supervisorSitesPath(segments: readonly string[]): string | null {
  const [projectId, resource, userId, tail, extra] = segments;
  if (resource === 'supervisor-sites' && segments.length === 2) {
    return `/projects/${projectId}/supervisor-sites`;
  }
  if (
    resource === 'supervisors' &&
    tail === 'sites' &&
    extra === undefined &&
    userId !== undefined &&
    UUID.test(userId)
  ) {
    return `/projects/${projectId}/supervisors/${userId}/sites`;
  }
  return null;
}

function supervisorSitesMethodOk(segments: readonly string[], method: string): boolean {
  if (segments[1] === 'supervisor-sites') return method === 'GET';
  if (segments[1] === 'supervisors') return method === 'PUT';
  return true;
}

/** ADR-063: `[p, 'execution-review', 'decisions']` (POST) is the only review route (ADR-066: none for materials). */
function reviewPath(segments: readonly string[]): string | null {
  const [projectId, , tail] = segments;
  return segments.length === 3 && tail === 'decisions'
    ? `/projects/${projectId}/execution-review/decisions`
    : null;
}

/** ADR-065 7-B: `[p, 'cabinet-materials']` (GET) is the only route of this resource. */
function cabinetMaterialsPath(segments: readonly string[]): string | null {
  return segments.length === 2 ? `/projects/${segments[0]}/cabinet-materials` : null;
}

/**
 * ADR-063: recorded updates are read-only (GET: list and photos) except the supervisor's
 * correction `[p, 'execution-updates', <uuid>, 'lines', <n>, 'correction']` (PUT; ADR-066: it
 * carries the line's materials too); decisions are POST only; cabinet warnings GET only.
 */
function reviewMethodOk(segments: readonly string[], method: string): boolean {
  if (segments[1] === REVIEW_RESOURCE) return method === 'POST';
  if (segments[1] === CABINET_MATERIALS) return method === 'GET';
  if (segments[1] !== 'execution-updates' || method === 'GET') return true;
  const [, , updateId, lines, lineNo, correction] = segments;
  return (
    method === 'PUT' &&
    segments.length === 6 &&
    updateId !== undefined &&
    UUID.test(updateId) &&
    lines === 'lines' &&
    lineNo !== undefined &&
    /^[1-9][0-9]{0,5}$/.test(lineNo) &&
    correction === 'correction'
  );
}

/**
 * ADR-063 part 6: the exact routes of the contractor certificates and their methods; anything
 * else under the resource is not exposed. Files are GET only.
 */
function contractorCertificateMethods(segments: readonly string[]): readonly string[] | null {
  const [, , id, tail] = segments;
  if (segments.length === 2) return ['GET', 'POST'];
  if (id === 'options' && segments.length === 3) return ['GET'];
  if (id === undefined || !UUID.test(id)) return null;
  if (segments.length === 3) return ['GET', 'DELETE'];
  if (segments.length !== 4) return null;
  if (tail === 'scope') return ['PUT'];
  if (tail === 'issue' || tail === 'revisions') return ['POST'];
  if (tail === 'certificate.xlsx' || tail === 'certificate.pdf') return ['GET'];
  return null;
}

function contractorCertificatePath(segments: readonly string[]): string | null {
  if (!contractorCertificateMethods(segments)) return null;
  return `/projects/${segments.map(encodeURIComponent).join('/')}`;
}

function contractorCertificateMethodOk(segments: readonly string[], method: string): boolean {
  if (segments[1] !== CONTRACTOR_CERTIFICATES) return true;
  return contractorCertificateMethods(segments)?.includes(method) ?? false;
}

/**
 * ADR-067: the exact routes of the web recording screen and their method; anything else under
 * `sync` (the pull `changes`, As-Built edits…) is not exposed.
 */
function syncMethod(segments: readonly string[]): string | null {
  const [, , area, id, tail] = segments;
  if (area === 'bootstrap' && segments.length === 3) return 'GET';
  if (area === 'push' && segments.length === 3) return 'POST';
  // The drawing under the element map (owner 2026-12-20): `revisions/<uuid>/view`.
  if (area === 'revisions') {
    return segments.length === 5 && UUID.test(id ?? '') && tail === 'view' ? 'GET' : null;
  }
  // «خريطة الموقع»: the drawing under the features (owner 2026-12-20), and what the As-Built drawing
  // is built from (ADR-097).
  if (area === 'drawings') {
    const known = tail === 'background' || tail === 'state';
    return segments.length === 5 && UUID.test(id ?? '') && known ? 'GET' : null;
  }
  if (area !== 'photos' || id === undefined || !UUID.test(id)) return null;
  if (segments.length === 4) return 'GET';
  return segments.length === 5 && tail === 'content' ? 'PUT' : null;
}

function syncPath(segments: readonly string[]): string | null {
  return syncMethod(segments) ? `/projects/${segments.map(encodeURIComponent).join('/')}` : null;
}

function syncMethodOk(segments: readonly string[], method: string): boolean {
  return segments[1] !== SYNC_RESOURCE || syncMethod(segments) === method;
}

/**
 * ADR-068: `[p, 'cross-connection']` (the list) and `[p, 'cross-connection', <site uuid>,
 * 'sheet.xlsx']`; ADR-089: `[p, 'cross-connection', <site uuid>, 'sheet']` (its values). GET only.
 */
function crossConnectionPath(segments: readonly string[]): string | null {
  const [projectId, , siteId, file] = segments;
  if (segments.length === 2) return `/projects/${projectId}/cross-connection`;
  if (
    segments.length === 4 &&
    siteId !== undefined &&
    UUID.test(siteId) &&
    (file === 'sheet.xlsx' || file === 'sheet')
  ) {
    return `/projects/${projectId}/cross-connection/${siteId}/${file}`;
  }
  return null;
}

function crossConnectionMethodOk(segments: readonly string[], method: string): boolean {
  return segments[1] !== CROSS_CONNECTION || method === 'GET';
}

/** A photo chunk is raw bytes: the only mutation that is neither JSON nor multipart. */
function mutationMediaTypes(segments: readonly string[]): readonly string[] {
  return segments[1] === SYNC_RESOURCE && syncMethod(segments) === 'PUT'
    ? ['application/octet-stream']
    : [];
}

/** `[projectId, resource, ...rest]` → upstream path, or null when it is not allowed. */
export function upstreamPath(segments: readonly string[]): string | null {
  const [projectId, resource, ...rest] = segments;
  if (!projectId || !UUID.test(projectId)) return null;
  if (resource === 'supervisor-sites' || resource === 'supervisors') {
    return supervisorSitesPath(segments);
  }
  if (resource === REVIEW_RESOURCE) return reviewPath(segments);
  if (resource === CABINET_MATERIALS) return cabinetMaterialsPath(segments);
  if (resource === CONTRACTOR_CERTIFICATES) return contractorCertificatePath(segments);
  if (resource === SYNC_RESOURCE) return syncPath(segments);
  if (resource === CROSS_CONNECTION) return crossConnectionPath(segments);
  if (!resource || !ALLOWED_RESOURCES.has(resource)) return null;
  const all = [projectId, resource, ...rest];
  // "." and ".." match the safe pattern but would climb out of the prefix.
  if (!all.every((segment) => SAFE_SEGMENT.test(segment) && segment !== '.' && segment !== '..')) {
    return null;
  }
  return `/projects/${all.map(encodeURIComponent).join('/')}`;
}

// Concurrent requests share one refresh: refresh tokens rotate, so a second refresh with the
// same token would look like token reuse and end the session.
const inflightRefresh = new Map<string, Promise<TokenPair | null>>();

async function refreshOnce(deps: ProxyDeps, fetchImpl: typeof fetch): Promise<TokenPair | null> {
  const refreshToken = deps.session.refreshToken();
  if (!refreshToken) return null;
  let pending = inflightRefresh.get(refreshToken);
  if (!pending) {
    pending = (async () => {
      try {
        const response = await fetchImpl(`${deps.apiUrl}/auth/refresh`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
          cache: 'no-store',
        });
        if (!response.ok) return null;
        const parsed = TokenPairSchema.safeParse(await response.json().catch(() => null));
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      } finally {
        // Keep the result around briefly for requests that raced with this one.
        setTimeout(() => inflightRefresh.delete(refreshToken), 5_000).unref?.();
      }
    })();
    inflightRefresh.set(refreshToken, pending);
  }
  const pair = await pending;
  if (pair) deps.session.save(pair);
  else deps.session.clear();
  return pair;
}

function upstreamHeaders(request: Request, accessToken: string, forwardUser: boolean): Headers {
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // ADR-069: who recorded a queued operation; only the sync routes take it (allow-list).
  const expectedUser = forwardUser ? request.headers.get(EXPECTED_USER_HEADER) : null;
  if (expectedUser !== null) headers.set(EXPECTED_USER_HEADER, expectedUser);
  headers.set('authorization', `Bearer ${accessToken}`);
  return headers;
}

function toClientResponse(upstream: Response): Response {
  const headers = new Headers({
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
  });
  // fetch has already decoded a compressed body (e.g. the gzip drawing view, ADR-039): the
  // upstream length is the compressed one, so it must not be forwarded with the decoded bytes.
  const decoded = upstream.headers.has('content-encoding');
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    if (decoded && name === 'content-length') continue;
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  const noBody = upstream.status === 204 || upstream.status === 205 || upstream.status === 304;
  // The body is piped as a stream, never read into memory.
  return new Response(noBody ? null : upstream.body, { status: upstream.status, headers });
}

async function isTokenExpired(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  const parsed = ApiErrorSchema.safeParse(
    await response
      .clone()
      .json()
      .catch(() => null),
  );
  return parsed.success && parsed.data.code === 'TOKEN_EXPIRED';
}

export function createApiProxy(deps: ProxyDeps) {
  const fetchImpl = deps.fetchImpl ?? fetch;

  async function call(
    request: Request,
    path: string,
    accessToken: string,
    body: ReadableStream | null,
    forwardUser: boolean,
  ): Promise<Response> {
    const init: RequestInit & { duplex?: 'half' } = {
      method: request.method,
      headers: upstreamHeaders(request, accessToken, forwardUser),
      redirect: 'manual',
      cache: 'no-store',
    };
    if (body) {
      init.body = body;
      init.duplex = 'half';
    }
    return fetchImpl(`${deps.apiUrl}${path}${new URL(request.url).search}`, init);
  }

  return async function handle(request: Request, segments: readonly string[]): Promise<Response> {
    if (!METHODS.has(request.method)) {
      return errorResponse(405, 'FORBIDDEN', 'Method not allowed');
    }
    const path = (deps.resolvePath ?? upstreamPath)(segments);
    if (!path) return errorResponse(404, 'NOT_FOUND', 'Not found');
    if (
      !deps.resolvePath &&
      !(
        supervisorSitesMethodOk(segments, request.method) &&
        reviewMethodOk(segments, request.method) &&
        contractorCertificateMethodOk(segments, request.method) &&
        syncMethodOk(segments, request.method) &&
        crossConnectionMethodOk(segments, request.method)
      )
    ) {
      return errorResponse(405, 'FORBIDDEN', 'Method not allowed');
    }
    if (
      request.method !== 'GET' &&
      !isTrustedProxyMutation(request, mutationMediaTypes(segments))
    ) {
      return errorResponse(403, 'FORBIDDEN', 'Forbidden');
    }

    // The access cookie expires together with the token, so "missing" means "expired".
    let accessToken = deps.session.accessToken();
    if (!accessToken) {
      const pair = await refreshOnce(deps, fetchImpl);
      if (!pair) return errorResponse(401, 'TOKEN_INVALID', 'No session');
      accessToken = pair.accessToken;
    }

    const forwardUser = !deps.resolvePath && segments[1] === SYNC_RESOURCE;
    // A request body is a one-shot stream, so it cannot be replayed after a 401.
    const hasBody =
      request.method !== 'GET' && request.method !== 'DELETE' && request.body !== null;
    let upstream: Response;
    try {
      upstream = await call(request, path, accessToken, hasBody ? request.body : null, forwardUser);
    } catch {
      return errorResponse(502, 'INTERNAL', 'Upstream unavailable');
    }

    if (await isTokenExpired(upstream)) {
      const pair = await refreshOnce(deps, fetchImpl);
      if (!pair) return errorResponse(401, 'TOKEN_INVALID', 'Session expired');
      if (hasBody) {
        // Cookies are renewed; the browser client repeats the upload once.
        return toClientResponse(upstream);
      }
      try {
        upstream = await call(request, path, pair.accessToken, null, forwardUser);
      } catch {
        return errorResponse(502, 'INTERNAL', 'Upstream unavailable');
      }
    }
    return toClientResponse(upstream);
  };
}
