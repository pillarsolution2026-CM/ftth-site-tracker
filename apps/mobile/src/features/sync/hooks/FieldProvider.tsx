import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { Database } from '@nozbe/watermelondb';
import type {
  AsBuiltEdit,
  DrawingStateSource,
  OfflineBundle,
  OfflineDrawing,
  RecordAsBuiltEditOp,
  SyncOp,
} from '@ftth/shared';
import {
  createHttpTransport,
  SyncEngine,
  TransportError,
  type OutboxEntry,
  type SyncOutcome,
} from '@ftth/sync';
import { fetchBackgroundMeta, fetchBackgroundView } from '../api/background-api';
import { fetchOfflineBundle } from '../api/bundle-api';
import { fetchDrawingState } from '../api/state-api';
import {
  obtainBackground,
  type BackgroundSource,
  type BackgroundState,
  type CachedBackground,
} from '../model/background-cache';
import {
  WatermelonSyncStore,
  type LocalPhotoFile,
  type OutboxSummary,
  type ReadFileBytes,
} from '../db/watermelon-sync-store';
import type { Vault } from '../../../shared/crypto/vault';
import {
  EMPTY_INDEX,
  loadCachedBundle,
  loadDrawingIndex,
  pruneRemovedDrawings,
  saveBundle,
  saveDrawingIndex,
  withDownloadedBundle,
  type DrawingIndex,
  type TextFiles,
} from '../model/bundle-cache';
import { RefreshThrottle, refreshKeyOf, withSteadyFeatures } from '../model/bundle-refresh';
import { drawingsToDownload, pickInitialDrawing } from '../model/drawing-picker';
import { loadCachedState, newerState, saveState } from '../model/state-cache';
import { SyncScheduler } from '../model/sync-scheduler';

/** Clock and timers of the automatic bundle refresh (tests drive them by hand). */
export interface RefreshClock {
  now(): number;
  setTimer(callback: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

const SYSTEM_CLOCK: RefreshClock = {
  now: () => Date.now(),
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Everything the field screens need from the device; the app wires the native ones. */
export interface FieldDeps {
  db: Database;
  baseUrl: string;
  files: TextFiles;
  /** Raw (sealed) bytes of a file; the store opens them with `vault`. */
  readFileBytes: ReadFileBytes;
  /** Seals what the app keeps on the phone (ADR-025). */
  vault: Vault;
  accessToken(): Promise<string | null>;
  refreshSession(): Promise<boolean>;
  /** Stable id of this installation (sent with every push). */
  deviceId(): Promise<string>;
  /** Calls back when connectivity returns; returns an unsubscribe function. */
  onOnline(callback: () => void): () => void;
  /** Calls back when the app comes to the foreground. */
  onForeground(callback: () => void): () => void;
  fetchFn?: typeof fetch;
  /** Default: the system clock and setTimeout. */
  refreshClock?: RefreshClock;
}

export type BundleStatus = 'loading' | 'missing' | 'downloading' | 'ready' | 'error';
export type SyncState = 'idle' | 'syncing' | SyncOutcome;

interface FieldContextValue {
  projectId: string;
  bundle: OfflineBundle | null;
  bundleStatus: BundleStatus;
  syncState: SyncState;
  summary: OutboxSummary;
  lastSyncAt: string | null;
  entries: OutboxEntry[];
  /** The drawing itself under the features of the open drawing (owner 2026-12-20). */
  background: CachedBackground | null;
  backgroundState: BackgroundState;
  /** Server copies of As-Built edits pulled by sync (ADR-030). */
  asBuiltEdits: AsBuiltEdit[];
  /**
   * ADR-097: the As-Built state of the open drawing as last downloaded (kept on the phone), null
   * while there is none (never downloaded, an older server). Use `useBuiltState` for the drawing
   * with the device's own unsent work on it.
   */
  drawingState: DrawingStateSource | null;
  /** Downloads the state of the open drawing again, quietly; true when the fresh copy was taken. */
  refreshDrawingState(): Promise<boolean>;
  userId: string;
  store: WatermelonSyncStore;
  /** Published drawings of the project as last downloaded (ADR-049 part B). */
  drawings: OfflineDrawing[];
  /** drawingId to the revision number held on the phone: what works offline. */
  downloadedDrawings: Readonly<Record<string, number>>;
  /** Downloads the given drawing (default: the one open now, else the server default). */
  download(drawingId?: string | null): Promise<boolean>;
  /** Background download of the other drawings: done of total, null when idle. */
  autoProgress: { done: number; total: number } | null;
  /** Set when a picked drawing is not on the phone and could not be downloaded. */
  drawingUnavailable: boolean;
  clearDrawingUnavailable(): void;
  /** Opens a drawing from the phone, or downloads it when it is not there yet. */
  selectDrawing(drawing: OfflineDrawing): Promise<boolean>;
  /**
   * Downloads the open drawing again without touching the screen: the drawing shown stays while
   * it loads and when it fails (offline, server error, session ended). True when the fresh copy
   * was taken. Brings what changed on the server since the download: contractors of each line,
   * recorded quantities, groups, materials, settings and the list of drawings.
   */
  refreshBundle(): Promise<boolean>;
  /**
   * The site map calls it when it comes into view (its focus effect) and the returned function
   * when it leaves. Automatic refreshes (coming into view, after a sync, network back, app back in
   * front) run only while it is in front, so a bundle is never swapped under an update being filled
   * in; at most one per drawing every 30 s.
   */
  siteMapFocused(): () => void;
  /** Holds automatic refreshes (As-Built editing on the map); call the result to let them run. */
  pauseBundleRefresh(): () => void;
  syncNow(): void;
  /** Saves an update and its photos on the device, then asks for a sync. */
  record(op: SyncOp, files: readonly LocalPhotoFile[]): Promise<void>;
  /** Saves all As-Built edits of one session in one local transaction, then asks for a sync. */
  recordAsBuilt(ops: readonly RecordAsBuiltEditOp[]): Promise<void>;
}

const FieldContext = createContext<FieldContextValue | null>(null);

const EMPTY_SUMMARY: OutboxSummary = { pending: 0, rejected: 0, photosWaiting: 0, photosFailed: 0 };

export function FieldProvider({
  projectId,
  userId,
  deps,
  children,
}: {
  projectId: string;
  /** The signed-in user; the outbox, photos and cached data are kept per user. */
  userId: string;
  deps: FieldDeps;
  children: ReactNode;
}) {
  const store = useMemo(
    () => new WatermelonSyncStore(deps.db, projectId, userId, deps.readFileBytes, deps.vault),
    [deps.db, deps.readFileBytes, deps.vault, projectId, userId],
  );
  const [bundle, setBundle] = useState<OfflineBundle | null>(null);
  const [bundleStatus, setBundleStatus] = useState<BundleStatus>('loading');
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [summary, setSummary] = useState<OutboxSummary>(EMPTY_SUMMARY);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [entries, setEntries] = useState<OutboxEntry[]>([]);
  const [asBuiltEdits, setAsBuiltEdits] = useState<AsBuiltEdit[]>([]);
  const [drawingState, setDrawingState] = useState<DrawingStateSource | null>(null);
  const [index, setIndex] = useState<DrawingIndex>(EMPTY_INDEX);
  const indexRef = useRef<DrawingIndex>(EMPTY_INDEX);
  const schedulerRef = useRef<SyncScheduler | null>(null);
  const [autoProgress, setAutoProgress] = useState<{ done: number; total: number } | null>(null);
  const [drawingUnavailable, setDrawingUnavailable] = useState(false);
  const [background, setBackground] = useState<CachedBackground | null>(null);
  const [backgroundState, setBackgroundState] = useState<BackgroundState>('loading');
  /** Bumped when the network returns, so a background that could not be fetched is tried again. */
  const [backgroundRetry, setBackgroundRetry] = useState(0);
  const backgroundRef = useRef<CachedBackground | null>(null);
  const autoRunning = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // ---- quiet refresh of the open drawing (owner's iPhone trial, 2026-12-21) ----
  const clock = deps.refreshClock ?? SYSTEM_CLOCK;
  /** The bundle on screen, for callbacks that must not wait for a render. */
  const bundleRef = useRef<OfflineBundle | null>(null);
  const throttle = useRef(new RefreshThrottle());
  /** The As-Built state of the open drawing has its own 30 s limit and trailing refresh. */
  const stateThrottle = useRef(new RefreshThrottle());
  const stateTrailing = useRef<unknown>(null);
  /** Site maps in front (their focus effects) and holds (As-Built editing). */
  const focusCount = useRef(0);
  const pauseCount = useRef(0);
  const downloading = useRef(false);
  const inflight = useRef<{
    key: string;
    promise: Promise<boolean>;
    /** An explicit refresh shows its result even when the map is not in front. */
    always: boolean;
  } | null>(null);
  /** A fresh copy of the open drawing that came while the map was not free to show it. */
  const parked = useRef<{ target: string | null; bundle: OfflineBundle } | null>(null);
  const trailing = useRef<unknown>(null);

  const showBundle = useCallback((next: OfflineBundle | null) => {
    bundleRef.current = next;
    // Whatever is shown now is at least as fresh as a copy kept for later.
    parked.current = null;
    setBundle(next);
  }, []);

  /** One bundle of one drawing, refreshing the session once on 401. */
  const fetchBundle = useCallback(
    async (target: string | null): Promise<OfflineBundle> => {
      const request = async () =>
        fetchOfflineBundle({
          baseUrl: deps.baseUrl,
          projectId,
          drawingId: target,
          accessToken: await deps.accessToken(),
          ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
        });
      try {
        return await request();
      } catch (error) {
        if (!(error instanceof TransportError && error.status === 401)) throw error;
        if (!(await deps.refreshSession())) throw error;
        return request();
      }
    },
    [deps, projectId],
  );

  /** The drawing under the features, refreshing the session once on 401 (as the bundle). */
  const backgroundSource = useMemo<BackgroundSource>(() => {
    const withToken = async <T,>(call: (accessToken: string | null) => Promise<T>): Promise<T> => {
      try {
        return await call(await deps.accessToken());
      } catch (error) {
        if (!(error instanceof TransportError && error.status === 401)) throw error;
        if (!(await deps.refreshSession())) throw error;
        return call(await deps.accessToken());
      }
    };
    const base = (drawingId: string, accessToken: string | null) => ({
      baseUrl: deps.baseUrl,
      projectId,
      drawingId,
      accessToken,
      ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
    });
    return {
      meta: (drawingId) => withToken((token) => fetchBackgroundMeta(base(drawingId, token))),
      view: (drawingId, revisionId) =>
        withToken((token) => fetchBackgroundView({ ...base(drawingId, token), revisionId })),
    };
  }, [deps, projectId]);

  /** Keeps a drawing's background on the phone; never fails the caller. */
  const keepBackground = useCallback(
    async (drawingId: string, revisionId: string) =>
      obtainBackground({
        files: deps.files,
        vault: deps.vault,
        userId,
        projectId,
        drawingId,
        revisionId,
        source: backgroundSource,
      }).catch(() => ({ state: 'unavailable' as const, background: null })),
    [backgroundSource, deps.files, deps.vault, projectId, userId],
  );

  /** One drawing's As-Built state, refreshing the session once on 401 (as the bundle). */
  const fetchState = useCallback(
    async (drawingId: string): Promise<DrawingStateSource> => {
      const request = async () =>
        fetchDrawingState({
          baseUrl: deps.baseUrl,
          projectId,
          drawingId,
          accessToken: await deps.accessToken(),
          ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
        });
      try {
        return await request();
      } catch (error) {
        if (!(error instanceof TransportError && error.status === 401)) throw error;
        if (!(await deps.refreshSession())) throw error;
        return request();
      }
    },
    [deps, projectId],
  );

  /**
   * Downloads and keeps one drawing's state; shows it when that drawing is still the open one.
   * Never throws: a failed download leaves what the phone has and never blocks recording.
   */
  const refreshState = useCallback(
    async (drawingId: string | null): Promise<boolean> => {
      if (!drawingId) return false;
      try {
        const fresh = await fetchState(drawingId);
        try {
          await saveState(deps.files, deps.vault, userId, projectId, fresh);
        } catch {
          // Not kept (a full phone): used now, downloaded again next time.
        }
        if (!mounted.current) return false;
        if ((bundleRef.current?.revision?.drawingId ?? null) === drawingId) {
          setDrawingState((held) => newerState(held, fresh));
        }
        return true;
      } catch {
        return false;
      }
    },
    [deps.files, deps.vault, fetchState, projectId, userId],
  );

  const updateIndex = useCallback(
    async (next: DrawingIndex) => {
      indexRef.current = next;
      setIndex(next);
      await saveDrawingIndex(deps.files, userId, projectId, next);
    },
    [deps.files, projectId, userId],
  );

  /**
   * Downloads every published drawing that is missing or older on the phone, one by one, without
   * changing the open drawing. A failure stops the run; the next trigger retries. Never awaited
   * by recording, so it cannot block it.
   */
  const autoDownload = useCallback(async () => {
    if (autoRunning.current) return;
    autoRunning.current = true;
    try {
      const todo = drawingsToDownload(indexRef.current.drawings, indexRef.current.downloaded);
      if (todo.length === 0) return;
      let done = 0;
      if (mounted.current) setAutoProgress({ done, total: todo.length });
      for (const drawing of todo) {
        try {
          const fresh = await fetchBundle(drawing.drawingId);
          await saveBundle(deps.files, deps.vault, userId, fresh, drawing.drawingId);
          await pruneRemovedDrawings(
            deps.files,
            userId,
            projectId,
            indexRef.current.downloaded,
            fresh,
          );
          if (!mounted.current) return;
          await updateIndex(withDownloadedBundle(indexRef.current, fresh));
          // Its drawing too, so it opens offline with the drawing under the features.
          if (fresh.revision?.drawingId) {
            await keepBackground(fresh.revision.drawingId, fresh.revision.id);
            // ADR-097: and its As-Built state, for the executed part and what is left.
            await fetchState(fresh.revision.drawingId)
              .then((state) => saveState(deps.files, deps.vault, userId, projectId, state))
              .catch(() => undefined);
          }
        } catch {
          return;
        }
        done += 1;
        if (mounted.current) setAutoProgress({ done, total: todo.length });
      }
    } finally {
      autoRunning.current = false;
      if (mounted.current) setAutoProgress(null);
    }
  }, [
    deps.files,
    deps.vault,
    fetchBundle,
    fetchState,
    keepBackground,
    projectId,
    updateIndex,
    userId,
  ]);

  useEffect(() => deps.onOnline(() => setBackgroundRetry((n) => n + 1)), [deps]);

  // The open drawing's background: from the phone, else downloaded (best effort).
  const backgroundDrawing = bundle?.revision?.drawingId ?? null;
  const backgroundRevision = bundle?.revision?.id ?? null;
  useEffect(() => {
    let active = true;
    const held = backgroundRef.current;
    // Already drawn (a retry after the network came back): nothing to do.
    if (held && held.drawingId === backgroundDrawing && held.revisionId === backgroundRevision) {
      return;
    }
    backgroundRef.current = null;
    setBackground(null);
    if (!backgroundDrawing || !backgroundRevision) {
      setBackgroundState('unavailable');
      return;
    }
    setBackgroundState('loading');
    void keepBackground(backgroundDrawing, backgroundRevision).then((result) => {
      if (!active) return;
      backgroundRef.current = result.background;
      setBackground(result.background);
      setBackgroundState(result.state);
    });
    return () => {
      active = false;
    };
  }, [backgroundDrawing, backgroundRevision, backgroundRetry, keepBackground]);

  // The open drawing's As-Built state (ADR-097): from the phone first, then downloaded quietly.
  useEffect(() => {
    let active = true;
    setDrawingState((held) => (held?.drawing.drawingId === backgroundDrawing ? held : null));
    if (!backgroundDrawing) return;
    void (async () => {
      const cached = await loadCachedState(
        deps.files,
        deps.vault,
        userId,
        projectId,
        backgroundDrawing,
      );
      if (active && cached) setDrawingState((held) => newerState(held, cached));
      if (active) await refreshState(backgroundDrawing);
    })();
    return () => {
      active = false;
    };
  }, [
    backgroundDrawing,
    backgroundRevision,
    backgroundRetry,
    deps.files,
    deps.vault,
    projectId,
    refreshState,
    userId,
  ]);

  /** The map is in front and nothing is being edited on it: a fresh bundle may be swapped in. */
  const mayShowFresh = useCallback(() => focusCount.current > 0 && pauseCount.current === 0, []);

  /**
   * Downloads the open drawing again and saves it, like `download` but without any status change:
   * the drawing on screen stays while it loads and on failure. One at a time: a second ask for the
   * same drawing shares the running one; one for another drawing waits for it.
   */
  const runRefresh = useCallback(
    async (always: boolean): Promise<boolean> => {
      const shownKey = () => (bundleRef.current ? refreshKeyOf(bundleRef.current) : null);
      while (inflight.current && inflight.current.key !== shownKey()) {
        await inflight.current.promise;
      }
      const shown = bundleRef.current;
      // Nothing open yet (the download screen), or a download running: nothing to refresh.
      if (!shown || downloading.current) return false;
      const running = inflight.current;
      if (running) {
        running.always ||= always;
        return running.promise;
      }
      const target = shown.revision?.drawingId ?? null;
      const key = refreshKeyOf(shown);
      const startedAt = clock.now();
      throttle.current.mark(key, startedAt);
      const job = { key, always, promise: Promise.resolve(false) };
      job.promise = (async () => {
        try {
          const fresh = await fetchBundle(target);
          await saveBundle(deps.files, deps.vault, userId, fresh, target);
          await pruneRemovedDrawings(
            deps.files,
            userId,
            projectId,
            indexRef.current.downloaded,
            fresh,
          );
          if (!mounted.current) return false;
          // New drawings and revisions in the list; the others download in the background.
          await updateIndex(withDownloadedBundle(indexRef.current, fresh));
          // Shown only if the supervisor did not open another drawing (or download it) meanwhile.
          if (!downloading.current && (bundleRef.current?.revision?.drawingId ?? null) === target) {
            if (job.always || mayShowFresh()) {
              showBundle(withSteadyFeatures(bundleRef.current, fresh));
            } else {
              parked.current = { target, bundle: fresh };
            }
          }
          void autoDownload();
          void refreshState(target);
          return true;
        } catch {
          // Offline, server error, session ended: keep what is shown; the next trigger retries.
          throttle.current.forget(key, startedAt);
          return false;
        } finally {
          if (inflight.current === job) inflight.current = null;
        }
      })();
      inflight.current = job;
      return job.promise;
    },
    [
      autoDownload,
      clock,
      deps.files,
      deps.vault,
      fetchBundle,
      mayShowFresh,
      projectId,
      refreshState,
      showBundle,
      updateIndex,
      userId,
    ],
  );

  /**
   * After a sync round that sent or pulled something, the state follows quickly (at most once per
   * 30 s; an ask held back runs at its end), so the server's own answer replaces the phone's count.
   */
  const autoRefreshState = useCallback(
    (options: { later?: boolean } = {}) => {
      const drawingId = bundleRef.current?.revision?.drawingId ?? null;
      if (!drawingId) return;
      const now = clock.now();
      const wait = stateThrottle.current.waitFor(drawingId, now);
      if (wait === 0) {
        stateThrottle.current.mark(drawingId, now);
        void refreshState(drawingId).then((ok) => {
          if (!ok) stateThrottle.current.forget(drawingId, now);
        });
        return;
      }
      if (options.later && stateTrailing.current === null) {
        stateTrailing.current = clock.setTimer(() => {
          stateTrailing.current = null;
          autoRefreshState();
        }, wait);
      }
    },
    [clock, refreshState],
  );

  const refreshDrawingState = useCallback(
    () => refreshState(bundleRef.current?.revision?.drawingId ?? null),
    [refreshState],
  );

  /** Shows a fresh copy kept while the map was not free, if it is still the open drawing. */
  const showParked = useCallback(() => {
    const kept = parked.current;
    if (!kept || !mayShowFresh()) return;
    parked.current = null;
    if ((bundleRef.current?.revision?.drawingId ?? null) !== kept.target) return;
    showBundle(withSteadyFeatures(bundleRef.current, kept.bundle));
  }, [mayShowFresh, showBundle]);

  /**
   * An automatic refresh: only while the map is free, at most once per drawing every 30 s. With
   * `later`, an ask held back by the 30 s runs at their end (if the map is still free then).
   */
  const autoRefresh = useCallback(
    (options: { later?: boolean } = {}) => {
      if (!mayShowFresh() || !bundleRef.current || downloading.current) return;
      const wait = throttle.current.waitFor(refreshKeyOf(bundleRef.current), clock.now());
      if (wait === 0) {
        void runRefresh(false);
        return;
      }
      if (options.later && trailing.current === null) {
        trailing.current = clock.setTimer(() => {
          trailing.current = null;
          autoRefresh();
        }, wait);
      }
    },
    [clock, mayShowFresh, runRefresh],
  );

  const refreshBundle = useCallback(() => runRefresh(true), [runRefresh]);

  const siteMapFocused = useCallback(() => {
    focusCount.current += 1;
    showParked();
    autoRefresh();
    let left = false;
    return () => {
      if (left) return;
      left = true;
      focusCount.current -= 1;
    };
  }, [autoRefresh, showParked]);

  const pauseBundleRefresh = useCallback(() => {
    pauseCount.current += 1;
    let resumed = false;
    return () => {
      if (resumed) return;
      resumed = true;
      pauseCount.current -= 1;
      showParked();
      autoRefresh();
    };
  }, [autoRefresh, showParked]);

  const refreshLocal = useCallback(async () => {
    setSummary(await store.summary());
    setEntries(await store.entries());
    setAsBuiltEdits(await store.remoteAsBuiltEdits());
    setLastSyncAt(await store.getLastSyncAt());
  }, [store]);

  useEffect(() => {
    let active = true;
    const engineReady = deps.deviceId().then(
      (deviceId) =>
        new SyncEngine({
          store,
          photos: store,
          deviceId,
          transport: createHttpTransport({
            baseUrl: deps.baseUrl,
            projectId,
            getAccessToken: () => deps.accessToken(),
            ...(deps.fetchFn
              ? { fetch: (url, init) => (deps.fetchFn as typeof fetch)(url, init) }
              : {}),
          }),
        }),
    );
    const scheduler = new SyncScheduler({
      run: async () => {
        if (active) setSyncState('syncing');
        return (await engineReady).syncOnce();
      },
      refreshSession: () => deps.refreshSession(),
      onReport: (report) => {
        if (!active) return;
        setSyncState(report.outcome === 'ok' ? 'idle' : report.outcome);
        void (async () => {
          if (report.outcome === 'ok') await store.setLastSyncAt(new Date().toISOString());
          await refreshLocal();
          // The server was reached: what it counts (and registered) may have changed. When this
          // round sent work, a refresh held back by the 30 s limit runs at its end, so the
          // server's numbers replace the phone's own count soon (see `bundleLacks`).
          if (report.outcome === 'ok' && active) {
            autoRefresh({ later: report.applied + report.duplicates > 0 });
            if (report.applied + report.duplicates + report.pulled > 0) {
              autoRefreshState({ later: true });
            }
          }
        })();
      },
      setTimer: (callback, ms) => setTimeout(callback, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    });
    schedulerRef.current = scheduler;

    void (async () => {
      const known = await loadDrawingIndex(deps.files, userId, projectId);
      const choice = pickInitialDrawing(known.drawings, known.last);
      const cached =
        (choice
          ? await loadCachedBundle(deps.files, deps.vault, userId, projectId, choice.drawingId)
          : null) ?? (await loadCachedBundle(deps.files, deps.vault, userId, projectId));
      if (!active) return;
      const seeded: DrawingIndex =
        known.drawings.length === 0 && cached && cached.drawings.length > 0
          ? {
              ...known,
              drawings: cached.drawings,
              downloaded: cached.revision?.drawingId
                ? { ...known.downloaded, [cached.revision.drawingId]: cached.revision.revNo }
                : known.downloaded,
            }
          : known;
      indexRef.current = seeded;
      setIndex(seeded);
      showBundle(cached);
      setBundleStatus(cached ? 'ready' : 'missing');
      // The cached copy is on screen; a fresh one follows quietly when the map is in front.
      if (cached) autoRefresh();
      await refreshLocal();
      scheduler.trigger();
      void autoDownload();
    })();
    const offOnline = deps.onOnline(() => {
      scheduler.trigger();
      void autoDownload();
      autoRefresh();
    });
    const offForeground = deps.onForeground(() => {
      scheduler.trigger();
      autoRefresh();
    });
    return () => {
      active = false;
      scheduler.stop();
      offOnline();
      offForeground();
    };
  }, [
    autoDownload,
    autoRefresh,
    autoRefreshState,
    deps,
    projectId,
    refreshLocal,
    showBundle,
    store,
    userId,
  ]);

  useEffect(
    () => () => {
      if (trailing.current !== null) clock.clearTimer(trailing.current);
      trailing.current = null;
      if (stateTrailing.current !== null) clock.clearTimer(stateTrailing.current);
      stateTrailing.current = null;
    },
    [clock],
  );

  const download = useCallback(
    async (drawingId?: string | null): Promise<boolean> => {
      const target = drawingId ?? bundle?.revision?.drawingId ?? null;
      setBundleStatus('downloading');
      downloading.current = true;
      try {
        const fresh = await fetchBundle(target);
        await saveBundle(deps.files, deps.vault, userId, fresh, target);
        await pruneRemovedDrawings(
          deps.files,
          userId,
          projectId,
          indexRef.current.downloaded,
          fresh,
        );
        const held = fresh.revision?.drawingId ?? null;
        const listed = fresh.drawings.find((d) => d.drawingId === held);
        await updateIndex({
          ...withDownloadedBundle(indexRef.current, fresh),
          last: held ? { siteId: listed?.siteId ?? null, drawingId: held } : indexRef.current.last,
        });
        showBundle(fresh);
        setBundleStatus('ready');
        // Just downloaded: no automatic refresh of it for the next 30 s.
        throttle.current.mark(refreshKeyOf(fresh), clock.now());
        // The list of drawings is fresh now: fetch the others in the background.
        void autoDownload();
        void refreshState(held);
        return true;
      } catch {
        // A failed download keeps the drawing already on the device.
        setBundleStatus(bundle ? 'ready' : 'error');
        return false;
      } finally {
        downloading.current = false;
      }
    },
    [
      autoDownload,
      bundle,
      clock,
      deps.files,
      deps.vault,
      fetchBundle,
      projectId,
      refreshState,
      showBundle,
      updateIndex,
      userId,
    ],
  );

  const selectDrawing = useCallback(
    async (drawing: OfflineDrawing): Promise<boolean> => {
      setDrawingUnavailable(false);
      if (bundle?.revision?.drawingId === drawing.drawingId) return true;
      const cached = indexRef.current.downloaded[drawing.drawingId]
        ? await loadCachedBundle(deps.files, deps.vault, userId, projectId, drawing.drawingId)
        : null;
      if (cached) {
        await updateIndex({
          ...indexRef.current,
          last: { siteId: drawing.siteId, drawingId: drawing.drawingId },
        });
        showBundle(cached);
        setBundleStatus('ready');
        // The phone's copy is on screen at once; a fresh one follows quietly.
        autoRefresh();
        return true;
      }
      // Not on the phone: needs the network; the open drawing stays if it fails.
      if (await download(drawing.drawingId)) return true;
      setDrawingUnavailable(true);
      return false;
    },
    [
      autoRefresh,
      bundle,
      deps.files,
      deps.vault,
      download,
      projectId,
      showBundle,
      updateIndex,
      userId,
    ],
  );

  const clearDrawingUnavailable = useCallback(() => setDrawingUnavailable(false), []);

  const syncNow = useCallback(() => schedulerRef.current?.trigger(), []);

  const record = useCallback(
    async (op: SyncOp, files: readonly LocalPhotoFile[]) => {
      await store.enqueue(op, files);
      await refreshLocal();
      schedulerRef.current?.trigger();
    },
    [refreshLocal, store],
  );

  const recordAsBuilt = useCallback(
    async (ops: readonly RecordAsBuiltEditOp[]) => {
      await store.enqueueAsBuiltEdits(ops);
      await refreshLocal();
      schedulerRef.current?.trigger();
    },
    [refreshLocal, store],
  );

  const value = useMemo(
    () => ({
      projectId,
      bundle,
      bundleStatus,
      syncState,
      summary,
      lastSyncAt,
      entries,
      asBuiltEdits,
      drawingState,
      refreshDrawingState,
      background,
      backgroundState,
      userId,
      store,
      drawings: index.drawings.length > 0 ? index.drawings : (bundle?.drawings ?? []),
      downloadedDrawings: index.downloaded,
      download,
      selectDrawing,
      refreshBundle,
      siteMapFocused,
      pauseBundleRefresh,
      autoProgress,
      drawingUnavailable,
      clearDrawingUnavailable,
      syncNow,
      record,
      recordAsBuilt,
    }),
    [
      asBuiltEdits,
      autoProgress,
      background,
      backgroundState,
      bundle,
      bundleStatus,
      clearDrawingUnavailable,
      download,
      drawingState,
      drawingUnavailable,
      entries,
      index,
      lastSyncAt,
      pauseBundleRefresh,
      projectId,
      record,
      recordAsBuilt,
      refreshBundle,
      refreshDrawingState,
      selectDrawing,
      siteMapFocused,
      store,
      summary,
      syncNow,
      syncState,
      userId,
    ],
  );
  return <FieldContext.Provider value={value}>{children}</FieldContext.Provider>;
}

export function useField(): FieldContextValue {
  const value = useContext(FieldContext);
  if (!value) throw new Error('useField must be used inside FieldProvider');
  return value;
}
