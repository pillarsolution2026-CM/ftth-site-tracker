import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs';
import type { OfflineBundle, OfflineDrawing, SyncPushRequest } from '@ftth/shared';
import { testRandom } from '../../../shared/crypto/test-random';
import { createVault } from '../../../shared/crypto/vault';
import { contractorLeft, unsyncedTotals } from '../../update/model/update-wizard';
import { createLocalDatabase } from '../db/database';
import { localMigrations, localSchema } from '../db/schema';
import { FieldProvider, useField, type FieldDeps } from './FieldProvider';

/**
 * Owner's iPhone trial (2026-12-21): contractors registered on the work order after the drawing
 * was downloaded never reached the phone, because the bundle was downloaded once. The open
 * drawing's bundle is now refreshed quietly while the site map is in front.
 */

type Field = ReturnType<typeof useField>;

const PROJECT = '00000000-0000-4000-8000-0000000000a1';
const USER = '00000000-0000-4000-8000-0000000000e1';
const DRAWING = '00000000-0000-4000-8000-0000000000b1';
const DRAWING_2 = '00000000-0000-4000-8000-0000000000b2';
const REVISION = '00000000-0000-4000-8000-0000000000c1';
const REVISION_2 = '00000000-0000-4000-8000-0000000000c2';
const REVISION_B2 = '00000000-0000-4000-8000-0000000000c3';
const SITE = '00000000-0000-4000-8000-0000000000d1';
const BOX = '00000000-0000-4000-8000-0000000000f1';
const BOX_2 = '00000000-0000-4000-8000-0000000000f2';
const ITEM = '00000000-0000-4000-8000-0000000000a4';
const CONTRACTOR_LINE = '00000000-0000-4000-8000-0000000000e2';
const PHOTO = '00000000-0000-4000-8000-0000000000f9';
const E = 330_000;
const N = 3_340_000;

const drawingEntry = (drawingId: string, revisionId: string, revNo: number): OfflineDrawing => ({
  drawingId,
  siteId: SITE,
  siteName: 'Alpha',
  kind: drawingId === DRAWING ? 'general' : 'secondary',
  ordinal: 1,
  revision: {
    id: revisionId,
    revNo,
    publishedAt: '2026-12-01T08:00:00.000Z',
    tilesAvailable: false,
  },
});

const contractor = (recorded: string) => ({
  contractorLineId: CONTRACTOR_LINE,
  contractorId: '00000000-0000-4000-8000-0000000000e3',
  contractorName: 'مقاول أ',
  scope: null,
  quantity: '20',
  recordedQuantity: recorded,
  registeredOn: null,
});

function bundleOf(options: {
  serverTime: string;
  drawingId?: string;
  revisionId?: string;
  revNo?: number;
  contractors?: ReturnType<typeof contractor>[];
  recorded?: string;
  drawings?: OfflineDrawing[];
}): OfflineBundle {
  const drawingId = options.drawingId ?? DRAWING;
  const revisionId = options.revisionId ?? REVISION;
  return {
    serverTime: options.serverTime,
    project: { id: PROJECT, name: 'Test', crsEpsg: 32636 },
    scope: { kind: 'project' },
    drawings: options.drawings ?? [drawingEntry(DRAWING, REVISION, 1)],
    revision: {
      id: revisionId,
      drawingId,
      revNo: options.revNo ?? 1,
      publishedAt: '2026-12-01T08:00:00.000Z',
      tilesAvailable: false,
    },
    features: [
      {
        id: revisionId === REVISION ? BOX : BOX_2,
        type: 'box',
        code: '1-1',
        layer: 'sub',
        geometry: { type: 'Point', coordinates: [E, N] },
        lengthM: null,
      },
    ],
    asBuilt: [],
    elementGroups: [],
    catalog: [
      {
        id: ITEM,
        workOrderId: '00000000-0000-4000-8000-0000000000a6',
        workOrderNumber: 'WO-1',
        lineNo: 1,
        code: 'C-01',
        description: 'تركيب صندوق',
        unit: 'عدد',
        quantity: '2305',
        workType: 'civil',
        recordedQuantity: options.recorded ?? '0',
        group: null,
        needsDimensions: false,
        contractors: options.contractors ?? [],
      },
    ],
    settings: {
      gpsWarningDistanceM: 50,
      suggestedQuantity: 'unavailable',
      photoRequirements: { status: 'unavailable', byWorkType: {}, fallback: [] },
    },
  };
}

/** What the phone downloaded at the start of the day: no contractor registered yet. */
const cachedBundle = bundleOf({ serverTime: '2026-12-21T07:00:00.000Z' });

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const vault = createVault(async () => new Uint8Array(32).fill(5), testRandom);

class FakeApi {
  online = true;
  /** No answer to bootstraps only (the sync round still works, so no backoff timer runs). */
  bootstrapDown = false;
  /** What the server builds for each bootstrap (per drawing). */
  bundles = new Map<string, OfflineBundle>();
  /** Bootstrap requests, by drawing id ('' without one). */
  bootstraps: string[] = [];
  /** Answer the next bootstraps with this HTTP status instead. */
  failWith: number | null = null;
  /** Holds each bootstrap answer until `release()` (to look at the screen while it loads). */
  gate: Promise<void> | null = null;
  private open: (() => void) | null = null;
  pushes: SyncPushRequest[] = [];
  /** Server clock of the push answers. */
  pushTime = '2026-12-21T09:00:00.000Z';
  /** Bytes of the one photo the server received. */
  uploaded = 0;

  hold() {
    this.gate = new Promise((resolve) => {
      this.open = resolve;
    });
  }

  release() {
    this.open?.();
    this.gate = null;
  }

  fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!this.online) throw new TypeError('Network request failed');
    const url = String(input);
    if (url.includes('/sync/bootstrap')) {
      const asked = /drawingId=([^&]+)/.exec(url)?.[1] ?? '';
      this.bootstraps.push(asked);
      if (this.gate) await this.gate;
      if (!this.online || this.bootstrapDown) throw new TypeError('Network request failed');
      if (this.failWith !== null) return json(this.failWith, { code: 'X', message: 'x' });
      const bundle = this.bundles.get(asked) ?? this.bundles.get(DRAWING);
      return bundle ? json(200, bundle) : json(404, { code: 'NOT_FOUND', message: url });
    }
    if (url.endsWith('/sync/push')) {
      const request = JSON.parse(String(init?.body)) as SyncPushRequest;
      this.pushes.push(request);
      return json(200, {
        serverTime: this.pushTime,
        results: request.ops.map((op, i) => ({
          clientOpId: op.clientOpId,
          outcome: 'applied',
          updateId: `00000000-0000-4000-8000-00000000${String(i).padStart(4, '0')}`,
        })),
      });
    }
    const photo = /\/sync\/photos\/([^/]+)(\/content)?$/.exec(url);
    if (photo?.[1]) {
      if (photo[2]) this.uploaded = (init?.body as Uint8Array).length;
      return json(200, {
        photoId: photo[1],
        sizeBytes: 4,
        receivedBytes: this.uploaded,
        state: this.uploaded === 4 ? 'stored' : 'receiving',
      });
    }
    if (url.includes('/sync/changes')) {
      return json(200, {
        serverTime: this.pushTime,
        cursor: '0',
        hasMore: false,
        updates: [],
        asBuiltEdits: [],
      });
    }
    return json(404, { code: 'NOT_FOUND', message: url });
  });
}

/** Device services with a hand-driven clock and timers, and the listeners the app would call. */
function setup() {
  const api = new FakeApi();
  api.bundles.set(
    DRAWING,
    bundleOf({ serverTime: '2026-12-21T10:00:00.000Z', contractors: [contractor('0')] }),
  );
  const files = new Map<string, string>();
  const online: (() => void)[] = [];
  const foreground: (() => void)[] = [];
  const timers: { at: number; callback: () => void; cleared: boolean }[] = [];
  const clock = { now: 1_000_000 };
  let refreshes = 0;
  const deps: FieldDeps = {
    db: createLocalDatabase(
      new LokiJSAdapter({
        schema: localSchema,
        migrations: localMigrations,
        useWebWorker: false,
        useIncrementalIndexedDB: false,
        dbName: `field-${Math.random()}`,
      }),
    ),
    baseUrl: 'http://api.test',
    files: {
      readText: async (name) => files.get(name) ?? null,
      writeText: async (name, text) => void files.set(name, text),
    },
    readFileBytes: async () => vault.sealBytes(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])),
    vault,
    accessToken: async () => 'token',
    refreshSession: async () => {
      refreshes += 1;
      return true;
    },
    deviceId: async () => '00000000-0000-4000-8000-0000000000d9',
    onOnline: (callback) => {
      online.push(callback);
      return () => online.splice(online.indexOf(callback), 1);
    },
    onForeground: (callback) => {
      foreground.push(callback);
      return () => foreground.splice(foreground.indexOf(callback), 1);
    },
    fetchFn: api.fetch as unknown as typeof fetch,
    refreshClock: {
      now: () => clock.now,
      setTimer: (callback, ms) => {
        const timer = { at: clock.now + ms, callback, cleared: false };
        timers.push(timer);
        return timer;
      },
      clearTimer: (handle) => {
        (handle as { cleared: boolean }).cleared = true;
      },
    },
  };
  return {
    api,
    deps,
    files,
    refreshes: () => refreshes,
    /** Moves the clock on and fires the timers that came due. */
    advance: async (ms: number) => {
      clock.now += ms;
      await act(async () => {
        for (const timer of timers.filter((t) => !t.cleared && t.at <= clock.now)) {
          timer.cleared = true;
          timer.callback();
        }
      });
    },
    goOnline: () => act(async () => online.forEach((cb) => cb())),
    toForeground: () => act(async () => foreground.forEach((cb) => cb())),
  };
}

/** The phone as it is after downloading the drawing once: the bundle and the drawing index. */
async function cache(
  files: Map<string, string>,
  bundles: OfflineBundle[] = [cachedBundle],
  drawings: OfflineDrawing[] = [drawingEntry(DRAWING, REVISION, 1)],
) {
  for (const bundle of bundles) {
    const drawingId = bundle.revision?.drawingId ?? '';
    files.set(
      `bundle-${USER}-${PROJECT}-${drawingId}.json`,
      await vault.sealText(JSON.stringify(bundle)),
    );
  }
  files.set(
    `drawings-${USER}-${PROJECT}.json`,
    JSON.stringify({
      last: { siteId: SITE, drawingId: DRAWING },
      downloaded: Object.fromEntries(
        bundles.map((b) => [b.revision?.drawingId ?? '', b.revision?.revNo ?? 1]),
      ),
      drawings,
    }),
  );
}

/** Stands for the site map: says when it is in front (the route's focus effect) and shows the line. */
function SiteMap({ focused, onField }: { focused: boolean; onField: (field: Field) => void }) {
  const field = useField();
  onField(field);
  const { siteMapFocused } = field;
  useEffect(() => (focused ? siteMapFocused() : undefined), [focused, siteMapFocused]);
  const item = field.bundle?.catalog[0];
  return (
    <>
      <Text testID="status">{field.bundleStatus}</Text>
      <Text testID="contractors">
        {item ? item.contractors.map((c) => c.contractorName).join(',') || 'none' : 'no bundle'}
      </Text>
      <Text testID="recorded">{item?.recordedQuantity ?? ''}</Text>
    </>
  );
}

async function open(deps: FieldDeps, focused = true) {
  let latest: Field | null = null;
  const statuses: string[] = [];
  const onField = (field: Field) => {
    latest = field;
    statuses.push(field.bundleStatus);
  };
  const view = await render(
    <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
      <SiteMap focused={focused} onField={onField} />
    </FieldProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('ready'));
  return {
    field: () => latest as unknown as Field,
    statuses,
    setFocused: (next: boolean) =>
      view.rerender(
        <FieldProvider projectId={PROJECT} userId={USER} deps={deps}>
          <SiteMap focused={next} onField={onField} />
        </FieldProvider>,
      ),
  };
}

const contractorsShown = () => screen.getByTestId('contractors').props.children as string;

jest.setTimeout(30_000);

describe('quiet refresh of the open drawing (owner trial 2026-12-21)', () => {
  it('brings contractors registered after the download when the site map comes into view', async () => {
    const { api, deps, files } = setup();
    await cache(files);
    api.hold();
    const { field, statuses } = await open(deps);
    // The cached copy shows at once while the fresh one loads; the map is never blanked.
    expect(contractorsShown()).toBe('none');
    const before = field().bundle;
    await waitFor(() => expect(api.bootstraps).toEqual([DRAWING]));
    expect(field().bundleStatus).toBe('ready');
    await act(async () => api.release());
    await waitFor(() => expect(contractorsShown()).toBe('مقاول أ'));
    // Same revision: the features array is the very same object, so the map keeps its pan/zoom.
    expect(field().bundle?.features).toBe(before?.features);
    expect(field().bundle?.serverTime).toBe('2026-12-21T10:00:00.000Z');
    expect(statuses.slice(statuses.indexOf('ready'))).not.toContain('downloading');
    expect(statuses.slice(statuses.indexOf('ready'))).not.toContain('loading');
    // Saved on the phone: the next start offline shows the contractor too.
    const sealed = files.get(`bundle-${USER}-${PROJECT}-${DRAWING}.json`) ?? '';
    expect(JSON.parse(await vault.openText(sealed)).catalog[0].contractors).toHaveLength(1);
    // One download only, though the first sync round also asked for one.
    expect(api.bootstraps).toHaveLength(1);
  });

  it('keeps the drawing on screen, unchanged, when offline or the server fails', async () => {
    const { api, deps, files, refreshes } = setup();
    await cache(files);
    api.bootstrapDown = true;
    const { field, statuses } = await open(deps);
    const before = field().bundle;
    let refreshed = true;
    await act(async () => {
      refreshed = await field().refreshBundle();
    });
    expect(refreshed).toBe(false);
    expect(field().bundle).toBe(before);
    expect(field().bundleStatus).toBe('ready');
    expect(contractorsShown()).toBe('none');

    api.bootstrapDown = false;
    api.failWith = 500;
    await act(async () => {
      refreshed = await field().refreshBundle();
    });
    expect(refreshed).toBe(false);
    expect(field().bundle).toBe(before);

    // 401: the session is refreshed once, then the user is not bothered.
    api.failWith = 401;
    await act(async () => {
      refreshed = await field().refreshBundle();
    });
    expect(refreshed).toBe(false);
    expect(refreshes()).toBe(1);
    expect(field().bundle).toBe(before);
    expect(statuses.slice(statuses.indexOf('ready'))).toEqual(
      statuses.slice(statuses.indexOf('ready')).map(() => 'ready'),
    );
  });

  it('refreshes at most once every 30 seconds per drawing, and never twice at once', async () => {
    const { api, deps, files, advance } = setup();
    await cache(files);
    const { field, setFocused } = await open(deps);
    await waitFor(() => expect(contractorsShown()).toBe('مقاول أ'));
    expect(api.bootstraps).toHaveLength(1);
    // Back from the update screen 10 s later: no second download.
    await act(async () => setFocused(false));
    await advance(10_000);
    await act(async () => setFocused(true));
    await advance(0);
    expect(api.bootstraps).toHaveLength(1);
    // 31 s after the first one it may refresh again.
    await act(async () => setFocused(false));
    await advance(21_000);
    await act(async () => setFocused(true));
    await waitFor(() => expect(api.bootstraps).toHaveLength(2));
    // Two asks while one is running share it (an explicit refresh skips the 30 s wait).
    api.hold();
    let a: Promise<boolean> = Promise.resolve(false);
    let b: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      a = field().refreshBundle();
      b = field().refreshBundle();
    });
    expect(api.bootstraps).toHaveLength(3);
    await act(async () => api.release());
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    expect(api.bootstraps).toHaveLength(3);
  });

  it('refreshes after a sync round, on network back and in front only while the map is in front', async () => {
    const { api, deps, files, advance, goOnline, toForeground } = setup();
    await cache(files);
    const { field, setFocused } = await open(deps, false);
    // Not in front (the update screen is open over it): nothing is swapped under it.
    await goOnline();
    await toForeground();
    await act(async () => field().syncNow());
    await advance(60_000);
    expect(api.bootstraps).toHaveLength(0);
    expect(contractorsShown()).toBe('none');

    await act(async () => setFocused(true));
    await waitFor(() => expect(api.bootstraps).toHaveLength(1));
    await waitFor(() => expect(contractorsShown()).toBe('مقاول أ'));

    // In front: each trigger refreshes, once its 30 s are over.
    await advance(31_000);
    await toForeground();
    await waitFor(() => expect(api.bootstraps).toHaveLength(2));
    await advance(31_000);
    await goOnline();
    await waitFor(() => expect(api.bootstraps).toHaveLength(3));
    await advance(31_000);
    await act(async () => field().syncNow());
    await waitFor(() => expect(api.bootstraps).toHaveLength(4));
  });

  it('keeps a refresh that ends after an update screen opened, and shows it back on the map', async () => {
    const { api, deps, files } = setup();
    await cache(files);
    api.hold();
    const { field, setFocused } = await open(deps);
    await waitFor(() => expect(api.bootstraps).toHaveLength(1));
    // The supervisor taps «سجّل شغل» while the download runs: the update screen is over the map.
    await act(async () => setFocused(false));
    const before = field().bundle;
    await act(async () => api.release());
    await waitFor(async () => {
      const sealed = files.get(`bundle-${USER}-${PROJECT}-${DRAWING}.json`) ?? '';
      expect(JSON.parse(await vault.openText(sealed)).catalog[0].contractors).toHaveLength(1);
    });
    expect(field().bundle).toBe(before);
    expect(contractorsShown()).toBe('none');
    // Back on the map: the fresh copy shows at once, without downloading again.
    await act(async () => setFocused(true));
    await waitFor(() => expect(contractorsShown()).toBe('مقاول أ'));
    expect(field().bundle?.features).toBe(before?.features);
    expect(api.bootstraps).toHaveLength(1);
  });

  it('takes a newly published revision with its own features and notes it as downloaded', async () => {
    const { api, deps, files } = setup();
    await cache(files);
    api.bundles.set(
      DRAWING,
      bundleOf({
        serverTime: '2026-12-21T10:00:00.000Z',
        revisionId: REVISION_2,
        revNo: 2,
        drawings: [drawingEntry(DRAWING, REVISION_2, 2)],
      }),
    );
    api.hold();
    const { field } = await open(deps);
    const before = field().bundle?.features;
    await act(async () => api.release());
    await waitFor(() => expect(field().bundle?.revision?.id).toBe(REVISION_2));
    expect(field().bundle?.features).not.toBe(before);
    expect(field().bundle?.features[0]?.id).toBe(BOX_2);
    expect(field().downloadedDrawings).toEqual({ [DRAWING]: 2 });
  });

  it('opens a drawing kept on the phone at once, then refreshes it quietly', async () => {
    const { api, deps, files } = setup();
    const drawings = [drawingEntry(DRAWING, REVISION, 1), drawingEntry(DRAWING_2, REVISION_B2, 1)];
    const second = bundleOf({
      serverTime: '2026-12-21T07:00:00.000Z',
      drawingId: DRAWING_2,
      revisionId: REVISION_B2,
      drawings,
    });
    await cache(files, [{ ...cachedBundle, drawings }, second], drawings);
    api.bundles.set(DRAWING, bundleOf({ serverTime: '2026-12-21T10:00:00.000Z', drawings }));
    api.bundles.set(
      DRAWING_2,
      bundleOf({
        serverTime: '2026-12-21T10:00:00.000Z',
        drawingId: DRAWING_2,
        revisionId: REVISION_B2,
        contractors: [contractor('0')],
        drawings,
      }),
    );
    const { field } = await open(deps);
    await waitFor(() => expect(api.bootstraps).toEqual([DRAWING]));
    api.hold();
    await act(async () => {
      await field().selectDrawing(drawings[1] as OfflineDrawing);
    });
    // The phone's copy is on screen before the network answers.
    expect(field().bundle?.revision?.drawingId).toBe(DRAWING_2);
    expect(contractorsShown()).toBe('none');
    await waitFor(() => expect(api.bootstraps).toEqual([DRAWING, DRAWING_2]));
    await act(async () => api.release());
    await waitFor(() => expect(contractorsShown()).toBe('مقاول أ'));
    expect(field().bundle?.revision?.drawingId).toBe(DRAWING_2);
  });

  it('waits while As-Built editing is open on the map, and refreshes when it closes', async () => {
    const { api, deps, files, advance, toForeground } = setup();
    await cache(files);
    api.bootstrapDown = true;
    const { field } = await open(deps);
    // The first sync round is over (each failed try leaves the next trigger free to try again).
    await waitFor(() => expect(field().lastSyncAt).not.toBeNull());
    await waitFor(() => expect(api.bootstraps.length).toBeGreaterThan(0));
    let resume: () => void = () => undefined;
    await act(async () => {
      resume = field().pauseBundleRefresh();
    });
    const tries = api.bootstraps.length;
    api.bootstrapDown = false;
    await advance(31_000);
    await toForeground();
    await act(async () => field().syncNow());
    await advance(0);
    expect(api.bootstraps).toHaveLength(tries);
    expect(contractorsShown()).toBe('none');
    await act(async () => resume());
    await waitFor(() => expect(api.bootstraps).toHaveLength(tries + 1));
    await waitFor(() => expect(contractorsShown()).toBe('مقاول أ'));
  });

  it("counts the phone's own work once after a refresh, whatever the phone clock says", async () => {
    const { api, deps, files, advance } = setup();
    api.bundles.set(
      DRAWING,
      bundleOf({ serverTime: '2026-12-21T07:00:00.000Z', contractors: [contractor('15')] }),
    );
    await cache(files, [
      bundleOf({ serverTime: '2026-12-21T07:00:00.000Z', contractors: [contractor('15')] }),
    ]);
    api.online = false;
    const { field } = await open(deps);
    const left = () => {
      const f = field();
      const line = f.bundle?.catalog[0]?.contractors[0];
      if (!line || !f.bundle) return null;
      return contractorLeft(line, unsyncedTotals(f.entries, f.bundle.serverTime).byContractorLine);
    };
    expect(left()).toBe('5');
    // Recorded offline with a phone clock one day ahead: 4 on the contractor.
    await act(async () => {
      await field().record(
        {
          kind: 'execution_update.record',
          clientOpId: '00000000-0000-4000-8000-0000000000c9',
          capturedAt: '2026-12-22T08:00:00.000Z',
          payload: {
            featureId: BOX,
            drawingId: null,
            designRevisionId: REVISION,
            workType: 'civil',
            lines: [
              {
                workOrderItemId: ITEM,
                quantity: '4',
                role: 'work',
                performer: { kind: 'contractor', contractorLineId: CONTRACTOR_LINE },
                dimensions: null,
              },
            ],
            label: null,
            note: null,
            gps: null,
            photos: [
              {
                photoId: PHOTO,
                requirementKey: 'general',
                sha256: 'b'.repeat(64),
                sizeBytes: 4,
                contentType: 'image/jpeg',
                takenAt: '2026-12-22T08:00:00.000Z',
                gps: null,
              },
            ],
            acknowledgedWarnings: [],
            workDate: null,
          },
        },
        [{ photoId: PHOTO, fileUri: 'file:///photos/p.jpg', sizeBytes: 4 }],
      );
    });
    await waitFor(() => expect(left()).toBe('1'));
    // Network back: the server applies it at 09:00 (its clock) and counts it from then on.
    api.online = true;
    api.pushTime = '2026-12-21T09:00:00.000Z';
    api.bundles.set(
      DRAWING,
      bundleOf({ serverTime: '2026-12-21T10:00:00.000Z', contractors: [contractor('19')] }),
    );
    await advance(31_000);
    api.hold();
    await act(async () => field().syncNow());
    await waitFor(() => expect(api.pushes).toHaveLength(1));
    await waitFor(() => expect(field().entries[0]?.state).toBe('applied'));
    // Sent, the bundle of 07:00 does not have it yet: still 20 - 15 - 4.
    expect(field().bundle?.serverTime).toBe('2026-12-21T07:00:00.000Z');
    expect(left()).toBe('1');
    await waitFor(() => expect(api.bootstraps.length).toBeGreaterThan(0));
    await act(async () => api.release());
    await waitFor(() => expect(field().bundle?.serverTime).toBe('2026-12-21T10:00:00.000Z'));
    // 20 - 19 on the server; the phone's 4 are part of the 19, not added again.
    expect(left()).toBe('1');
  });
});
