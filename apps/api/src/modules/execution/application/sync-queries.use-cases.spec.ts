import { describe, expect, it } from 'vitest';
import { GetOfflineBundleUseCase } from './sync-queries.use-cases.js';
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
