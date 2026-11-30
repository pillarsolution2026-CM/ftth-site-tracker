import {
  certificateMaterialRows,
  certificateMaterialsFileName,
  type CertificateMaterialsConflictReason,
  type CertificateMaterialsResponse,
  type CertificateScope,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import { pickMaterials, scopeText } from '../domain/certificate-materials.js';
import type {
  CertificateRecord,
  CertificateTx,
  CertificateUnitOfWork,
} from './certificate.ports.js';
import type { MaterialsSheetWorkbook } from './certificate-materials.ports.js';
import type { TakeoffSheetQueries } from './takeoff-sheets.ports.js';

const conflict = (
  reason: CertificateMaterialsConflictReason,
  details: Record<string, unknown> = {},
) => new AppError('CONFLICT', `Certificate materials: ${reason}`, { reason, ...details });

interface Input {
  projectId: string;
  certificateId: string;
  version: number | undefined;
}

async function findCertificate(tx: CertificateTx, input: Input): Promise<CertificateRecord> {
  const found = await tx.find(input.projectId, input.certificateId, false);
  if (!found) throw new AppError('NOT_FOUND', 'Certificate not found');
  return found;
}

function versionOf(record: CertificateRecord, asked: number | undefined): number {
  const version = asked ?? record.version;
  if (version > record.version) throw conflict('VERSION_NOT_FOUND', { version });
  return version;
}

/** The materials of a certificate: live on a draft, frozen on an issued version. */
export class GetCertificateMaterialsUseCase {
  constructor(private readonly certificates: CertificateUnitOfWork) {}

  execute(input: Input): Promise<CertificateMaterialsResponse> {
    return this.certificates.run(async (tx) => {
      const record = await findCertificate(tx, input);
      const live = async (scope: CertificateScope) =>
        pickMaterials(scope, await tx.candidateMaterials(record.projectId, scope.siteIds, null));
      if (record.status === 'draft') {
        // A draft has no frozen version: its own counter only counts edits.
        if (input.version !== undefined) {
          throw conflict('VERSION_NOT_FOUND', { version: input.version });
        }
        const { taken, notAccepted } = await live(record.scope);
        return { version: null, rows: certificateMaterialRows(taken), notAccepted };
      }
      const version = versionOf(record, input.version);
      const { scope } = await tx.latestVersion(record.id, version);
      return {
        version,
        rows: certificateMaterialRows(await tx.frozenMaterials(record.id, version)),
        notAccepted: (await live(scope)).notAccepted,
      };
    });
  }
}

/** «كشف المهمات المستخدمة بالمستخلص» of an issued version, from its frozen material lines. */
export class GetCertificateMaterialsFileUseCase {
  constructor(
    private readonly certificates: CertificateUnitOfWork,
    private readonly queries: Pick<TakeoffSheetQueries, 'header'>,
    private readonly workbook: MaterialsSheetWorkbook,
  ) {}

  async execute(input: Input): Promise<{ file: Buffer; fileName: string }> {
    const { frozen, materials } = await this.certificates.run(async (tx) => {
      const record = await findCertificate(tx, input);
      if (record.status === 'draft') throw conflict('NOT_ISSUED');
      const version = versionOf(record, input.version);
      return {
        frozen: await tx.latestVersion(record.id, version),
        materials: await tx.frozenMaterials(record.id, version),
      };
    });
    if (materials.length === 0) throw conflict('NOTHING_OF_KIND');
    const header = await this.queries.header(input.projectId);
    if (!header) throw new AppError('NOT_FOUND', 'The project has no work order');
    const file = await this.workbook.write(certificateMaterialRows(materials), {
      contractNumber: header.contractNumber,
      contractTitle: header.contractTitle,
      workOrderNumber: header.workOrderNumber,
      certificateNumber: frozen.number,
      version: frozen.version,
      central: header.central ?? '—',
      cabinets: scopeText(frozen.scope),
      sites: header.sites
        .filter((site) => frozen.scope.siteIds.includes(site.id))
        .map((site) => site.name)
        .join('، '),
      issueDate: frozen.issueDate,
    });
    return { file, fileName: certificateMaterialsFileName(frozen.number, frozen.version) };
  }
}
