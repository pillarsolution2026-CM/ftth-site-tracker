import type { AuthApi } from '../../auth/api/api-client';
import { createMappingApi } from './mapping-api';
import { F1, P1, R1 } from '../model/drawings-fixtures';

describe('createMappingApi (ADR-074 part 5-C1)', () => {
  it('uses the web routes, methods and bodies', async () => {
    const call = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const api = createMappingApi({ call: call as unknown as AuthApi['call'] });
    const input = {
      rules: [],
      crsEpsg: 32636,
      drawingUnit: 'm' as const,
      version: 2,
      placement: null,
    };
    await api.getMapping(P1, F1);
    await api.saveMapping(P1, F1, input);
    await api.build(P1, F1, 2);
    await api.rebuild(P1, R1, 2);
    expect(call.mock.calls.map((args) => [args[0], args[2]])).toEqual([
      [`/projects/${P1}/cad-files/${F1}/mapping`, undefined],
      [`/projects/${P1}/cad-files/${F1}/mapping`, { method: 'PUT', body: input }],
      [
        `/projects/${P1}/design-revisions`,
        { method: 'POST', body: { cadFileId: F1, mappingVersion: 2 } },
      ],
      [
        `/projects/${P1}/design-revisions/${R1}/rebuild`,
        { method: 'POST', body: { mappingVersion: 2 } },
      ],
    ]);
  });

  it('reads the placement drawing and the General cabinets (5-C2)', async () => {
    const call = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const api = createMappingApi({ call: call as unknown as AuthApi['call'] });
    await api.placementDrawing(P1, F1);
    await api.generalCabinets(P1, F1);
    expect(call.mock.calls.map((args) => args[0])).toEqual([
      `/projects/${P1}/cad-files/${F1}/mapping/placement-drawing`,
      `/projects/${P1}/cad-files/${F1}/placement/general-cabinets`,
    ]);
  });
});
