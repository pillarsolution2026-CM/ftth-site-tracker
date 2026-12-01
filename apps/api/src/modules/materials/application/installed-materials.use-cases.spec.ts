import { describe, expect, it } from 'vitest';
import type { ExecutionScope } from '../../execution/application/ports.js';
import type { CabinetTotals } from './installed-materials.ports.js';
import { ListCabinetMaterialWarningsUseCase } from './installed-materials.use-cases.js';

const scope: ExecutionScope = { kind: 'sites', siteIds: ['site'] };

describe('ListCabinetMaterialWarningsUseCase', () => {
  it('lists only the cabinets that are short, in the caller’s sites', async () => {
    const totals = (over: Partial<CabinetTotals>): CabinetTotals => ({
      siteId: 'site',
      siteName: 'S',
      cabinetName: 'K1',
      splitters: '1',
      boxes: 1,
      recorded: '2',
      ...over,
    });
    const asked: unknown[] = [];
    const result = await new ListCabinetMaterialWarningsUseCase({
      allCabinetTotals: async (...args) => {
        asked.push(args);
        return [
          totals({}),
          totals({ cabinetName: 'K2', recorded: '0', boxes: 4, splitters: '0' }),
          totals({ cabinetName: 'K3', recorded: '9' }),
        ];
      },
    }).execute({ projectId: 'p', scope });
    expect(asked).toEqual([['p', scope]]);
    expect(result.cabinets).toEqual([
      {
        siteId: 'site',
        siteName: 'S',
        cabinetName: 'K2',
        minimum: '4',
        recorded: '0',
        missing: '4',
      },
    ]);
  });
});
