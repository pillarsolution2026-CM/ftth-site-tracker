import type {
  AsBuiltExport,
  CertificateDrawingConflictReason,
  CertificateDrawingListResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { DownloadedExport } from '../../asbuilt/application/ports.js';
import type {
  CertificateDrawings,
  CertificateRecord,
  CertificateUnitOfWork,
} from './certificate.ports.js';

const conflict = (
  reason: CertificateDrawingConflictReason,
  details: Record<string, unknown> = {},
) => new AppError('CONFLICT', `Certificate drawing: ${reason}`, { reason, ...details });

/** ADR-097: the DXF files of the drawings an issued version froze. */
export class CertificateDrawingUseCases {
  constructor(
    private readonly certificates: CertificateUnitOfWork,
    private readonly drawings: CertificateDrawings,
  ) {}

  async list(
    projectId: string,
    certificateId: string,
    version: number | undefined,
  ): Promise<CertificateDrawingListResponse> {
    const record = await this.find(projectId, certificateId);
    // A draft freezes nothing yet.
    if (record.status === 'draft') return { version: record.version, items: [] };
    const asked = version ?? record.version;
    if (asked > record.version) throw conflict('VERSION_NOT_FOUND', { version: asked });
    return {
      version: asked,
      items: await this.drawings.list(projectId, record.id, asked),
    };
  }

  async retry(input: {
    projectId: string;
    certificateId: string;
    exportId: string;
    actorId: string;
  }): Promise<AsBuiltExport> {
    await this.find(input.projectId, input.certificateId);
    return this.drawings.retry(input);
  }

  async file(
    projectId: string,
    certificateId: string,
    exportId: string,
  ): Promise<DownloadedExport> {
    const record = await this.find(projectId, certificateId);
    return this.drawings.file(projectId, record.id, exportId, record.number ?? 0);
  }

  private find(projectId: string, certificateId: string): Promise<CertificateRecord> {
    return this.certificates.run(async (tx) => {
      const record = await tx.find(projectId, certificateId, false);
      if (!record) throw new AppError('NOT_FOUND', 'Certificate not found');
      return record;
    });
  }
}
