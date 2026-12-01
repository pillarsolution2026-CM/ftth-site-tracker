import type { ExecutionScope } from '../../execution/application/ports.js';
import type { CabinetFacts, CrossConnectionSheet } from '../domain/cross-connection.js';

export interface CrossConnectionQueries {
  /**
   * The facts of the cabinets of the scope's sites (latest published Secondary of each site
   * drawing), in site then cabinet order. `only` narrows the read to one cabinet.
   */
  cabinetFacts(
    projectId: string,
    scope: ExecutionScope,
    only?: { siteId: string; cabinetKey: string },
  ): Promise<CabinetFacts[]>;
  /** The number of the project's work order, null when there is none. */
  workOrderNumber(projectId: string): Promise<string | null>;
}

export interface CrossConnectionWorkbook {
  write(sheet: CrossConnectionSheet, header: { workOrderNumber: string | null }): Promise<Buffer>;
}
