import {
  EVENT_ENTITIES,
  InvoiceTemplateLabelPlaceSchema,
  InvoiceTemplateLabelSchema,
} from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import type {
  InvoiceHeaderFacts,
  InvoiceTemplateRecord,
  InvoiceTemplateRepository,
} from '../application/invoice-template.ports.js';
import { INVOICE_TEMPLATE_UPLOADED } from '../application/invoice-template.use-cases.js';

/** `ARRAY[$1, …]::text[]` from bound parameters. */
const textArray = (values: readonly string[]): SQL =>
  values.length === 0
    ? sql`ARRAY[]::text[]`
    : sql`ARRAY[${sql.join(
        values.map((value) => sql`${value}`),
        sql`, `,
      )}]::text[]`;

interface TemplateRow {
  id: string;
  contract_id: string;
  storage_key: string;
  file_name: string;
  size_bytes: string | number;
  sha256: string;
  found: unknown;
  missing: string[];
  uploaded_by: string | null;
  uploaded_by_name: string | null;
  uploaded_at: Date | string;
}

const COLUMNS = sql`t.id, t.contract_id, t.storage_key, t.file_name, t.size_bytes, t.sha256,
  t.found, t.missing, t.uploaded_by, u.display_name AS uploaded_by_name, t.uploaded_at`;

const toRecord = (row: TemplateRow): InvoiceTemplateRecord => ({
  id: row.id,
  contractId: row.contract_id,
  storageKey: row.storage_key,
  fileName: row.file_name,
  sizeBytes: Number(row.size_bytes),
  sha256: row.sha256,
  found: z.array(InvoiceTemplateLabelPlaceSchema).parse(row.found),
  missing: z.array(InvoiceTemplateLabelSchema).parse(row.missing),
  uploadedById: row.uploaded_by,
  uploadedByName: row.uploaded_by_name ?? '',
  uploadedAt: new Date(row.uploaded_at),
});

export class DrizzleInvoiceTemplateRepository implements InvoiceTemplateRepository {
  constructor(private readonly db: Database) {}

  async contractExists(contractId: string): Promise<boolean> {
    const rows = await rowsOf(this.db, sql`SELECT 1 FROM contracts WHERE id = ${contractId}`);
    return rows.length > 0;
  }

  async insert(record: Omit<InvoiceTemplateRecord, 'uploadedByName'>): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO contract_invoice_templates
              (id, contract_id, storage_key, file_name, size_bytes, sha256, found, missing,
               uploaded_by, uploaded_at)
            VALUES (${record.id}, ${record.contractId}, ${record.storageKey}, ${record.fileName},
                    ${record.sizeBytes}, ${record.sha256}, ${JSON.stringify(record.found)}::jsonb,
                    ${textArray(record.missing)}, ${record.uploadedById}, ${record.uploadedAt})`,
      );
      await new DrizzleEventLog(tx).append({
        projectId: null,
        entity: EVENT_ENTITIES.contract,
        entityId: record.contractId,
        type: INVOICE_TEMPLATE_UPLOADED,
        actorId: record.uploadedById,
        payload: {
          templateId: record.id,
          fileName: record.fileName,
          sizeBytes: record.sizeBytes,
          sha256: record.sha256,
          found: record.found,
          missing: record.missing,
        },
      });
    });
  }

  async current(contractId: string): Promise<InvoiceTemplateRecord | null> {
    const [row] = await rowsOf<TemplateRow>(
      this.db,
      sql`SELECT ${COLUMNS} FROM contract_invoice_templates t
          LEFT JOIN users u ON u.id = t.uploaded_by
          WHERE t.contract_id = ${contractId} ORDER BY t.seq DESC LIMIT 1`,
    );
    return row ? toRecord(row) : null;
  }

  async byId(templateId: string): Promise<InvoiceTemplateRecord | null> {
    const [row] = await rowsOf<TemplateRow>(
      this.db,
      sql`SELECT ${COLUMNS} FROM contract_invoice_templates t
          LEFT JOIN users u ON u.id = t.uploaded_by
          WHERE t.id = ${templateId}`,
    );
    return row ? toRecord(row) : null;
  }

  async versionTemplateId(
    certificateId: string,
    version: number,
  ): Promise<string | null | undefined> {
    const [row] = await rowsOf<{ invoice_template_id: string | null }>(
      this.db,
      sql`SELECT invoice_template_id FROM client_certificate_versions
          WHERE certificate_id = ${certificateId} AND version = ${version}`,
    );
    return row ? row.invoice_template_id : undefined;
  }

  async headerFacts(
    projectId: string,
    siteIds: readonly string[],
  ): Promise<InvoiceHeaderFacts | null> {
    const [order] = await rowsOf<{
      id: string;
      number: string;
      central: string | null;
      governorate: string | null;
    }>(
      this.db,
      sql`SELECT id, number, central, governorate FROM work_orders WHERE project_id = ${projectId}`,
    );
    if (!order) return null;
    const sites =
      siteIds.length === 0
        ? []
        : await rowsOf<{ name: string }>(
            this.db,
            sql`SELECT name FROM work_order_sites
                WHERE project_id = ${projectId} AND work_order_id = ${order.id}
                  AND id = ANY(${uuidArray(siteIds)})
                ORDER BY position, id`,
          );
    return {
      workOrderNumber: order.number,
      central: order.central,
      governorate: order.governorate,
      siteNames: sites.map((site) => site.name),
    };
  }
}
