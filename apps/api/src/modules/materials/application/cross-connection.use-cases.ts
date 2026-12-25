import {
  cabinetNameKey,
  crossConnectionFileName,
  type CrossConnectionListResponse,
  type CrossConnectionSheetResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { ExecutionScope } from '../../execution/application/ports.js';
import { buildCrossConnection, sheetValues } from '../domain/cross-connection.js';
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

/**
 * ADR-089: the values of one cabinet's sheet for the web page; a cabinet out of the caller's reach
 * is not found (as the file).
 */
export class GetCrossConnectionSheetUseCase {
  constructor(private readonly queries: CrossConnectionQueries) {}

  async execute(input: {
    projectId: string;
    scope: ExecutionScope;
    siteId: string;
    cabinetKey: string;
  }): Promise<CrossConnectionSheetResponse> {
    const [facts] = await this.queries.cabinetFacts(input.projectId, input.scope, {
      siteId: input.siteId,
      cabinetKey: cabinetNameKey(input.cabinetKey),
    });
    if (facts === undefined) throw new AppError('NOT_FOUND', 'Cabinet not found');
    return sheetValues(buildCrossConnection(facts));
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
