import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { GetOfflineBundleUseCase, GetRevisionViewUseCase } from './sync-queries.use-cases.js';
import type { ExecutionCapabilities, ExecutionReadQueries, ExecutionScope } from './ports.js';

const MATERIAL = { name: 'ABF', unit: 'm', state: { kind: 'free' } };

function useCase() {
  const queries = {
    projectInfo: async () => ({ id: 'p', name: 'P', crs: 'EPSG:32636' }),
    publishedDrawings: async () => [],
    latestPublishedRevision: async () => null,
    featuresInScope: async () => [],
    catalog: async () => [],
    elementGroups: async () => [],
    materials: async () => [MATERIAL],
  } as unknown as ExecutionReadQueries;
  const capabilities = {
    gpsWarningDistanceM: () => 50,
    suggestedQuantity: () => false,
    photoRequirements: () => [],
  } as unknown as ExecutionCapabilities;
  const asBuilt = { stateInScope: async () => [] };
  return new GetOfflineBundleUseCase(
    queries,
    capabilities,
    { now: () => new Date('2026-01-01T00:00:00Z') },
    asBuilt as never,
  );
}
const run = (scope: ExecutionScope) =>
  useCase().execute({ projectId: 'p', scope, asBuiltScope: null });

describe('GetOfflineBundleUseCase materials (ADR-069)', () => {
  it('gives a supervisor without sites no materials', async () => {
    expect((await run({ kind: 'sites', siteIds: [] })).materials).toEqual([]);
  });

  it('gives a supervisor with sites and the project-wide roles the list', async () => {
    expect((await run({ kind: 'sites', siteIds: ['s'] })).materials).toHaveLength(1);
    expect((await run({ kind: 'project' })).materials).toHaveLength(1);
  });
});

describe('GetRevisionViewUseCase (owner 2026-12-20: field viewers draw the drawing)', () => {
  const drawing = (revisionId: string) => ({
    drawingId: 'd',
    siteId: 's',
    siteName: 'S',
    kind: 'secondary',
    ordinal: 1,
    revision: {
      id: revisionId,
      drawingId: 'd',
      revNo: 1,
      publishedAt: new Date(),
      hasTiles: false,
    },
  });
  function viewCase(view: { storageKey: string; sizeBytes: number } | null) {
    const asked: string[] = [];
    const queries = {
      publishedDrawings: async (_p: string, scope: ExecutionScope) =>
        scope.kind === 'project' || scope.siteIds.includes('s') ? [drawing('r1')] : [],
      revisionView: async () => view,
    } as unknown as ExecutionReadQueries;
    const storage = {
      get: async (key: string) => {
        asked.push(key);
        return Readable.from(['x']);
      },
    };
    return { asked, useCase: new GetRevisionViewUseCase(queries, storage as never) };
  }

  it('streams the view of a revision in the caller scope', async () => {
    const { asked, useCase } = viewCase({ storageKey: 'views/f.json.gz', sizeBytes: 12 });
    const out = await useCase.execute({
      projectId: 'p',
      revisionId: 'r1',
      scope: { kind: 'sites', siteIds: ['s'] },
    });
    expect(out.sizeBytes).toBe(12);
    expect(asked).toEqual(['views/f.json.gz']);
  });

  it('answers 404 for a revision of another site, never reading storage', async () => {
    const { asked, useCase } = viewCase({ storageKey: 'k', sizeBytes: 1 });
    await expect(
      useCase.execute({
        projectId: 'p',
        revisionId: 'r1',
        scope: { kind: 'sites', siteIds: ['x'] },
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      useCase.execute({ projectId: 'p', revisionId: 'r9', scope: { kind: 'project' } }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(asked).toEqual([]);
  });

  it('answers 404 while the view is not rendered', async () => {
    const { useCase } = viewCase(null);
    await expect(
      useCase.execute({ projectId: 'p', revisionId: 'r1', scope: { kind: 'project' } }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
