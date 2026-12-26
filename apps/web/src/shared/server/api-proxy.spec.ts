import { gzipSync } from 'node:zlib';
// @vitest-environment node
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { EXPECTED_USER_HEADER, type TokenPair } from '@ftth/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiProxy, upstreamPath, type SessionStore } from './api-proxy';
import { adminUpstreamPath } from './admin-proxy-path';

const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ORIGIN = 'http://web.test';
const MB = 1024 * 1024;

interface Seen {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  bytes: number;
}

let server: Server;
let apiUrl = '';
let seen: Seen[] = [];
/** Per-test upstream behaviour. */
let upstream: (req: IncomingMessage, res: ServerResponse, seenEntry: Seen) => void | Promise<void>;
let refreshCalls = 0;

beforeEach(async () => {
  seen = [];
  refreshCalls = 0;
  upstream = (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  };
  server = createServer((req, res) => {
    const entry: Seen = {
      method: req.method ?? '',
      url: req.url ?? '',
      headers: req.headers,
      bytes: 0,
    };
    if (req.url === '/auth/refresh') {
      refreshCalls += 1;
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          accessToken: 'new-access',
          refreshToken: 'r'.repeat(40),
          expiresIn: 900,
        }),
      );
      return;
    }
    seen.push(entry);
    req.on('data', (chunk: Buffer) => (entry.bytes += chunk.length));
    req.on('end', () => void upstream(req, res, entry));
    if (req.method === 'GET' || req.method === 'DELETE') req.resume();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

interface FakeSession extends SessionStore {
  saved: TokenPair[];
  cleared: boolean;
}

function session(
  access: string | undefined,
  refresh = 'refresh-token-' + Math.random(),
): FakeSession {
  const fake: FakeSession = {
    saved: [],
    cleared: false,
    accessToken: () => access,
    refreshToken: () => refresh,
    save: (pair) => fake.saved.push(pair),
    clear: () => (fake.cleared = true),
  };
  return fake;
}

function request(
  method: string,
  path: string,
  init: { headers?: Record<string, string>; body?: BodyInit | null } = {},
): Request {
  const hasBody = init.body !== undefined && init.body !== null;
  return new Request(`${ORIGIN}/api/projects/${path}`, {
    method,
    headers: init.headers ?? {},
    ...(hasBody ? { body: init.body, duplex: 'half' } : {}),
  } as RequestInit);
}

const jsonHeaders = { 'content-type': 'application/json', origin: ORIGIN };

describe('upstreamPath (allow-list)', () => {
  it('allows the drawings of a site (ADR-049 part B)', () => {
    expect(upstreamPath([PROJECT, 'site-drawings'])).toBe(`/projects/${PROJECT}/site-drawings`);
    expect(upstreamPath([PROJECT, 'site-drawings', 'd-1', 'assign-site'])).toBe(
      `/projects/${PROJECT}/site-drawings/d-1/assign-site`,
    );
    expect(upstreamPath([PROJECT, 'sites', 's-1', 'publish-readiness'])).toBe(
      `/projects/${PROJECT}/sites/s-1/publish-readiness`,
    );
  });

  it('allows work-orders and cad-files below a project', () => {
    expect(upstreamPath([PROJECT, 'work-orders'])).toBe(`/projects/${PROJECT}/work-orders`);
    expect(upstreamPath([PROJECT, 'cad-files', 'abc-1', 'layers'])).toBe(
      `/projects/${PROJECT}/cad-files/abc-1/layers`,
    );
  });

  it('allows the installation and the General-cabinet placement routes (ADR-042)', () => {
    const mark = '0f8fad5b-d9cb-469f-a165-70867728950f';
    expect(upstreamPath([PROJECT, 'cad-files', 'abc-1', 'installation'])).toBe(
      `/projects/${PROJECT}/cad-files/abc-1/installation`,
    );
    expect(upstreamPath([PROJECT, 'cad-files', 'abc-1', 'installation', 'answer'])).toBe(
      `/projects/${PROJECT}/cad-files/abc-1/installation/answer`,
    );
    expect(upstreamPath([PROJECT, 'cad-files', 'abc-1', 'installation', 'trench-marks'])).toBe(
      `/projects/${PROJECT}/cad-files/abc-1/installation/trench-marks`,
    );
    expect(
      upstreamPath([
        PROJECT,
        'cad-files',
        'abc-1',
        'installation',
        'trench-marks',
        mark,
        'withdraw',
      ]),
    ).toBe(`/projects/${PROJECT}/cad-files/abc-1/installation/trench-marks/${mark}/withdraw`);
    expect(upstreamPath([PROJECT, 'design-revisions', 'abc-1', 'installation'])).toBe(
      `/projects/${PROJECT}/design-revisions/abc-1/installation`,
    );
    expect(upstreamPath([PROJECT, 'cad-files', 'abc-1', 'placement', 'general-cabinets'])).toBe(
      `/projects/${PROJECT}/cad-files/abc-1/placement/general-cabinets`,
    );
  });

  it('allows design revisions, including the PMTiles archive', () => {
    expect(upstreamPath([PROJECT, 'design-revisions', 'abc-1', 'tiles.pmtiles'])).toBe(
      `/projects/${PROJECT}/design-revisions/abc-1/tiles.pmtiles`,
    );
    expect(upstreamPath([PROJECT, 'cad-files', 'abc-1', 'mapping'])).toBe(
      `/projects/${PROJECT}/cad-files/abc-1/mapping`,
    );
  });

  it('allows the certificate invoice file (ADR-063 part 5-A)', () => {
    const CERT = 'c1000000-0000-4000-8000-000000000001';
    expect(upstreamPath([PROJECT, 'certificates', CERT, 'invoice.xlsx'])).toBe(
      `/projects/${PROJECT}/certificates/${CERT}/invoice.xlsx`,
    );
  });

  it('allows the certificate materials rows and sheet, with the version query (ADR-065 part 7-C)', () => {
    const CERT = 'c1000000-0000-4000-8000-000000000001';
    for (const tail of ['materials', 'materials.xlsx']) {
      expect(upstreamPath([PROJECT, 'certificates', CERT, tail])).toBe(
        `/projects/${PROJECT}/certificates/${CERT}/${tail}`,
      );
    }
    expect(upstreamPath([PROJECT, 'certificates', CERT, 'materials', '..'])).toBeNull();
    expect(upstreamPath([PROJECT, 'certificates', '..', 'materials.xlsx'])).toBeNull();
  });

  it('passes the materials sheet xlsx through like the takeoff sheets (binary, version query)', async () => {
    const CERT = 'c1000000-0000-4000-8000-000000000001';
    const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x80]);
    upstream = (_req, res) => {
      res.writeHead(200, {
        'content-type': XLSX,
        'content-disposition': 'attachment; filename="certificate-3-v2-materials.xlsx"',
      });
      res.end(bytes);
    };
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const segments = [PROJECT, 'certificates', CERT, 'materials.xlsx'];
    const response = await proxy(request('GET', `${segments.join('/')}?version=2`), segments);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(XLSX);
    expect(response.headers.get('content-disposition')).toContain('materials.xlsx');
    expect(Buffer.from(await response.arrayBuffer()).equals(bytes)).toBe(true);
    expect(seen.at(-1)?.url).toBe(
      `/projects/${PROJECT}/certificates/${CERT}/materials.xlsx?version=2`,
    );
  });

  it('allows the certificate Word and PDF documents (ADR-064)', () => {
    const CERT = 'c1000000-0000-4000-8000-000000000001';
    for (const tail of [
      ['documents'],
      ['documents', 'warranty.docx'],
      ['documents', 'sectorLetter.pdf'],
      ['documents', 'handover', 'pdf'],
    ]) {
      expect(upstreamPath([PROJECT, 'certificates', CERT, ...tail])).toBe(
        `/projects/${PROJECT}/certificates/${CERT}/${tail.join('/')}`,
      );
    }
  });

  it('allows the read-only contract of the project', () => {
    expect(upstreamPath([PROJECT, 'contract'])).toBe(`/projects/${PROJECT}/contract`);
    expect(upstreamPath([PROJECT, 'contractors'])).toBe(`/projects/${PROJECT}/contractors`);
  });

  it('allows As-Built review and the DXF export file', () => {
    expect(upstreamPath([PROJECT, 'asbuilt', 'edits'])).toBe(`/projects/${PROJECT}/asbuilt/edits`);
    expect(upstreamPath([PROJECT, 'asbuilt', 'exports', 'abc-1', 'file'])).toBe(
      `/projects/${PROJECT}/asbuilt/exports/abc-1/file`,
    );
  });

  it('allows the supervisor GPS proposals, their photo and decisions (ADR-037)', () => {
    expect(upstreamPath([PROJECT, 'gps-proposals'])).toBe(`/projects/${PROJECT}/gps-proposals`);
    expect(upstreamPath([PROJECT, 'gps-proposals', 'abc-1', 'photo'])).toBe(
      `/projects/${PROJECT}/gps-proposals/abc-1/photo`,
    );
    expect(upstreamPath([PROJECT, 'gps-proposals', 'abc-1', 'accept'])).toBe(
      `/projects/${PROJECT}/gps-proposals/abc-1/accept`,
    );
  });

  it('allows the recorded updates list and their photos (ADR-059), never the sync routes', () => {
    expect(upstreamPath([PROJECT, 'execution-updates'])).toBe(
      `/projects/${PROJECT}/execution-updates`,
    );
    expect(upstreamPath([PROJECT, 'execution-updates', 'photos', 'abc-1'])).toBe(
      `/projects/${PROJECT}/execution-updates/photos/abc-1`,
    );
    expect(upstreamPath([PROJECT, 'sync', 'changes'])).toBeNull();
  });

  it('allows the drawing view of a revision for the element map (GET only), nothing near it', () => {
    const R = '7a000000-0000-4000-8000-000000000002';
    expect(upstreamPath([PROJECT, 'sync', 'revisions', R, 'view'])).toBe(
      `/projects/${PROJECT}/sync/revisions/${R}/view`,
    );
    expect(upstreamPath([PROJECT, 'sync', 'revisions', 'abc', 'view'])).toBeNull();
    expect(upstreamPath([PROJECT, 'sync', 'revisions', R])).toBeNull();
    expect(upstreamPath([PROJECT, 'sync', 'revisions', R, 'view', 'x'])).toBeNull();
  });

  it('allows only the two supervisor-sites routes (ADR-054)', () => {
    const U = '7a000000-0000-4000-8000-000000000001';
    expect(upstreamPath([PROJECT, 'supervisor-sites'])).toBe(
      `/projects/${PROJECT}/supervisor-sites`,
    );
    expect(upstreamPath([PROJECT, 'supervisors', U, 'sites'])).toBe(
      `/projects/${PROJECT}/supervisors/${U}/sites`,
    );
    expect(upstreamPath([PROJECT, 'supervisors'])).toBeNull();
    expect(upstreamPath([PROJECT, 'supervisors', 'abc-1', 'sites'])).toBeNull();
    expect(upstreamPath([PROJECT, 'supervisors', U, 'other'])).toBeNull();
    expect(upstreamPath([PROJECT, 'supervisors', U, 'sites', 'x'])).toBeNull();
    expect(upstreamPath([PROJECT, 'supervisor-sites', 'x'])).toBeNull();
  });

  it('rejects other resources, bad project ids and traversal', () => {
    expect(upstreamPath([PROJECT, 'members'])).toBeNull();
    expect(upstreamPath([PROJECT])).toBeNull();
    expect(upstreamPath(['not-a-uuid', 'work-orders'])).toBeNull();
    expect(upstreamPath([PROJECT, 'work-orders', '..', 'members'])).toBeNull();
    expect(upstreamPath([PROJECT, 'work-orders', 'a/b'])).toBeNull();
    expect(upstreamPath([PROJECT, 'work-orders', 'a%2Fb'])).toBeNull();
    expect(upstreamPath([PROJECT, 'work-orders', 'x?y=1'])).toBeNull();
  });
});

describe('createApiProxy', () => {
  it('forwards the Bearer token from the cookie, the query string and no cookies', async () => {
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const response = await proxy(
      request('GET', `${PROJECT}/cad-files?x=1`, { headers: { cookie: 'ftth_at=secret' } }),
      [PROJECT, 'cad-files'],
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(seen[0]?.headers.authorization).toBe('Bearer access-1');
    expect(seen[0]?.headers.cookie).toBeUndefined();
    expect(seen[0]?.url).toBe(`/projects/${PROJECT}/cad-files?x=1`);
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('passes a gzip body (the drawing view) whole: decoded by fetch, so no stale length', async () => {
    const json = JSON.stringify({ big: 'x'.repeat(50_000) });
    const packed = gzipSync(json);
    upstream = (_req, res) => {
      res
        .writeHead(200, {
          'content-type': 'application/json',
          'content-encoding': 'gzip',
          'content-length': String(packed.length),
        })
        .end(packed);
    };
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const response = await proxy(request('GET', `${PROJECT}/cad-files/f1/view`), [
      PROJECT,
      'cad-files',
      'f1',
      'view',
    ]);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-length')).toBeNull();
    expect(await response.text()).toBe(json);
  });

  it('refreshes before the call when the access cookie is gone, and stores the new pair', async () => {
    const store = session(undefined);
    const proxy = createApiProxy({ apiUrl, session: store });
    const response = await proxy(request('GET', `${PROJECT}/work-orders`), [
      PROJECT,
      'work-orders',
    ]);
    expect(response.status).toBe(200);
    expect(refreshCalls).toBe(1);
    expect(store.saved[0]?.accessToken).toBe('new-access');
    expect(seen[0]?.headers.authorization).toBe('Bearer new-access');
  });

  it('shares one refresh between concurrent requests with the same refresh token', async () => {
    const shared = 'shared-refresh-token-' + 'x'.repeat(20);
    const a = createApiProxy({ apiUrl, session: session(undefined, shared) });
    const b = createApiProxy({ apiUrl, session: session(undefined, shared) });
    const [one, two] = await Promise.all([
      a(request('GET', `${PROJECT}/work-orders`), [PROJECT, 'work-orders']),
      b(request('GET', `${PROJECT}/work-orders`), [PROJECT, 'work-orders']),
    ]);
    expect([one.status, two.status]).toEqual([200, 200]);
    expect(refreshCalls).toBe(1);
  });

  it('refreshes once on TOKEN_EXPIRED and retries a GET', async () => {
    upstream = (req, res) => {
      if (req.headers.authorization === 'Bearer stale') {
        res
          .writeHead(401, { 'content-type': 'application/json' })
          .end('{"code":"TOKEN_EXPIRED","message":"expired"}');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    };
    const store = session('stale');
    const proxy = createApiProxy({ apiUrl, session: store });
    const response = await proxy(request('GET', `${PROJECT}/work-orders`), [
      PROJECT,
      'work-orders',
    ]);
    expect(response.status).toBe(200);
    expect(refreshCalls).toBe(1);
    expect(seen.map((entry) => entry.headers.authorization)).toEqual([
      'Bearer stale',
      'Bearer new-access',
    ]);
    expect(store.saved).toHaveLength(1);
  });

  it('does not retry forever when the refreshed token is also rejected', async () => {
    upstream = (_req, res) => {
      res
        .writeHead(401, { 'content-type': 'application/json' })
        .end('{"code":"TOKEN_EXPIRED","message":"expired"}');
    };
    const proxy = createApiProxy({ apiUrl, session: session('stale') });
    const response = await proxy(request('GET', `${PROJECT}/work-orders`), [
      PROJECT,
      'work-orders',
    ]);
    expect(response.status).toBe(401);
    expect(refreshCalls).toBe(1);
    expect(seen).toHaveLength(2);
  });

  it('answers 401 and clears nothing sensitive when there is no session at all', async () => {
    const store: SessionStore = {
      accessToken: () => undefined,
      refreshToken: () => undefined,
      save: () => undefined,
      clear: () => undefined,
    };
    const proxy = createApiProxy({ apiUrl, session: store });
    const response = await proxy(request('GET', `${PROJECT}/work-orders`), [
      PROJECT,
      'work-orders',
    ]);
    expect(response.status).toBe(401);
    expect(seen).toHaveLength(0);
  });

  it('rejects mutations without same-origin JSON or multipart (CSRF)', async () => {
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const path = [PROJECT, 'work-orders'];
    const cases: Record<string, string>[] = [
      { 'content-type': 'application/json' },
      { 'content-type': 'application/json', origin: 'https://evil.example' },
      { 'content-type': 'text/plain', origin: ORIGIN },
      { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
      { origin: ORIGIN },
    ];
    for (const headers of cases) {
      const response = await proxy(
        request('POST', `${PROJECT}/work-orders`, { headers, body: '{}' }),
        path,
      );
      expect(response.status).toBe(403);
    }
    const deleteResponse = await proxy(
      request('DELETE', `${PROJECT}/work-orders/x`, {
        headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      }),
      [PROJECT, 'work-orders', 'x'],
    );
    expect(deleteResponse.status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it('refuses paths outside the allow-list and unsupported methods', async () => {
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const members = await proxy(request('GET', `${PROJECT}/members`), [PROJECT, 'members']);
    expect(members.status).toBe(404);
    const options = await proxy(request('OPTIONS', `${PROJECT}/work-orders`), [
      PROJECT,
      'work-orders',
    ]);
    expect(options.status).toBe(405);
    expect(seen).toHaveLength(0);
  });

  it('exposes the certificates resource (ADR-063 part 4)', () => {
    const C = '7a000000-0000-4000-8000-000000000002';
    expect(upstreamPath([PROJECT, 'certificates', 'options'])).toBe(
      `/projects/${PROJECT}/certificates/options`,
    );
    expect(upstreamPath([PROJECT, 'certificates', C, 'client-approval'])).toBe(
      `/projects/${PROJECT}/certificates/${C}/client-approval`,
    );
    expect(upstreamPath([PROJECT, 'certificates', '..', 'x'])).toBeNull();
  });

  it('exposes only the exact contractor certificate routes (ADR-063 part 6)', () => {
    const C = '7a000000-0000-4000-8000-000000000002';
    const base = `/projects/${PROJECT}/contractor-certificates`;
    const ok = (tail: string[]) => upstreamPath([PROJECT, 'contractor-certificates', ...tail]);
    expect(ok([])).toBe(base);
    expect(ok(['options'])).toBe(`${base}/options`);
    expect(ok([C])).toBe(`${base}/${C}`);
    for (const tail of ['scope', 'issue', 'revisions', 'certificate.xlsx', 'certificate.pdf']) {
      expect(ok([C, tail])).toBe(`${base}/${C}/${tail}`);
    }
    expect(ok([C, 'documents'])).toBeNull();
    expect(ok([C, 'issue', 'x'])).toBeNull();
    expect(ok(['not-a-uuid'])).toBeNull();
    expect(ok(['options', 'x'])).toBeNull();
    expect(ok(['..', 'x'])).toBeNull();
  });

  it('checks the method of each contractor certificate route', async () => {
    const C = '7a000000-0000-4000-8000-000000000002';
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const attempt = async (method: string, tail: string[]) => {
      const segments = [PROJECT, 'contractor-certificates', ...tail];
      const response = await proxy(
        request(method, segments.join('/'), { headers: jsonHeaders }),
        segments,
      );
      return response.status;
    };
    expect(await attempt('PUT', [C, 'issue'])).toBe(405);
    expect(await attempt('POST', [C, 'certificate.pdf'])).toBe(405);
    expect(await attempt('DELETE', ['options'])).toBe(405);
    expect(await attempt('GET', [C, 'scope'])).toBe(405);
    expect(await attempt('GET', [C, 'certificate.xlsx'])).toBe(200);
    expect(await attempt('DELETE', [C])).toBe(200);
  });

  describe('sync routes of the recording screen (ADR-067)', () => {
    const PHOTO = '7a000000-0000-4000-8000-000000000009';
    const bootstrap = [PROJECT, 'sync', 'bootstrap'];
    const push = [PROJECT, 'sync', 'push'];
    const status = [PROJECT, 'sync', 'photos', PHOTO];
    const content = [PROJECT, 'sync', 'photos', PHOTO, 'content'];
    const proxy = () => createApiProxy({ apiUrl, session: session('access-1') });
    const octet = { 'content-type': 'application/octet-stream', origin: ORIGIN };

    it('exposes exactly four routes', () => {
      expect(upstreamPath(bootstrap)).toBe(`/projects/${PROJECT}/sync/bootstrap`);
      expect(upstreamPath(push)).toBe(`/projects/${PROJECT}/sync/push`);
      expect(upstreamPath(status)).toBe(`/projects/${PROJECT}/sync/photos/${PHOTO}`);
      expect(upstreamPath(content)).toBe(`/projects/${PROJECT}/sync/photos/${PHOTO}/content`);
    });

    it('exposes the drawing background of «خريطة الموقع» (GET only)', async () => {
      const drawing = '7a000000-0000-4000-8000-00000000000b';
      const meta = [PROJECT, 'sync', 'drawings', drawing, 'background'];
      expect(upstreamPath(meta)).toBe(`/projects/${PROJECT}/sync/drawings/${drawing}/background`);
      expect(upstreamPath([...meta, 'content'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'drawings', drawing])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'drawings', 'abc', 'background'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'drawings', drawing, 'other'])).toBeNull();
      expect(upstreamPath([...meta, 'x'])).toBeNull();
      const post = await proxy()(
        request('POST', meta.join('/'), { headers: jsonHeaders, body: '{}' }),
        meta,
      );
      expect(post.status).toBe(405);
    });

    it('exposes the As-Built state the recording screen works from (ADR-097, GET only)', async () => {
      const drawing = '7a000000-0000-4000-8000-00000000000b';
      const state = [PROJECT, 'sync', 'drawings', drawing, 'state'];
      expect(upstreamPath(state)).toBe(`/projects/${PROJECT}/sync/drawings/${drawing}/state`);
      expect(upstreamPath([...state, 'x'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'drawings', 'abc', 'state'])).toBeNull();
      const post = await proxy()(
        request('POST', state.join('/'), { headers: jsonHeaders, body: '{}' }),
        state,
      );
      expect(post.status).toBe(405);
    });

    it('does not expose anything else (changes, traversal, bad ids, extra segments)', () => {
      expect(upstreamPath([PROJECT, 'sync'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'changes'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'bootstrap', 'x'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'push', 'x'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'photos'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'photos', 'abc'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'photos', '..'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'photos', PHOTO, 'other'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', 'photos', PHOTO, 'content', 'x'])).toBeNull();
      expect(upstreamPath([PROJECT, 'sync', '..', 'push'])).toBeNull();
    });

    it('answers 405 to the wrong method of each route', async () => {
      const attempt = async (method: string, segments: string[], body = '{}') =>
        (
          await proxy()(
            request(method, segments.join('/'), {
              headers: method === 'PUT' ? octet : jsonHeaders,
              ...(method === 'GET' ? {} : { body }),
            }),
            segments,
          )
        ).status;
      expect(await attempt('POST', bootstrap)).toBe(405);
      expect(await attempt('GET', push)).toBe(405);
      expect(await attempt('PUT', push)).toBe(405);
      expect(await attempt('POST', status)).toBe(405);
      expect(await attempt('DELETE', status)).toBe(405);
      expect(await attempt('GET', content)).toBe(405);
      expect(await attempt('POST', content)).toBe(405);
      expect(await attempt('PATCH', bootstrap)).toBe(405);
    });

    it('forwards GET bootstrap with its query, and POST push', async () => {
      const drawingId = '7a000000-0000-4000-8000-00000000000a';
      const first = await proxy()(request('GET', `${bootstrap.join('/')}?drawingId=${drawingId}`), [
        ...bootstrap,
      ]);
      expect(first.status).toBe(200);
      expect(seen[0]?.url).toBe(`/projects/${PROJECT}/sync/bootstrap?drawingId=${drawingId}`);
      const second = await proxy()(
        request('POST', push.join('/'), { headers: jsonHeaders, body: '{"a":1}' }),
        push,
      );
      expect(second.status).toBe(200);
      expect(seen[1]?.method).toBe('POST');
      expect(seen[1]?.bytes).toBe(7);
    });

    it('forwards a raw chunk with its Upload-Offset header', async () => {
      const response = await proxy()(
        request('PUT', content.join('/'), {
          headers: { ...octet, 'upload-offset': '1048576' },
          body: new Uint8Array(1000),
        }),
        content,
      );
      expect(response.status).toBe(200);
      expect(seen[0]?.method).toBe('PUT');
      expect(seen[0]?.headers['upload-offset']).toBe('1048576');
      expect(seen[0]?.headers['content-type']).toBe('application/octet-stream');
      expect(seen[0]?.bytes).toBe(1000);
    });

    it('forwards x-expected-user on the sync routes only (ADR-069)', async () => {
      const USER = '7a000000-0000-4000-8000-0000000000aa';
      const mine = { [EXPECTED_USER_HEADER]: USER };
      await proxy()(
        request('POST', push.join('/'), { headers: { ...jsonHeaders, ...mine }, body: '{}' }),
        push,
      );
      await proxy()(request('GET', status.join('/'), { headers: mine }), status);
      await proxy()(
        request('PUT', content.join('/'), {
          headers: { ...octet, ...mine, 'upload-offset': '0' },
          body: new Uint8Array(4),
        }),
        content,
      );
      expect(seen.map((entry) => entry.headers[EXPECTED_USER_HEADER])).toEqual([USER, USER, USER]);

      seen.length = 0;
      const other = [PROJECT, 'work-orders'];
      await proxy()(request('GET', other.join('/'), { headers: mine }), other);
      const review = [PROJECT, 'execution-review', 'decisions'];
      await proxy()(
        request('POST', review.join('/'), { headers: { ...jsonHeaders, ...mine }, body: '{}' }),
        review,
      );
      expect(seen.map((entry) => entry.headers[EXPECTED_USER_HEADER])).toEqual([
        undefined,
        undefined,
      ]);
    });

    it('refuses a chunk from another origin or with another media type', async () => {
      const foreign = await proxy()(
        request('PUT', content.join('/'), {
          headers: { ...octet, origin: 'http://evil.test' },
          body: new Uint8Array(10),
        }),
        content,
      );
      expect(foreign.status).toBe(403);
      const text = await proxy()(
        request('PUT', content.join('/'), {
          headers: { 'content-type': 'text/plain', origin: ORIGIN },
          body: 'x',
        }),
        content,
      );
      expect(text.status).toBe(403);
      // Octet-stream is not accepted on any other mutation.
      const other = await proxy()(
        request('POST', push.join('/'), { headers: octet, body: new Uint8Array(3) }),
        push,
      );
      expect(other.status).toBe(403);
      expect(seen).toHaveLength(0);
    });
  });

  it('allows only the review decisions and the line correction routes (ADR-063)', () => {
    const U = '7a000000-0000-4000-8000-000000000001';
    expect(upstreamPath([PROJECT, 'execution-review', 'decisions'])).toBe(
      `/projects/${PROJECT}/execution-review/decisions`,
    );
    expect(upstreamPath([PROJECT, 'execution-review'])).toBeNull();
    expect(upstreamPath([PROJECT, 'execution-review', 'other'])).toBeNull();
    expect(upstreamPath([PROJECT, 'execution-review', 'decisions', 'x'])).toBeNull();
    expect(upstreamPath([PROJECT, 'execution-updates', U, 'lines', '2', 'correction'])).toBe(
      `/projects/${PROJECT}/execution-updates/${U}/lines/2/correction`,
    );
  });

  it('takes POST only on decisions and PUT only on the exact correction path (ADR-063)', async () => {
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const U = '7a000000-0000-4000-8000-000000000001';
    const decisions = [PROJECT, 'execution-review', 'decisions'];
    const get = await proxy(request('GET', decisions.join('/')), decisions);
    expect(get.status).toBe(405);
    const put = await proxy(
      request('PUT', decisions.join('/'), { headers: jsonHeaders, body: '{}' }),
      decisions,
    );
    expect(put.status).toBe(405);
    const correction = [PROJECT, 'execution-updates', U, 'lines', '1', 'correction'];
    const post = await proxy(
      request('POST', correction.join('/'), { headers: jsonHeaders, body: '{}' }),
      correction,
    );
    expect(post.status).toBe(405);
    const wrongShape = [PROJECT, 'execution-updates', U, 'lines', 'x', 'correction'];
    const bad = await proxy(
      request('PUT', wrongShape.join('/'), { headers: jsonHeaders, body: '{}' }),
      wrongShape,
    );
    expect(bad.status).toBe(405);
    const other = [PROJECT, 'execution-updates', 'photos', 'abc-1'];
    const deleted = await proxy(
      request('DELETE', other.join('/'), { headers: jsonHeaders }),
      other,
    );
    expect(deleted.status).toBe(405);
    expect(seen).toHaveLength(0);
    const okPost = await proxy(
      request('POST', decisions.join('/'), { headers: jsonHeaders, body: '{}' }),
      decisions,
    );
    expect(okPost.status).toBe(200);
    const okPut = await proxy(
      request('PUT', correction.join('/'), { headers: jsonHeaders, body: '{}' }),
      correction,
    );
    expect(okPut.status).toBe(200);
    expect(seen.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      `POST /projects/${PROJECT}/execution-review/decisions`,
      `PUT /projects/${PROJECT}/execution-updates/${U}/lines/1/correction`,
    ]);
  });

  it('allows only the cabinet warnings and the decisions as review routes (ADR-066)', () => {
    const U = '7a000000-0000-4000-8000-000000000001';
    expect(upstreamPath([PROJECT, 'cabinet-materials'])).toBe(
      `/projects/${PROJECT}/cabinet-materials`,
    );
    expect(upstreamPath([PROJECT, 'execution-review', 'decisions'])).toBe(
      `/projects/${PROJECT}/execution-review/decisions`,
    );
    expect(upstreamPath([PROJECT, 'execution-review', 'updates', U, 'materials'])).toBeNull();
    expect(upstreamPath([PROJECT, 'execution-review', 'updates', U])).toBeNull();
    expect(upstreamPath([PROJECT, 'cabinet-materials', 'x'])).toBeNull();
  });

  it('takes the right methods on the materials routes (ADR-066: no material write of its own)', async () => {
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const U = '7a000000-0000-4000-8000-000000000001';
    const attempt = async (method: string, segments: string[]) =>
      (
        await proxy(
          request(
            method,
            segments.join('/'),
            method === 'GET' ? {} : { headers: jsonHeaders, body: '{}' },
          ),
          segments,
        )
      ).status;
    const update = [PROJECT, 'execution-updates', U, 'materials'];
    const review = [PROJECT, 'execution-review', 'updates', U, 'materials'];
    const cabinets = [PROJECT, 'cabinet-materials'];
    expect(await attempt('PUT', update)).toBe(405);
    expect(await attempt('POST', update)).toBe(405);
    expect(await attempt('DELETE', update)).toBe(405);
    expect(await attempt('POST', review)).toBe(404);
    expect(await attempt('PUT', review)).toBe(404);
    expect(await attempt('POST', cabinets)).toBe(405);
    expect(await attempt('PUT', cabinets)).toBe(405);
    expect(await attempt('PUT', [PROJECT, 'execution-updates', U, 'other'])).toBe(405);
    expect(seen).toHaveLength(0);
    expect(await attempt('GET', cabinets)).toBe(200);
    expect(seen.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      `GET /projects/${PROJECT}/cabinet-materials`,
    ]);
  });

  it('exposes exactly the three cross-connection GETs (ADR-068, ADR-089)', async () => {
    const SITE = '7a000000-0000-4000-8000-0000000000a1';
    expect(upstreamPath([PROJECT, 'cross-connection'])).toBe(
      `/projects/${PROJECT}/cross-connection`,
    );
    expect(upstreamPath([PROJECT, 'cross-connection', SITE, 'sheet.xlsx'])).toBe(
      `/projects/${PROJECT}/cross-connection/${SITE}/sheet.xlsx`,
    );
    expect(upstreamPath([PROJECT, 'cross-connection', SITE, 'sheet'])).toBe(
      `/projects/${PROJECT}/cross-connection/${SITE}/sheet`,
    );
    expect(upstreamPath([PROJECT, 'cross-connection', 'not-a-uuid', 'sheet'])).toBeNull();
    expect(upstreamPath([PROJECT, 'cross-connection', SITE, 'sheets'])).toBeNull();
    expect(upstreamPath([PROJECT, 'cross-connection', 'not-a-uuid', 'sheet.xlsx'])).toBeNull();
    expect(upstreamPath([PROJECT, 'cross-connection', SITE])).toBeNull();
    expect(upstreamPath([PROJECT, 'cross-connection', SITE, 'sheet.csv'])).toBeNull();
    expect(upstreamPath([PROJECT, 'cross-connection', SITE, 'sheet.xlsx', 'x'])).toBeNull();

    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const attempt = async (method: string, segments: string[]) =>
      (
        await proxy(
          request(
            method,
            segments.join('/'),
            method === 'GET' ? {} : { headers: jsonHeaders, body: '{}' },
          ),
          segments,
        )
      ).status;
    const file = [PROJECT, 'cross-connection', SITE, 'sheet.xlsx'];
    const values = [PROJECT, 'cross-connection', SITE, 'sheet'];
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(await attempt(method, [PROJECT, 'cross-connection'])).toBe(405);
      expect(await attempt(method, file)).toBe(405);
      expect(await attempt(method, values)).toBe(405);
    }
    expect(seen).toHaveLength(0);
    expect(await attempt('GET', [PROJECT, 'cross-connection'])).toBe(200);
    const response = await proxy(request('GET', `${file.join('/')}?cabinet=CAB%201%2Fx`), file);
    expect(response.status).toBe(200);
    const read = await proxy(request('GET', `${values.join('/')}?cabinet=CAB%201%2Fx`), values);
    expect(read.status).toBe(200);
    expect(seen.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      `GET /projects/${PROJECT}/cross-connection`,
      `GET /projects/${PROJECT}/cross-connection/${SITE}/sheet.xlsx?cabinet=CAB%201%2Fx`,
      `GET /projects/${PROJECT}/cross-connection/${SITE}/sheet?cabinet=CAB%201%2Fx`,
    ]);
  });

  it('lets supervisor-sites take GET only and the supervisor sites route PUT only', async () => {
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const U = '7a000000-0000-4000-8000-000000000001';
    const post = await proxy(request('POST', `${PROJECT}/supervisor-sites`), [
      PROJECT,
      'supervisor-sites',
    ]);
    expect(post.status).toBe(405);
    const get = await proxy(request('GET', `${PROJECT}/supervisors/${U}/sites`), [
      PROJECT,
      'supervisors',
      U,
      'sites',
    ]);
    expect(get.status).toBe(405);
    expect(seen).toHaveLength(0);
    const ok = await proxy(request('GET', `${PROJECT}/supervisor-sites`), [
      PROJECT,
      'supervisor-sites',
    ]);
    expect(ok.status).toBe(200);
  });

  it('passes JSON mutations and upstream error bodies through', async () => {
    upstream = (_req, res) => {
      res
        .writeHead(409, { 'content-type': 'application/json' })
        .end('{"code":"CONFLICT","message":"taken"}');
    };
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const response = await proxy(
      request('POST', `${PROJECT}/work-orders`, {
        headers: jsonHeaders,
        body: '{"number":"WO-1"}',
      }),
      [PROJECT, 'work-orders'],
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: 'CONFLICT', message: 'taken' });
    expect(seen[0]?.bytes).toBe('{"number":"WO-1"}'.length);
  });

  it('forwards PUT with a JSON body (mapping save)', async () => {
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const response = await proxy(
      request('PUT', `${PROJECT}/cad-files/m1/mapping`, {
        headers: jsonHeaders,
        body: '{"version":null}',
      }),
      [PROJECT, 'cad-files', 'm1', 'mapping'],
    );
    expect(response.status).toBe(200);
    expect(seen[0]?.method).toBe('PUT');
    expect(seen[0]?.bytes).toBe('{"version":null}'.length);
  });

  it('forwards Range and passes a 206 with Content-Range and Accept-Ranges for tiles.pmtiles', async () => {
    const archive = Buffer.from('0123456789');
    upstream = (req, res) => {
      const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
      if (!range) {
        res.writeHead(200, { 'content-type': 'application/vnd.pmtiles', 'accept-ranges': 'bytes' });
        res.end(archive);
        return;
      }
      const [from, to] = [Number(range[1]), Number(range[2])];
      const part = archive.subarray(from, to + 1);
      res
        .writeHead(206, {
          'content-type': 'application/vnd.pmtiles',
          'content-range': `bytes ${from}-${to}/${archive.length}`,
          'accept-ranges': 'bytes',
          'content-length': String(part.length),
        })
        .end(part);
    };
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const segments = [PROJECT, 'design-revisions', 'r1', 'tiles.pmtiles'];
    const response = await proxy(
      request('GET', `${PROJECT}/design-revisions/r1/tiles.pmtiles`, {
        headers: { range: 'bytes=2-5' },
      }),
      segments,
    );
    expect(seen[0]?.headers.range).toBe('bytes=2-5');
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('2345');

    const whole = await proxy(
      request('GET', `${PROJECT}/design-revisions/r1/tiles.pmtiles`),
      segments,
    );
    expect(whole.status).toBe(200);
    expect(whole.headers.get('accept-ranges')).toBe('bytes');
    expect(seen[1]?.headers.range).toBeUndefined();
  });

  it('passes 204 without a body', async () => {
    upstream = (_req, res) => void res.writeHead(204).end();
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const response = await proxy(
      request('DELETE', `${PROJECT}/work-orders/x`, { headers: jsonHeaders }),
      [PROJECT, 'work-orders', 'x'],
    );
    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
  });

  it('streams a 20 MB multipart upload without truncating it', async () => {
    const boundary = '----ftth';
    const head = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="big.dxf"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const chunk = Buffer.alloc(MB, 0x61);
    const total = head.length + 20 * chunk.length + tail.length;
    let produced = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (produced === 0) controller.enqueue(head);
        else if (produced <= 20) controller.enqueue(chunk);
        else {
          controller.enqueue(tail);
          controller.close();
        }
        produced += 1;
      },
    });
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const response = await proxy(
      request('POST', `${PROJECT}/cad-files`, {
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, origin: ORIGIN },
        body,
      }),
      [PROJECT, 'cad-files'],
    );
    expect(response.status).toBe(200);
    expect(seen[0]?.bytes).toBe(total);
    expect(seen[0]?.headers['content-type']).toBe(`multipart/form-data; boundary=${boundary}`);
  });

  it('passes a multipart PUT through (the invoice template replace)', async () => {
    const boundary = '----ftth';
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="t.xlsx"\r\nContent-Type: application/octet-stream\r\n\r\nxlsx\r\n--${boundary}--\r\n`;
    const proxy = createApiProxy({
      apiUrl,
      session: session('access-1'),
      resolvePath: (segments) => `/admin/${segments.join('/')}`,
    });
    const response = await proxy(
      request('PUT', 'contracts/c1/invoice-template', {
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, origin: ORIGIN },
        body,
      }),
      ['contracts', 'c1', 'invoice-template'],
    );
    expect(response.status).toBe(200);
    expect(seen[0]?.method).toBe('PUT');
    expect(seen[0]?.bytes).toBe(Buffer.byteLength(body));
  });

  it('passes the materials sheet PUT (multipart) and DELETE through the admin paths (ADR-065)', async () => {
    const boundary = '----ftth';
    const body = `--${boundary}
Content-Disposition: form-data; name="file"; filename="m.xlsx"
Content-Type: application/octet-stream

xlsx
--${boundary}--
`;
    const proxy = createApiProxy({
      apiUrl,
      session: session('access-1'),
      resolvePath: adminUpstreamPath,
    });
    const segments = ['contracts', 'c1', 'materials', 'sheet'];
    const put = await proxy(
      request('PUT', segments.join('/'), {
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, origin: ORIGIN },
        body,
      }),
      segments,
    );
    expect(put.status).toBe(200);
    expect(seen[0]?.method).toBe('PUT');
    expect(seen[0]?.url).toBe('/admin/contracts/c1/materials/sheet');
    expect(seen[0]?.bytes).toBe(Buffer.byteLength(body));
    const del = await proxy(
      request('DELETE', segments.join('/'), { headers: jsonHeaders }),
      segments,
    );
    expect(del.status).toBe(200);
    expect(seen[1]?.method).toBe('DELETE');
    expect(seen[1]?.url).toBe('/admin/contracts/c1/materials/sheet');
  });

  it('passes a multipart PUT of an edited .docx through (ADR-064)', async () => {
    const CERT = 'c1000000-0000-4000-8000-000000000001';
    const boundary = '----ftth';
    const body = `--${boundary}

Content-Disposition: form-data; name="file"; filename="t.docx"

Content-Type: application/octet-stream



docx

--${boundary}--

`;
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const segments = [PROJECT, 'certificates', CERT, 'documents', 'warranty.docx'];
    const response = await proxy(
      request('PUT', segments.join('/'), {
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, origin: ORIGIN },
        body,
      }),
      segments,
    );
    expect(response.status).toBe(200);
    expect(seen[0]?.method).toBe('PUT');
    expect(seen[0]?.url).toBe(`/projects/${PROJECT}/certificates/${CERT}/documents/warranty.docx`);
    expect(seen[0]?.bytes).toBe(Buffer.byteLength(body));
  });

  it('streams downloads chunk by chunk and keeps Content-Disposition', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    upstream = async (_req, res) => {
      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-disposition': "attachment; filename*=UTF-8''%D9%85%D8%AE%D8%B7%D8%B7.dxf",
      });
      res.write(Buffer.alloc(MB, 1));
      await gate; // the rest is only sent after the client got the first chunk
      for (let i = 0; i < 19; i += 1) res.write(Buffer.alloc(MB, 2));
      res.end();
    };
    const proxy = createApiProxy({ apiUrl, session: session('access-1') });
    const response = await proxy(request('GET', `${PROJECT}/cad-files/f1/content`), [
      PROJECT,
      'cad-files',
      'f1',
      'content',
    ]);
    expect(response.headers.get('content-disposition')).toContain("filename*=UTF-8''");
    expect(response.headers.get('content-type')).toBe('application/octet-stream');

    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const first = await reader.read(); // would hang if the proxy buffered the whole file
    expect(first.value?.length).toBeGreaterThan(0);
    release();
    let received = first.value?.length ?? 0;
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      received += next.value.length;
    }
    expect(received).toBe(20 * MB);
  });
});
