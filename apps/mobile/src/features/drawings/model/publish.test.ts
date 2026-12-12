import { ApiError } from '../../auth/api/api-client';
import {
  checklistSummary,
  isBuilding,
  mayDiscard,
  mayPublish,
  publishTarget,
  revisionErrorMessage,
  visibleChecks,
} from './publish';
import { D1, R1, readiness } from './drawings-fixtures';

const t = (key: string, params?: Record<string, string | number>) =>
  params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key;

describe('publish model (ADR-074 part 5-B)', () => {
  it('needs every blocking check, a draft, and the acknowledgement when asked', () => {
    expect(mayPublish(readiness(), false)).toBe(true);
    expect(mayPublish(readiness({ canPublish: false }), true)).toBe(false);
    expect(mayPublish(readiness({ siteRevisionIds: [] }), true)).toBe(false);
    expect(mayPublish(readiness({ needsAcknowledgement: true }), false)).toBe(false);
    expect(mayPublish(readiness({ needsAcknowledgement: true }), true)).toBe(true);
    expect(publishTarget(readiness())).toBe(R1);
  });

  it('hides a switched-off step while it is ok', () => {
    const r = readiness({ switchedOff: ['installation'] });
    expect(visibleChecks(r).some((check) => check.key === 'installation')).toBe(false);
    const failing = readiness({
      switchedOff: ['box_types'],
      checks: readiness().checks.map((c) => (c.key === 'box_types' ? { ...c, ok: false } : c)),
    });
    expect(visibleChecks(failing).some((check) => check.key === 'box_types')).toBe(true);
  });

  it('building and discardable states', () => {
    expect(isBuilding('queued')).toBe(true);
    expect(isBuilding(undefined)).toBe(false);
    expect(mayDiscard('draft')).toBe(true);
    expect(mayDiscard('published')).toBe(false);
  });

  it('words a refused publish and other errors', () => {
    const conflict = (details: unknown) => new ApiError('CONFLICT', 409, 'x', details);
    expect(
      revisionErrorMessage(
        conflict({ reason: 'SITE_INCOMPLETE', siteId: R1, missingKinds: ['secondary'] }),
        t as never,
      ),
    ).toEqual({
      key: 'siteDrawings.blocked.SITE_INCOMPLETE',
      params: { kinds: 'drawingKind.secondary' },
    });
    expect(
      revisionErrorMessage(
        conflict({
          reason: 'DRAWING_NOT_READY',
          drawingKind: 'secondary',
          drawingId: D1,
          ordinal: 2,
          state: 'building',
        }),
        t as never,
      ).key,
    ).toBe('siteDrawings.blocked.DRAWING_NOT_READY');
    expect(revisionErrorMessage(conflict({ reason: 'NOT_DISCARDABLE' }), t as never).key).toBe(
      'design.error.NOT_DISCARDABLE',
    );
    expect(revisionErrorMessage(new ApiError('FORBIDDEN', 403), t as never).key).toBe(
      'errors.FORBIDDEN',
    );
    expect(revisionErrorMessage(new Error('x'), t as never).key).toBe('errors.INTERNAL');
  });
});

describe('checklistSummary', () => {
  it('judges nothing before a drawing of the site is built (no empty counts, no false ✓)', () => {
    const summary = checklistSummary(readiness({ siteRevisionIds: [], canPublish: false }));
    expect(summary).toMatchObject({ built: false, missing: [], done: [], missingCount: 0 });
  });

  it('lists only what is missing, with the done checks apart', () => {
    const r = readiness({
      canPublish: false,
      checks: readiness().checks.map((c) =>
        c.key === 'no_problems' ? { ...c, ok: false, count: 3 } : c,
      ),
      drawings: readiness().drawings.map((d) => ({ ...d, state: 'not_ready' as const })),
    });
    const summary = checklistSummary(r);
    expect(summary.missing.map((c) => c.key)).toEqual(['no_problems']);
    expect(summary.missing[0]?.count).toBe(3);
    expect(summary.notReadyDrawings).toHaveLength(1);
    expect(summary.missingCount).toBe(2);
    expect(summary.done.length).toBe(r.checks.length - 1);
  });
});
