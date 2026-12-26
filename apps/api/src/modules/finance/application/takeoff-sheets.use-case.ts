import {
  takeoffSheetsFileName,
  type TakeoffSheetKind,
  type TakeoffSheetsConflictReason,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import { buildTakeoffSheets, numberedNetworks } from '../domain/takeoff-sheets.js';
import type { CertificateUnitOfWork } from './certificate.ports.js';
import type { TakeoffSheetQueries, TakeoffSheetWorkbook } from './takeoff-sheets.ports.js';

const conflict = (reason: TakeoffSheetsConflictReason, details: Record<string, unknown> = {}) =>
  new AppError('CONFLICT', `Takeoff sheets: ${reason}`, { reason, ...details });

/**
 * The civil / installations takeoff sheets of an issued certificate version (ADR-063 part 5-B),
 * from the version's frozen sources; the sheets add up to the version's lines of that kind.
 */
export class GetTakeoffSheetsUseCase {
  constructor(
    private readonly certificates: CertificateUnitOfWork,
    private readonly queries: TakeoffSheetQueries,
    private readonly workbook: TakeoffSheetWorkbook,
    private readonly rowsPerPage: (columnCount: number) => number,
  ) {}

  async execute(input: {
    projectId: string;
    certificateId: string;
    kind: TakeoffSheetKind;
    version: number | undefined;
  }): Promise<{ file: Buffer; fileName: string }> {
    const { frozen, numbers } = await this.certificates.run(async (tx) => {
      const found = await tx.find(input.projectId, input.certificateId, false);
      if (!found) throw new AppError('NOT_FOUND', 'Certificate not found');
      if (found.status === 'draft') throw conflict('NOT_ISSUED');
      const version = input.version ?? found.version;
      if (version > found.version) throw conflict('VERSION_NOT_FOUND', { version });
      return {
        frozen: await tx.latestVersion(found.id, version),
        numbers: await tx.frozenNumbers(found.id, version),
      };
    });
    const lines = frozen.lines.filter((line) => line.workType === input.kind);
    if (lines.length === 0) throw conflict('NOTHING_OF_KIND', { kind: input.kind });

    const sources = await this.queries.sources(
      input.projectId,
      input.certificateId,
      frozen.version,
    );
    // Each drawing walks on its newest revision the version's work was recorded on.
    const newest = new Map<string, { revisionId: string; revNo: number }>();
    for (const s of sources) {
      const seen = newest.get(s.drawingId);
      if (!seen || s.revNo > seen.revNo)
        newest.set(s.drawingId, { revisionId: s.revisionId, revNo: s.revNo });
    }
    const networks = await this.queries.networks(
      input.projectId,
      [...newest].map(([drawingId, r]) => ({ drawingId, revisionId: r.revisionId })),
    );

    const positions = new Map(frozen.lines.map((line, i) => [line.workOrderItemId, i + 1]));
    const book = buildTakeoffSheets({
      kind: input.kind,
      items: lines.map((line) => ({
        workOrderItemId: line.workOrderItemId,
        position: positions.get(line.workOrderItemId) ?? 0,
        code: line.code,
        description: line.description,
        unit: line.unit,
        quantity: line.quantity,
        addedBackCut: line.addedBackCut,
      })),
      sources,
      networks: numberedNetworks(networks, numbers),
      cabinets: frozen.scope.cabinets.map((c) => ({
        siteId: c.siteId,
        cabinetName: c.cabinetName,
      })),
      rowsPerPage: this.rowsPerPage,
    });
    const { header } = frozen;
    const siteNames = new Map(header.sites.map((s) => [s.id, s.name]));
    const file = await this.workbook.write(book, {
      certificateNumber: frozen.number,
      version: frozen.version,
      workOrderNumber: header.workOrderNumber,
      central: header.central ?? '—',
      governorate: header.governorate ?? '—',
      siteName: (id) => siteNames.get(id) ?? '—',
    });
    return { file, fileName: takeoffSheetsFileName(input.kind, frozen.number, frozen.version) };
  }
}
