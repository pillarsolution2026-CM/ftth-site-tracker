import {
  ApiErrorSchema,
  ContractorPortalResponseSchema,
  MeResponseSchema,
  TokenPairSchema,
  type ContractorPortalResponse,
  type ErrorCode,
  type LoginRequest,
  type MeResponse,
  type TokenPair,
} from '@ftth/shared';
import type { TokenStorage } from '../../../shared/storage/token-storage';

export type ApiErrorCode = ErrorCode | 'NETWORK';

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly status: number,
    message?: string,
    /** The error body's `details` (e.g. `{ reason }` of a 409 CONFLICT); undefined when absent. */
    readonly details?: unknown,
  ) {
    super(message ?? code);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  storage: TokenStorage;
  fetchFn?: typeof fetch;
}

export interface AuthApi {
  login(credentials: LoginRequest): Promise<TokenPair>;
  me(): Promise<MeResponse>;
  /** The contractor's read-only view (ADR-053); 403 for any user that is not a contractor. */
  contractorPortal(): Promise<ContractorPortalResponse>;
  logout(): Promise<void>;
  /** True when a token pair is stored (session may still be expired). */
  hasSession(): Promise<boolean>;
  /** The stored access token for other API clients (sync); null when signed out. */
  accessToken(): Promise<string | null>;
  /** Rotates the token pair after a 401; false when the session is over (sign in again). */
  refreshSession(): Promise<boolean>;
  /**
   * Any other authenticated JSON call (ADR-073: the admin's review screens), with the same
   * one-time refresh on TOKEN_EXPIRED as `me`.
   */
  call<T>(
    path: string,
    schema: { parse(value: unknown): T },
    init?: { method: HttpMethod; body?: unknown },
  ): Promise<T>;
  /**
   * An authenticated file (ADR-074 part 2-B: the certificates' Excel, Word and PDF). A refused
   * file comes back as ApiError with the body's `details` (e.g. `{ reason }` of a 409).
   */
  download(path: string): Promise<DownloadedFile>;
  /**
   * Authenticated multipart upload (ADR-074 part 5): POST of `form` (the file and any payload),
   * the answer read with `schema`. Same one-time refresh on TOKEN_EXPIRED; the form is built again
   * for the retry because a sent form cannot be sent twice.
   */
  upload<T>(
    path: string,
    schema: { parse(value: unknown): T },
    buildForm: () => FormData,
    method?: 'POST' | 'PUT',
  ): Promise<T>;
}

export interface DownloadedFile {
  bytes: Uint8Array;
  contentType: string;
}

/** technical: the methods `call` sends (ADR-074: PUT and DELETE for the certificate drafts). */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export function createAuthApi({ baseUrl, storage, fetchFn }: ApiClientOptions): AuthApi {
  const doFetch: typeof fetch = fetchFn ?? ((...args) => fetch(...args));

  async function send(
    path: string,
    init: { method: HttpMethod; body?: unknown; form?: FormData; accessToken?: string },
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    // A multipart form sets its own Content-Type (with the boundary).
    if (init.body !== undefined && !init.form) headers['Content-Type'] = 'application/json';
    if (init.accessToken) headers.Authorization = `Bearer ${init.accessToken}`;
    try {
      return await doFetch(`${baseUrl}${path}`, {
        method: init.method,
        headers,
        body: init.form ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
      });
    } catch {
      throw new ApiError('NETWORK', 0);
    }
  }

  async function toError(response: Response): Promise<ApiError> {
    let code: ApiErrorCode = response.status === 401 ? 'TOKEN_INVALID' : 'INTERNAL';
    let details: unknown;
    try {
      const parsed = ApiErrorSchema.safeParse(await response.json());
      if (parsed.success) {
        code = parsed.data.code;
        details = parsed.data.details;
      }
    } catch {
      // Body was not JSON; keep the status-based fallback code.
    }
    return new ApiError(code, response.status, undefined, details);
  }

  async function parse<T>(response: Response, schema: { parse(value: unknown): T }): Promise<T> {
    if (!response.ok) throw await toError(response);
    try {
      // 204 No Content (a deleted draft): the schema reads null.
      return schema.parse(response.status === 204 ? null : await response.json());
    } catch {
      throw new ApiError('INTERNAL', response.status);
    }
  }

  // A single in-flight refresh, shared by concurrent requests, so a rotated token is never reused.
  let refreshing: Promise<TokenPair> | null = null;

  function refresh(): Promise<TokenPair> {
    refreshing ??= (async () => {
      try {
        const current = await storage.read();
        if (!current) throw new ApiError('TOKEN_INVALID', 401);
        const response = await send('/auth/refresh', {
          method: 'POST',
          body: { refreshToken: current.refreshToken },
        });
        const next = await parse(response, TokenPairSchema);
        await storage.write(next);
        return next;
      } catch (error) {
        // A rejected or unreachable-but-definitive refresh ends the session; network errors keep it.
        if (!(error instanceof ApiError) || error.code !== 'NETWORK') await storage.clear();
        throw error;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  /** Authenticated request. On 401 TOKEN_EXPIRED, rotates the refresh token and retries exactly once. */
  async function authedResponse(
    path: string,
    init: { method: HttpMethod; body?: unknown; buildForm?: () => FormData },
  ): Promise<Response> {
    const tokens = await storage.read();
    if (!tokens) throw new ApiError('TOKEN_INVALID', 401);
    const { buildForm, ...rest } = init;
    const sendWith = (accessToken: string) =>
      send(
        path,
        buildForm ? { ...rest, form: buildForm(), accessToken } : { ...rest, accessToken },
      );

    const first = await sendWith(tokens.accessToken);
    if (first.status !== 401) return first;

    const firstError = await toError(first);
    if (firstError.code !== 'TOKEN_EXPIRED') throw firstError;

    const renewed = await refresh();
    return sendWith(renewed.accessToken);
  }

  async function authed<T>(
    path: string,
    schema: { parse(value: unknown): T },
    init: { method: HttpMethod; body?: unknown } = { method: 'GET' },
  ): Promise<T> {
    return parse(await authedResponse(path, init), schema);
  }

  return {
    async login(credentials) {
      const response = await send('/auth/login', { method: 'POST', body: credentials });
      const tokens = await parse(response, TokenPairSchema);
      await storage.write(tokens);
      return tokens;
    },

    me: () => authed('/auth/me', MeResponseSchema),

    contractorPortal: () => authed('/contractor/me', ContractorPortalResponseSchema),

    async logout() {
      const tokens = await storage.read();
      try {
        if (tokens) {
          await send('/auth/logout', {
            method: 'POST',
            body: { refreshToken: tokens.refreshToken },
            accessToken: tokens.accessToken,
          });
        }
      } catch {
        // Offline logout still clears the local session.
      } finally {
        await storage.clear();
      }
    },

    async hasSession() {
      return (await storage.read()) !== null;
    },

    async accessToken() {
      return (await storage.read())?.accessToken ?? null;
    },

    call: (path, schema, init) => authed(path, schema, init),

    async download(path) {
      const response = await authedResponse(path, { method: 'GET' });
      if (!response.ok) throw await toError(response);
      try {
        return {
          bytes: new Uint8Array(await response.arrayBuffer()),
          contentType: response.headers.get('Content-Type') ?? 'application/octet-stream',
        };
      } catch {
        throw new ApiError('NETWORK', 0);
      }
    },

    async upload(path, schema, buildForm, method = 'POST') {
      return parse(await authedResponse(path, { method, buildForm }), schema);
    },

    async refreshSession() {
      try {
        await refresh();
        return true;
      } catch {
        return false;
      }
    },
  };
}
