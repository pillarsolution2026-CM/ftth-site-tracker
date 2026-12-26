import { Logger } from '@nestjs/common';
import {
  buildAsBuiltExport,
  canRetryDrawing,
  certificateDrawingFileName,
  EVENT_ENTITIES,
  EVENT_TYPES,
  type AsBuiltExport,
  type CertificateDrawingConflictReason,
  type DrawingKind,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { ObjectStorage } from '../../../common/object-storage.port.js';
import { uniqueViolation } from '../../../db/pg-errors.js';
import type {
  AsBuiltExportQueries,
  AsBuiltExportTx,
  AsBuiltExportUnitOfWork,
  AsBuiltJobQueue,
  DownloadedExport,
  ExportCopy,
  ExportRecord,
  ExportTarget,
  NewExport,
} from './ports.js';

const logger = new Logger('AsBuiltExport');

/** Contract list size ("newest first, at most 50"). */
export const EXPORT_LIST_LIMIT = 50;

export function toExport(record: ExportRecord): AsBuiltExport {
  // storageKey is internal.
  return {
    id: record.id,
    revisionId: record.revisionId,
    drawing: record.drawing,
    status: record.status,
    requestedBy: record.requestedBy,
    requestedAt: record.requestedAt,
    finishedAt: record.finishedAt,
    stats: record.stats,
    sizeBytes: record.sizeBytes,
    error: record.error,
  };
}

/** ASCII-only download name: `asbuilt-<kind>-r<revNo>-<first 8 of the export id>.dxf`. */
export function exportFileName(kind: DrawingKind, revNo: number, exportId: string): string {
  return `asbuilt-${kind}-r${revNo}-${exportId
    .replace(/[^0-9a-f]/gi, '')
    .slice(0, 8)
    .toLowerCase()}.dxf`;
}

/** The event of a file asked for, whoever asks (the As-Built page or a certificate). */
export const exportRequested = (row: Omit<NewExport, 'model'>): DomainEventInput => ({
  projectId: row.projectId,
  entity: EVENT_ENTITIES.asBuiltExport,
  entityId: row.id,
  type: EVENT_TYPES.asBuiltExportRequested,
  actorId: row.requestedBy,
  payload: {
    revisionId: row.revisionId,
    jobId: row.jobId,
    certificateId: row.certificate?.id ?? null,
    certificateVersion: row.certificate?.version ?? null,
  },
});

export type ExportJob = Pick<NewExport, 'id' | 'projectId' | 'jobId' | 'requestedBy'>;

/**
 * Hands committed rows to the worker (ADR-013). Always after the commit, like the CAD import: if
 * the queue is down the file is marked failed, so it can be asked for again instead of waiting for
 * a job that never runs.
 */
export class ExportDispatcher {
  constructor(
    private readonly uow: AsBuiltExportUnitOfWork,
    private readonly queue: AsBuiltJobQueue,
    private readonly clock: Clock,
  ) {}

  async dispatch(job: ExportJob): Promise<void> {
    try {
      await this.queue.enqueueExport({
        id: job.jobId,
        exportId: job.id,
        projectId: job.projectId,
        attempt: 1,
        enqueuedAt: this.clock.now().toISOString(),
      });
    } catch (error) {
      logger.error(`Could not enqueue As-Built export job ${job.jobId}: ${String(error)}`);
      await this.markFailed(job);
    }
  }

  private markFailed(job: ExportJob): Promise<void> {
    return this.uow.run((tx) => markNotHandedOver(tx, job, this.clock.now()));
  }
}

async function markNotHandedOver(tx: AsBuiltExportTx, job: ExportJob, at: Date): Promise<void> {
  if (!(await tx.markEnqueueFailed(job.projectId, job.id, job.jobId, at))) return;
  await tx.appendEvent({
    projectId: job.projectId,
    entity: EVENT_ENTITIES.asBuiltExport,
    entityId: job.id,
    type: EVENT_TYPES.asBuiltExportFailed,
    actorId: job.requestedBy,
    payload: { jobId: job.jobId, errorCode: 'ENQUEUE_FAILED' },
  });
}

const readExport = (
  uow: AsBuiltExportUnitOfWork,
  projectId: string,
  exportId: string,
): Promise<AsBuiltExport> =>
  uow.run(async (tx) => {
    const record = await tx.find(projectId, exportId);
    if (!record) throw new Error('export disappeared');
    return toExport(record);
  });

/**
 * Queues the As-Built DXF of a published drawing (ADR-030, ADR-097): what it shows is built and
 * kept now, from the approved changes and the accepted work.
 */
export class RequestAsBuiltExportUseCase {
  constructor(
    private readonly uow: AsBuiltExportUnitOfWork,
    private readonly dispatcher: ExportDispatcher,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(
    input: { projectId: string; actorId: string } & ExportTarget,
  ): Promise<AsBuiltExport> {
    try {
      const row = await this.queueRow(input);
      await this.dispatcher.dispatch(row);
      return await readExport(this.uow, input.projectId, row.id);
    } catch (error) {
      if (uniqueViolation(error) === 'asbuilt_exports_one_open_idx') {
        throw new AppError('CONFLICT', 'An export of this project is already running', {
          reason: 'EXPORT_IN_PROGRESS',
        });
      }
      throw error;
    }
  }

  private queueRow(
    input: { projectId: string; actorId: string } & ExportTarget,
  ): Promise<NewExport> {
    return this.uow.run(async (tx) => {
      const at = this.clock.now();
      const found = await tx.drawingToWrite(input.projectId, input, at);
      if (!found) {
        throw new AppError('CONFLICT', 'No design revision is published', {
          reason: 'NO_PUBLISHED_REVISION',
        });
      }
      const row: NewExport = {
        id: this.ids.next(),
        projectId: input.projectId,
        revisionId: found.source.revision.id,
        jobId: this.ids.next(),
        requestedBy: input.actorId,
        at,
        model: buildAsBuiltExport(found.source, found.mapping),
        certificate: null,
      };
      await tx.insert(row);
      await tx.appendEvent(exportRequested(row));
      return row;
    });
  }
}

const certificateDrawingConflict = (
  reason: CertificateDrawingConflictReason,
  details: Record<string, unknown> = {},
) => new AppError('CONFLICT', `Certificate drawing: ${reason}`, { reason, ...details });

/**
 * The files of a certificate's drawings (ADR-097). The certificate module freezes their models with
 * the version, in its own transaction; who may read them is its business.
 */
export class CertificateDrawingFiles {
  constructor(
    private readonly uow: AsBuiltExportUnitOfWork,
    private readonly queries: AsBuiltExportQueries,
    private readonly dispatcher: ExportDispatcher,
    private readonly storage: ObjectStorage,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** The version is issued already: a file that cannot be handed over never undoes it. */
  async dispatch(jobs: readonly ExportJob[]): Promise<void> {
    for (const job of jobs) {
      try {
        await this.dispatcher.dispatch(job);
      } catch (error) {
        logger.error(`Certificate drawing ${job.id} stays queued: ${String(error)}`);
      }
    }
  }

  async list(projectId: string, certificateId: string, version: number): Promise<AsBuiltExport[]> {
    return (await this.queries.ofCertificate(projectId, certificateId, version)).map(toExport);
  }

  /** Writes a failed (or stuck) file again from the same frozen model, as a new file. */
  async retry(input: {
    projectId: string;
    certificateId: string;
    exportId: string;
    actorId: string;
  }): Promise<AsBuiltExport> {
    try {
      const row = await this.uow.run(async (tx) => {
        const found = await tx.findOfCertificate(
          input.projectId,
          input.certificateId,
          input.exportId,
        );
        if (!found) throw new AppError('NOT_FOUND', 'Certificate drawing not found');
        const { record, version, jobId } = found;
        const at = this.clock.now();
        if (!found.latest || !canRetryDrawing(record, at)) {
          throw certificateDrawingConflict('NOT_FAILED', { status: record.status });
        }
        const base = { projectId: input.projectId, requestedBy: input.actorId };
        if (record.status === 'queued') {
          await markNotHandedOver(tx, { ...base, id: record.id, jobId }, at);
        }
        const copy: ExportCopy = {
          ...base,
          id: this.ids.next(),
          copyOf: record.id,
          revisionId: record.revisionId,
          jobId: this.ids.next(),
          at,
          certificate: { id: input.certificateId, version },
        };
        await tx.insertCopy(copy);
        await tx.appendEvent(exportRequested(copy));
        return copy;
      });
      await this.dispatcher.dispatch(row);
      return await readExport(this.uow, input.projectId, row.id);
    } catch (error) {
      // Asked for twice: the first one is already being written.
      if (uniqueViolation(error) === 'asbuilt_exports_certificate_open_idx') {
        throw certificateDrawingConflict('NOT_FAILED', { status: 'queued' });
      }
      throw error;
    }
  }

  async file(
    projectId: string,
    certificateId: string,
    exportId: string,
    certificateNumber: number | string,
  ): Promise<DownloadedExport> {
    const found = await this.uow.run((tx) =>
      tx.findOfCertificate(projectId, certificateId, exportId),
    );
    if (!found) throw new AppError('NOT_FOUND', 'Certificate drawing not found');
    const { record } = found;
    if (record.status !== 'done' || !record.storageKey || record.sizeBytes === null) {
      throw certificateDrawingConflict('NOT_READY', { status: record.status });
    }
    return {
      stream: await this.storage.get(record.storageKey),
      sizeBytes: record.sizeBytes,
      fileName: certificateDrawingFileName(
        certificateNumber,
        found.version,
        record.drawing.kind,
        record.id,
      ),
    };
  }
}

export class ListAsBuiltExportsUseCase {
  constructor(private readonly queries: AsBuiltExportQueries) {}

  async execute(projectId: string): Promise<AsBuiltExport[]> {
    return this.queries.list(projectId, EXPORT_LIST_LIMIT);
  }
}

export class GetAsBuiltExportUseCase {
  constructor(private readonly queries: AsBuiltExportQueries) {}

  async execute(projectId: string, exportId: string): Promise<AsBuiltExport> {
    const record = await this.queries.find(projectId, exportId);
    if (!record) throw new AppError('NOT_FOUND', 'Export not found');
    return toExport(record);
  }
}

export class DownloadAsBuiltExportUseCase {
  constructor(
    private readonly queries: AsBuiltExportQueries,
    private readonly storage: ObjectStorage,
  ) {}

  async execute(projectId: string, exportId: string): Promise<DownloadedExport> {
    const record = await this.queries.find(projectId, exportId);
    if (!record) throw new AppError('NOT_FOUND', 'Export not found');
    if (record.status !== 'done' || !record.storageKey || record.sizeBytes === null) {
      throw new AppError('CONFLICT', 'The export is not ready', {
        reason: 'NOT_READY',
        status: record.status,
      });
    }
    return {
      stream: await this.storage.get(record.storageKey),
      sizeBytes: record.sizeBytes,
      fileName: exportFileName(record.drawing.kind, record.drawing.revNo, record.id),
    };
  }
}
