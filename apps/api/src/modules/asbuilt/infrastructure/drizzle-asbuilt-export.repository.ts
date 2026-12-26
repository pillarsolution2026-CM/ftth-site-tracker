import type { AsBuiltExport, DrawingKind } from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { Database, DbHandle } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { rowsOf } from '../../../db/sql.js';
import type {
  AsBuiltExportQueries,
  AsBuiltExportTx,
  AsBuiltExportUnitOfWork,
  CertificateExport,
  DrawingToWrite,
  ExportCopy,
  ExportRecord,
  ExportTarget,
  NewExport,
} from '../application/ports.js';
import { iso } from './asbuilt-sql.js';
import { DrizzleDrawingStateQueries } from './drizzle-drawing-state.queries.js';

interface ExportRow {
  id: string;
  revision_id: string;
  rev_no: number;
  drawing_id: string;
  site_name: string | null;
  kind: DrawingKind;
  ordinal: number;
  status: AsBuiltExport['status'];
  requested_by: string;
  requested_at: Date;
  finished_at: Date | null;
  stats: AsBuiltExport['stats'];
  size_bytes: string | number | null;
  error_code: string | null;
  storage_key: string | null;
}

const COLUMNS = sql`x.id, x.revision_id, r.rev_no, d.id AS drawing_id, s.name AS site_name,
  d.drawing_kind AS kind, d.ordinal, x.status, x.requested_by, x.requested_at, x.finished_at,
  x.stats, x.size_bytes, x.error_code, x.storage_key`;

const FROM = sql`asbuilt_exports x
  JOIN design_revisions r ON r.project_id = x.project_id AND r.id = x.revision_id
  JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
  LEFT JOIN work_order_sites s ON s.project_id = d.project_id AND s.id = d.site_id`;

function toRecord(row: ExportRow): ExportRecord {
  return {
    id: row.id,
    revisionId: row.revision_id,
    drawing: {
      drawingId: row.drawing_id,
      siteName: row.site_name,
      kind: row.kind,
      ordinal: row.ordinal,
      revNo: row.rev_no,
    },
    status: row.status,
    requestedBy: row.requested_by,
    requestedAt: iso(row.requested_at),
    finishedAt: row.finished_at ? iso(row.finished_at) : null,
    stats: row.stats,
    sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
    error: row.error_code,
    storageKey: row.storage_key,
  };
}

/** A file of the As-Built page; a certificate's is read through its certificate. */
async function findExport(
  db: DbHandle,
  projectId: string,
  exportId: string,
  whose: SQL = sql`x.certificate_id IS NULL`,
): Promise<ExportRecord | null> {
  const [row] = await rowsOf<ExportRow>(
    db,
    sql`SELECT ${COLUMNS} FROM ${FROM}
        WHERE x.project_id = ${projectId} AND x.id = ${exportId} AND ${whose}`,
  );
  return row ? toRecord(row) : null;
}

/** The same drawing of the same version was asked for again after `x`. */
const LATER_OF_SAME = sql`EXISTS (
  SELECT 1 FROM asbuilt_exports later
  WHERE later.certificate_id = x.certificate_id
    AND later.certificate_version = x.certificate_version
    AND later.revision_id = x.revision_id
    AND (later.requested_at, later.id) > (x.requested_at, x.id))`;

/** Also for the certificate's own transaction, which freezes its drawings with the version. */
export async function insertExport(db: DbHandle, row: NewExport): Promise<void> {
  await db.execute(sql`
    INSERT INTO asbuilt_exports (id, project_id, revision_id, status, current_job_id, requested_by,
                                 requested_at, model, certificate_id, certificate_version)
    VALUES (${row.id}, ${row.projectId}, ${row.revisionId}, 'queued', ${row.jobId},
            ${row.requestedBy}, ${row.at.toISOString()}, ${JSON.stringify(row.model)}::jsonb,
            ${row.certificate?.id ?? null}, ${row.certificate?.version ?? null})`);
}

export class DrizzleAsBuiltExportQueries implements AsBuiltExportQueries {
  constructor(private readonly db: DbHandle) {}

  async list(projectId: string, limit: number): Promise<ExportRecord[]> {
    const rows = await rowsOf<ExportRow>(
      this.db,
      sql`SELECT ${COLUMNS} FROM ${FROM}
          WHERE x.project_id = ${projectId} AND x.certificate_id IS NULL
          ORDER BY x.requested_at DESC, x.id DESC
          LIMIT ${limit}`,
    );
    return rows.map(toRecord);
  }

  find(projectId: string, exportId: string): Promise<ExportRecord | null> {
    return findExport(this.db, projectId, exportId);
  }

  async ofCertificate(
    projectId: string,
    certificateId: string,
    version: number,
  ): Promise<ExportRecord[]> {
    const rows = await rowsOf<ExportRow>(
      this.db,
      sql`SELECT ${COLUMNS} FROM ${FROM}
          WHERE x.project_id = ${projectId} AND x.certificate_id = ${certificateId}
            AND x.certificate_version = ${version}
            AND NOT ${LATER_OF_SAME}
          ORDER BY s.position NULLS LAST, d.site_id, d.drawing_kind, d.ordinal`,
    );
    return rows.map(toRecord);
  }
}

class DrizzleAsBuiltExportTx implements AsBuiltExportTx {
  private readonly events: DrizzleEventLog;

  constructor(private readonly db: DbHandle) {
    this.events = new DrizzleEventLog(db);
  }

  drawingToWrite(
    projectId: string,
    target: ExportTarget,
    at: Date,
  ): Promise<DrawingToWrite | null> {
    return new DrizzleDrawingStateQueries(this.db).toWrite(projectId, target, at);
  }

  insert(input: NewExport): Promise<void> {
    return insertExport(this.db, input);
  }

  async insertCopy(row: ExportCopy): Promise<void> {
    await this.db.execute(sql`
      INSERT INTO asbuilt_exports (id, project_id, revision_id, status, current_job_id,
                                   requested_by, requested_at, model, certificate_id,
                                   certificate_version)
      SELECT ${row.id}, x.project_id, x.revision_id, 'queued', ${row.jobId}, ${row.requestedBy},
             ${row.at.toISOString()}, x.model, x.certificate_id, x.certificate_version
      FROM asbuilt_exports x WHERE x.project_id = ${row.projectId} AND x.id = ${row.copyOf}`);
  }

  async markEnqueueFailed(
    projectId: string,
    exportId: string,
    jobId: string,
    at: Date,
  ): Promise<boolean> {
    const rows = await rowsOf(
      this.db,
      sql`UPDATE asbuilt_exports
          SET status = 'failed', error_code = 'ENQUEUE_FAILED', finished_at = ${at.toISOString()}
          WHERE project_id = ${projectId} AND id = ${exportId}
            AND current_job_id = ${jobId} AND status = 'queued'
          RETURNING id`,
    );
    return rows.length > 0;
  }

  find(projectId: string, exportId: string): Promise<ExportRecord | null> {
    return findExport(this.db, projectId, exportId, sql`true`);
  }

  async findOfCertificate(
    projectId: string,
    certificateId: string,
    exportId: string,
  ): Promise<CertificateExport | null> {
    const whose = sql`x.certificate_id = ${certificateId}`;
    const record = await findExport(this.db, projectId, exportId, whose);
    if (!record) return null;
    const [row] = await rowsOf<{ version: number; job_id: string; latest: boolean }>(
      this.db,
      sql`SELECT x.certificate_version AS version, x.current_job_id AS job_id,
                 NOT ${LATER_OF_SAME} AS latest
          FROM asbuilt_exports x WHERE x.project_id = ${projectId} AND x.id = ${exportId}`,
    );
    return row ? { record, version: row.version, jobId: row.job_id, latest: row.latest } : null;
  }

  appendEvent(event: DomainEventInput): Promise<void> {
    return this.events.append(event);
  }
}

export class DrizzleAsBuiltExportUnitOfWork implements AsBuiltExportUnitOfWork {
  constructor(private readonly db: Database) {}

  run<T>(work: (tx: AsBuiltExportTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new DrizzleAsBuiltExportTx(tx)));
  }
}
