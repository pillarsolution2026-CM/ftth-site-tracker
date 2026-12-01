import type { PatchCordTotals } from '@ftth/shared';
import type { ExecutionScope } from '../../execution/application/ports.js';

export interface CabinetTotals extends PatchCordTotals {
  siteId: string;
  siteName: string;
  cabinetName: string;
}

export interface CabinetMaterialsQueries {
  /** Every cabinet of the scope's sites with recorded work or materials, by site then cabinet. */
  allCabinetTotals(projectId: string, scope: ExecutionScope): Promise<CabinetTotals[]>;
}
