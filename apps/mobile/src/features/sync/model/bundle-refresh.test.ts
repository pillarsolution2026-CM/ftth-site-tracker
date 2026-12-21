import type { OfflineBundle } from '@ftth/shared';
import {
  AUTO_REFRESH_INTERVAL_MS,
  RefreshThrottle,
  refreshKeyOf,
  withSteadyFeatures,
} from './bundle-refresh';

const DRAWING = '00000000-0000-4000-8000-0000000000b1';
const REVISION = '00000000-0000-4000-8000-0000000000c1';
const BOX = '00000000-0000-4000-8000-0000000000f1';
const BOX_2 = '00000000-0000-4000-8000-0000000000f2';

const feature = (id: string): OfflineBundle['features'][number] => ({
  id,
  type: 'box',
  code: '1-1',
  layer: 'sub',
  geometry: { type: 'Point', coordinates: [330_000, 3_340_000] },
  lengthM: null,
});

function bundle(revisionId: string | null, ids: string[], serverTime: string): OfflineBundle {
  return {
    serverTime,
    project: { id: '00000000-0000-4000-8000-0000000000a1', name: 'P', crsEpsg: 32636 },
    scope: { kind: 'project' },
    drawings: [],
    revision: revisionId
      ? {
          id: revisionId,
          drawingId: DRAWING,
          revNo: 1,
          publishedAt: '2026-12-01T08:00:00.000Z',
          tilesAvailable: false,
        }
      : null,
    features: ids.map(feature),
    asBuilt: [],
    elementGroups: [],
    catalog: [],
    settings: {
      gpsWarningDistanceM: 50,
      suggestedQuantity: 'unavailable',
      photoRequirements: { status: 'unavailable', byWorkType: {}, fallback: [] },
    },
  };
}

describe('RefreshThrottle', () => {
  it('lets a drawing refresh once per 30 seconds, each drawing on its own', () => {
    const throttle = new RefreshThrottle();
    expect(AUTO_REFRESH_INTERVAL_MS).toBe(30_000);
    expect(throttle.waitFor('a', 1_000)).toBe(0);
    throttle.mark('a', 1_000);
    expect(throttle.waitFor('a', 11_000)).toBe(20_000);
    expect(throttle.waitFor('b', 11_000)).toBe(0);
    expect(throttle.waitFor('a', 31_000)).toBe(0);
  });

  it('never waits more than one interval when the phone clock is set back', () => {
    const throttle = new RefreshThrottle();
    throttle.mark('a', 10_000_000);
    expect(throttle.waitFor('a', 1_000)).toBe(30_000);
  });

  it('forgets a failed refresh so the next trigger tries again', () => {
    const throttle = new RefreshThrottle();
    throttle.mark('a', 1_000);
    throttle.forget('a', 1_000);
    expect(throttle.waitFor('a', 2_000)).toBe(0);
    // A newer refresh is kept when an older one fails late.
    throttle.mark('a', 5_000);
    throttle.forget('a', 1_000);
    expect(throttle.waitFor('a', 6_000)).toBe(29_000);
  });

  it('keys a bundle by its drawing', () => {
    expect(refreshKeyOf(bundle(REVISION, [], 'x'))).toBe(DRAWING);
    expect(refreshKeyOf(bundle(null, [], 'x'))).toBe('');
  });
});

describe('withSteadyFeatures', () => {
  const shown = bundle(REVISION, [BOX, BOX_2], '2026-12-21T07:00:00.000Z');

  it('keeps the features array on screen for the same revision, with the fresh rest', () => {
    const fresh = bundle(REVISION, [BOX, BOX_2], '2026-12-21T10:00:00.000Z');
    const kept = withSteadyFeatures(shown, fresh);
    expect(kept.features).toBe(shown.features);
    expect(kept.serverTime).toBe('2026-12-21T10:00:00.000Z');
    expect(kept.catalog).toBe(fresh.catalog);
  });

  it('takes the new features of a newly published revision', () => {
    const fresh = bundle('00000000-0000-4000-8000-0000000000c2', [BOX], 'z');
    expect(withSteadyFeatures(shown, fresh)).toBe(fresh);
  });

  it('takes the fresh features when the elements differ, and when nothing was shown', () => {
    const fresh = bundle(REVISION, [BOX], 'z');
    expect(withSteadyFeatures(shown, fresh).features).toBe(fresh.features);
    expect(withSteadyFeatures(null, fresh)).toBe(fresh);
    expect(withSteadyFeatures(bundle(null, [], 'y'), fresh)).toBe(fresh);
  });
});
