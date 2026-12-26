import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SyncPushRequest } from '@ftth/shared';
import { createApiProxy } from '@/shared/server/api-proxy';
import { recordingApi } from './recording-api';

const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ID = '7a000000-0000-4000-8000-00000000000b';
const ORIGIN = 'https://web.test';

/** The browser's calls, answered by the real gateway of the web in front of a server that says 200. */
function throughTheGateway(): { method: string; path: string; status: number }[] {
  const calls: { method: string; path: string; status: number }[] = [];
  const proxy = createApiProxy({
    apiUrl: 'https://api.test',
    session: {
      accessToken: () => 'access',
      refreshToken: () => 'refresh',
      save: () => undefined,
      clear: () => undefined,
    },
    fetchImpl: async () => Response.json({}),
  });
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const url = new URL(path, ORIGIN);
    const headers = new Headers(init.headers);
    headers.set('origin', ORIGIN);
    headers.set('host', new URL(ORIGIN).host);
    const { method, body } = init;
    const response = await proxy(
      new Request(url, { method, headers, body }),
      url.pathname.replace('/api/projects/', '').split('/'),
    );
    calls.push({ method: init.method ?? 'GET', path: url.pathname, status: response.status });
    return response;
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('recordingApi', () => {
  // The screen's own tests use a fake api, so a route the gateway does not know shows only here.
  it('asks only for routes the gateway of the web lets through', async () => {
    const calls = throughTheGateway();
    const asked = {
      bootstrap: () => recordingApi.bootstrap(PROJECT, ID),
      drawingState: () => recordingApi.drawingState(PROJECT, ID),
      revisionView: () => recordingApi.revisionView(PROJECT, ID),
      push: () => recordingApi.push(PROJECT, {} as SyncPushRequest, ID),
      photoStatus: () => recordingApi.photoStatus(PROJECT, ID, ID),
      putChunk: () => recordingApi.putChunk(PROJECT, ID, 0, new Uint8Array([1]), ID),
    } satisfies Record<keyof typeof recordingApi, () => Promise<unknown>>;
    // `{}` is no answer of the server: only the way there is looked at.
    for (const ask of Object.values(asked)) await ask().catch(() => undefined);
    expect(calls).toHaveLength(Object.keys(asked).length);
    expect(calls.filter((call) => call.status !== 200)).toEqual([]);
  });
});
