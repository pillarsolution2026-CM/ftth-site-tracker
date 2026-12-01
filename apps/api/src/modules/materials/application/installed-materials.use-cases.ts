import {
  missingPatchCords,
  sameQuantity,
  type CabinetMaterialWarningsResponse,
} from '@ftth/shared';
import type { ExecutionScope } from '../../execution/application/ports.js';
import type { CabinetMaterialsQueries } from './installed-materials.ports.js';

/** The cabinets of the caller's sites that are short of patch cords. */
export class ListCabinetMaterialWarningsUseCase {
  constructor(private readonly queries: CabinetMaterialsQueries) {}

  async execute(input: {
    projectId: string;
    scope: ExecutionScope;
  }): Promise<CabinetMaterialWarningsResponse> {
    const all = await this.queries.allCabinetTotals(input.projectId, input.scope);
    return {
      cabinets: all.flatMap(({ siteId, siteName, cabinetName, ...totals }) => {
        const { minimum, missing } = missingPatchCords(totals);
        if (sameQuantity(missing, '0')) return [];
        return [{ siteId, siteName, cabinetName, minimum, recorded: totals.recorded, missing }];
      }),
    };
  }
}
