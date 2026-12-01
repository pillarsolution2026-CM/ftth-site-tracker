import {
  CertificateDocumentLabelSchema,
  EVENT_ENTITIES,
  EVENT_TYPES,
  type CertificateDocumentType,
} from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { rowsOf } from '../../../db/sql.js';
import type {
  CertificateDocumentRepository,
  DocumentFileKind,
  DocumentFileRecord,
  DocumentTemplateRecord,
  DocumentTemplateRepository,
} from '../application/certificate-document.ports.js';

/** `ARRAY[$1, …]::text[]` from bound parameters. */
const textArray = (values: readonly string[]): SQL =>
  values.length === 0
    ? sql`ARRAY[]::text[]`
    : sql`ARRAY[${sql.join(
        values.map((value) => sql`${value}`),
        sql`, `,
      )}]::text[]`;

const LabelsSchema = z.array(CertificateDocumentLabelSchema);

interface TemplateRow {
  id: string;
  contract_id: string;
  type: CertificateDocumentType;
  storage_key: string;
  file_name: string;
  size_bytes: string | number;
  sha256: string;
  found: string[];
  missing: string[];
  uploaded_by: string | null;
  uploaded_by_name: string | null;
  uploaded_at: Date | string;
}

const TEMPLATE_COLUMNS = sql`t.id, t.contract_id, t.type, t.storage_key, t.file_name, t.size_bytes,
  t.sha256, t.found, t.missing, t.uploaded_by, u.display_name AS uploaded_by_name, t.uploaded_at`;

const toTemplate = (row: TemplateRow): DocumentTemplateRecord => ({
  id: row.id,
  contractId: row.contract_id,
  type: row.type,
  storageKey: row.storage_key,
  fileName: row.file_name,
  sizeBytes: Number(row.size_bytes),
  sha256: row.sha256,
  found: LabelsSchema.parse(row.found),
  missing: LabelsSchema.parse(row.missing),
  uploadedById: row.uploaded_by,
  uploadedByName: row.uploaded_by_name ?? '',
  uploadedAt: new Date(row.uploaded_at),
});

export class DrizzleDocumentTemplateRepository implements DocumentTemplateRepository {
  constructor(private readonly db: Database) {}

  async contractExists(contractId: string): Promise<boolean> {
    const rows = await rowsOf(this.db, sql`SELECT 1 FROM contracts WHERE id = ${contractId}`);
    return rows.length > 0;
  }

  async insert(record: Omit<DocumentTemplateRecord, 'uploadedByName'>): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO contract_document_templates
              (id, contract_id, type, storage_key, file_name, size_bytes, sha256, found, missing,
               uploaded_by, uploaded_at)
            VALUES (${record.id}, ${record.contractId}, ${record.type}, ${record.storageKey},
                    ${record.fileName}, ${record.sizeBytes}, ${record.sha256},
                    ${textArray(record.found)}, ${textArray(record.missing)},
                    ${record.uploadedById}, ${record.uploadedAt})`,
      );
      await new DrizzleEventLog(tx).append({
        projectId: null,
        entity: EVENT_ENTITIES.contract,
        entityId: record.contractId,
        type: EVENT_TYPES.contractDocumentTemplateUploaded,
        actorId: record.uploadedById,
        payload: {
          templateId: record.id,
          type: record.type,
          fileName: record.fileName,
          sizeBytes: record.sizeBytes,
          sha256: record.sha256,
          found: record.found,
          missing: record.missing,
        },
      });
    });
  }

  async current(
    contractId: string,
    type: CertificateDocumentType,
  ): Promise<DocumentTemplateRecord | null> {
    const [row] = await rowsOf<TemplateRow>(
      this.db,
      sql`SELECT ${TEMPLATE_COLUMNS} FROM contract_document_templates t
          LEFT JOIN users u ON u.id = t.uploaded_by
          WHERE t.contract_id = ${contractId} AND t.type = ${type}
          ORDER BY t.seq DESC LIMIT 1`,
    );
    return row ? toTemplate(row) : null;
  }

  async ofVersion(
    certificateId: string,
    version: number,
    type: CertificateDocumentType,
  ): Promise<DocumentTemplateRecord | null> {
    const [row] = await rowsOf<TemplateRow>(
      this.db,
      sql`SELECT ${TEMPLATE_COLUMNS} FROM client_certificate_versions v
          JOIN contract_document_templates t ON t.type = ${type} AND t.id =
            CASE t.type WHEN 'warranty' THEN v.warranty_template_id
                        WHEN 'sectorLetter' THEN v.sector_letter_template_id
                        ELSE v.handover_template_id END
          LEFT JOIN users u ON u.id = t.uploaded_by
          WHERE v.certificate_id = ${certificateId} AND v.version = ${version}`,
    );
    return row ? toTemplate(row) : null;
  }

  async byId(templateId: string): Promise<DocumentTemplateRecord | null> {
    const [row] = await rowsOf<TemplateRow>(
      this.db,
      sql`SELECT ${TEMPLATE_COLUMNS} FROM contract_document_templates t
          LEFT JOIN users u ON u.id = t.uploaded_by
          WHERE t.id = ${templateId}`,
    );
    return row ? toTemplate(row) : null;
  }
}

interface FileRow {
  id: string;
  project_id: string;
  certificate_id: string;
  version: number;
  type: CertificateDocumentType;
  kind: DocumentFileKind;
  storage_key: string;
  file_name: string;
  size_bytes: string | number;
  sha256: string;
  from_edited: boolean | null;
  template_id: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: Date | string;
}

const FILE_COLUMNS = sql`f.id, c.project_id, f.certificate_id, f.version, f.type, f.kind,
  f.storage_key, f.file_name, f.size_bytes, f.sha256, f.from_edited, f.template_id, f.created_by,
  u.display_name AS created_by_name, f.created_at`;

const toFile = (row: FileRow): DocumentFileRecord => ({
  id: row.id,
  projectId: row.project_id,
  certificateId: row.certificate_id,
  version: row.version,
  type: row.type,
  kind: row.kind,
  storageKey: row.storage_key,
  fileName: row.file_name,
  sizeBytes: Number(row.size_bytes),
  sha256: row.sha256,
  fromEdited: row.from_edited,
  templateId: row.template_id,
  createdById: row.created_by,
  createdByName: row.created_by_name ?? '',
  createdAt: new Date(row.created_at),
});

export class DrizzleCertificateDocumentRepository implements CertificateDocumentRepository {
  constructor(private readonly db: Database) {}

  async latestFiles(certificateId: string, version: number): Promise<DocumentFileRecord[]> {
    const rows = await rowsOf<FileRow>(
      this.db,
      sql`SELECT DISTINCT ON (f.type, f.kind) ${FILE_COLUMNS}
          FROM certificate_document_files f
          JOIN client_certificates c ON c.id = f.certificate_id
          LEFT JOIN users u ON u.id = f.created_by
          WHERE f.certificate_id = ${certificateId} AND f.version = ${version}
          ORDER BY f.type, f.kind, f.seq DESC`,
    );
    return rows.map(toFile);
  }

  async latest(
    certificateId: string,
    version: number,
    type: CertificateDocumentType,
    kind: DocumentFileKind,
  ): Promise<DocumentFileRecord | null> {
    const [row] = await rowsOf<FileRow>(
      this.db,
      sql`SELECT ${FILE_COLUMNS}
          FROM certificate_document_files f
          JOIN client_certificates c ON c.id = f.certificate_id
          LEFT JOIN users u ON u.id = f.created_by
          WHERE f.certificate_id = ${certificateId} AND f.version = ${version}
            AND f.type = ${type} AND f.kind = ${kind}
          ORDER BY f.seq DESC LIMIT 1`,
    );
    return row ? toFile(row) : null;
  }

  async insert(record: Omit<DocumentFileRecord, 'createdByName'>): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO certificate_document_files
              (id, certificate_id, version, type, kind, storage_key, file_name, size_bytes, sha256,
               from_edited, template_id, created_by, created_at)
            VALUES (${record.id}, ${record.certificateId}, ${record.version}, ${record.type},
                    ${record.kind}, ${record.storageKey}, ${record.fileName}, ${record.sizeBytes},
                    ${record.sha256}, ${record.fromEdited}, ${record.templateId},
                    ${record.createdById}, ${record.createdAt})`,
      );
      await new DrizzleEventLog(tx).append({
        projectId: record.projectId,
        entity: EVENT_ENTITIES.certificate,
        entityId: record.certificateId,
        type:
          record.kind === 'edited'
            ? EVENT_TYPES.certificateDocumentEdited
            : EVENT_TYPES.certificateDocumentPdfFrozen,
        actorId: record.createdById,
        payload: {
          fileId: record.id,
          certificateId: record.certificateId,
          version: record.version,
          type: record.type,
          fileName: record.fileName,
          sizeBytes: record.sizeBytes,
          sha256: record.sha256,
          ...(record.kind === 'pdf'
            ? { fromEdited: record.fromEdited, templateId: record.templateId }
            : {}),
        },
      });
    });
  }
}
