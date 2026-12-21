import type { OfflineBundle } from '@ftth/shared';

/**
 * The quiet refresh of the open drawing's bundle (owner's iPhone trial, 2026-12-21: contractors
 * registered after the first download never reached the phone). Pure parts, so the rules are
 * tested without screens.
 */

/** At most one automatic refresh per drawing in this time. */
export const AUTO_REFRESH_INTERVAL_MS = 30_000;

/**
 * Remembers when each drawing was last refreshed. A clock set back (a wrong phone clock being
 * fixed) never makes a drawing wait longer than one interval.
 */
export class RefreshThrottle {
  private readonly last = new Map<string, number>();

  constructor(private readonly intervalMs: number = AUTO_REFRESH_INTERVAL_MS) {}

  /** Milliseconds before `key` may refresh again; 0 = now. */
  waitFor(key: string, now: number): number {
    const at = this.last.get(key);
    if (at === undefined) return 0;
    const left = at + this.intervalMs - now;
    return left > 0 ? Math.min(left, this.intervalMs) : 0;
  }

  mark(key: string, now: number): void {
    this.last.set(key, now);
  }

  /** A refresh that failed does not count: the next trigger (network back, say) tries again. */
  forget(key: string, at: number): void {
    if (this.last.get(key) === at) this.last.delete(key);
  }
}

/** Throttle key of a bundle: its drawing ('' for a bundle from before drawings existed). */
export function refreshKeyOf(bundle: Pick<OfflineBundle, 'revision'>): string {
  return bundle.revision?.drawingId ?? '';
}

/**
 * The fresh bundle, keeping the very same `features` array as the one on screen when it is the
 * same published revision with the same elements: a revision never changes, and the site map
 * re-fits the view when the array changes, which would throw the supervisor's pan and zoom away.
 * A newly published revision brings its own features (and may re-fit).
 */
export function withSteadyFeatures(
  shown: OfflineBundle | null,
  fresh: OfflineBundle,
): OfflineBundle {
  if (!shown?.revision || !fresh.revision || shown.revision.id !== fresh.revision.id) return fresh;
  const before = shown.features;
  const after = fresh.features;
  // Same revision, so the same elements; checked anyway (cheap) in case the scope changed.
  const same =
    before.length === after.length && before.every((feature, i) => feature.id === after[i]?.id);
  return same ? { ...fresh, features: before } : fresh;
}
