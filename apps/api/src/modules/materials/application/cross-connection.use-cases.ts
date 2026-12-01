import {
  cabinetNameKey,
  crossConnectionFileName,
  type CrossConnectionListResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { ExecutionScope } from '../../execution/application/ports.js';
import { buildCrossConnection } from '../domain/cross-connection.js';
import type { CrossConnectionQueries, CrossConnectionWorkbook } from './cross-connection.ports.js';

/** Every cabinet of the caller's sites with what its cross-connection sheet is missing. */
export class ListCrossConnectionUseCase {
  constructor(private readonly queries: CrossConnectionQueries) {}

  async execute(input: {
    projectId: string;
    scope: ExecutionScope;
  }): Promise<CrossConnectionListResponse> {
    const all = await this.queries.cabinetFacts(input.projectId, input.scope);
    return {
      cabinets: all.map((facts) => {
        const sheet = buildCrossConnection(facts);
        return {
          siteId: facts.siteId,
          siteName: facts.siteName,
          cabinetKey: facts.cabinetKey,
          cabinetName: facts.cabinetName,
          boxCount: sheet.boxes.length,
          missing: sheet.missing,
        };
      }),
    };
  }
}

/** The sheet of one cabinet as an Excel file; a cabinet out of the caller's reach is not found. */
export class GetCrossConnectionFileUseCase {
  constructor(
    private readonly queries: CrossConnectionQueries,
    private readonly workbook: CrossConnectionWorkbook,
  ) {}

  async execute(input: {
    projectId: string;
    scope: ExecutionScope;
    siteId: string;
    cabinetKey: string;
  }): Promise<{ file: Buffer; fileName: string }> {
    const cabinetKey = cabinetNameKey(input.cabinetKey);
    const [facts] = await this.queries.cabinetFacts(input.projectId, input.scope, {
      siteId: input.siteId,
      cabinetKey,
    });
    if (facts === undefined) throw new AppError('NOT_FOUND', 'Cabinet not found');
    const sheet = buildCrossConnection(facts);
    const workOrderNumber = await this.queries.workOrderNumber(input.projectId);
    return {
      file: await this.workbook.write(sheet, { workOrderNumber }),
      fileName: crossConnectionFileName(facts.cabinetKey),
    };
  }
}
