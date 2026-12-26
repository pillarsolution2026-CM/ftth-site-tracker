import {
  CertificateNumberEditSchema,
  CertificateNumberKindSchema,
  CertificateScopeSchema,
  CertificateTotalsSchema,
  MaterialKindSchema,
  subtractExact,
  type CertificateDocumentType,
  type CertificateLine,
  type CertificateNumberEdit,
  type CertificateNumberRow,
  type CertificateScope,
  type CertificateVersionEntry,
  type DrawingStateSource,
  type MappingRule,
  type WorkType,
} from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import { toDecimalText, toDecimalTextOrNull } from '../../../common/decimal-text.js';
import { ROUTE_FROM_CODE, ROUTE_TO_CODE, withRouteEnds } from '../../../db/route-ends.js';
import { lockProjectForSync } from '../../../common/project-sync-lock.js';
import type { Database, DbHandle } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { cabinetKey, ELEMENT_CABINET } from '../../../db/element-cabinet.js';
import { joinElementNow } from '../../../db/recorded-updates.js';
import { revisionElements } from '../../../db/revision-elements.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import type { NewExport } from '../../asbuilt/application/ports.js';
import { insertExport } from '../../asbuilt/infrastructure/drizzle-asbuilt-export.repository.js';
import { DrizzleDrawingStateQueries } from '../../asbuilt/infrastructure/drizzle-drawing-state.queries.js';
import type {
  CertificateHeader,
  CertificateRecord,
  CertificateTx,
  CertificateUnitOfWork,
  FrozenVersion,
  OptionsFacts,
  ScopeFacts,
  WorkOrderContext,
} from '../application/certificate.ports.js';
import type { Allocation, CandidateLine, DrawingKind, ItemFacts } from '../domain/certificate.js';
import type { TakenMaterial } from '../domain/certificate-materials.js';

/** Accepted, not-invoiced quantity per item, summed over the in-force lines (alias `inv`). */
function invoicedSql(projectId: string, excludeCertificateId: string | null): SQL {
  return sql`SELECT f.work_order_item_id,
                    sum(COALESCE(f.client_quantity, f.quantity)) AS invoiced,
                    sum(f.quantity - COALESCE(f.client_quantity, f.quantity))
                      - sum(f.added_back_cut) AS cut_open
             FROM client_certificate_lines_in_force f
             WHERE f.project_id = ${projectId}
               AND (${excludeCertificateId}::uuid IS NULL
                    OR f.certificate_id <> ${excludeCertificateId}::uuid)
             GROUP BY f.work_order_item_id`;
}

const HeaderSchema: z.ZodType<CertificateHeader> = z.object({
  contractNumber: z.string(),
  contractName: z.string(),
  workOrderNumber: z.string(),
  central: z.string().nullable(),
  governorate: z.string().nullable(),
  sites: z.array(z.object({ id: z.string(), name: z.string() })),
});

interface LineRow {
  update_id: string;
  line_no: number;
  work_order_item_id: string;
  work_type: WorkType;
  site_id: string;
  drawing_id: string;
  drawing_kind: DrawingKind;
  planning_drawing_id: string | null;
  feature_id: string | null;
  feature_type: string | null;
  feature_code: string | null;
  cabinet_key: string | null;
  open: string;
}

interface MaterialRow {
  material_id: string;
  version_no: number;
  name_key: string;
  name: string;
  unit: string;
  kind: string;
  quantity: string;
}

const toTaken = (row: MaterialRow): TakenMaterial => ({
  materialId: row.material_id,
  versionNo: row.version_no,
  nameKey: row.name_key,
  name: row.name,
  unit: row.unit,
  kind: MaterialKindSchema.parse(row.kind),
  quantity: toDecimalText(row.quantity),
});

interface ItemRow {
  id: string;
  line_no: number;
  code: string;
  description: string;
  unit: string;
  work_type: WorkType | null;
  unit_price: string;
  quantity: string;
  invoiced: string;
  cut_open: string;
}

interface HeaderRow {
  id: string;
  project_id: string;
  work_order_id: string;
  contract_id: string;
  status: CertificateRecord['status'];
  number: number | null;
  version: number;
  scope: unknown;
  numbers: unknown;
  currency: string;
  created_at: Date;
  issued_at: Date | null;
  client_approved_on: string | null;
}

const HEADER_COLUMNS = sql`id, project_id, work_order_id, contract_id, status, number, version,
  scope, numbers, currency, created_at, issued_at, to_char(client_approved_on, 'YYYY-MM-DD') AS client_approved_on`;

const toRecord = (row: HeaderRow): CertificateRecord => ({
  id: row.id,
  projectId: row.project_id,
  workOrderId: row.work_order_id,
  contractId: row.contract_id,
  status: row.status,
  number: row.number,
  version: row.version,
  scope: CertificateScopeSchema.parse(row.scope),
  numbers: z.array(CertificateNumberEditSchema).parse(row.numbers),
  currency: row.currency,
  createdAt: new Date(row.created_at),
  issuedAt: row.issued_at === null ? null : new Date(row.issued_at),
  clientApprovedOn: row.client_approved_on,
});

const iso = (value: Date | string): string => new Date(value).toISOString();

export class DrizzleCertificateTx implements CertificateTx {
  private readonly events: DrizzleEventLog;

  constructor(
    private readonly db: DbHandle,
    private readonly lockTimeoutMs: number,
  ) {
    this.events = new DrizzleEventLog(db);
  }

  lockProject(projectId: string): Promise<void> {
    return lockProjectForSync(this.db, projectId, this.lockTimeoutMs);
  }

  async workOrderContext(projectId: string): Promise<WorkOrderContext | null> {
    const [row] = await rowsOf<{
      work_order_id: string;
      contract_id: string;
      currency: string;
      vat_percent: string | null;
      allowance_percent: string | null;
    }>(
      this.db,
      sql`SELECT o.id AS work_order_id, c.id AS contract_id, c.currency,
                 c.vat_percent::text AS vat_percent, o.allowance_percent::text AS allowance_percent
          FROM work_orders o
          JOIN projects p ON p.id = o.project_id
          JOIN contracts c ON c.id = p.contract_id
          WHERE o.project_id = ${projectId}`,
    );
    if (!row) return null;
    return {
      workOrderId: row.work_order_id,
      contractId: row.contract_id,
      currency: row.currency,
      vatPercent: toDecimalTextOrNull(row.vat_percent),
      allowancePercent: toDecimalTextOrNull(row.allowance_percent),
    };
  }

  async find(
    projectId: string,
    certificateId: string,
    lock: boolean,
  ): Promise<CertificateRecord | null> {
    const [row] = await rowsOf<HeaderRow>(
      this.db,
      sql`SELECT ${HEADER_COLUMNS} FROM client_certificates
          WHERE project_id = ${projectId} AND id = ${certificateId}
          ${lock ? sql`FOR UPDATE` : sql``}`,
    );
    return row ? toRecord(row) : null;
  }

  async list(projectId: string): Promise<CertificateRecord[]> {
    const rows = await rowsOf<HeaderRow>(
      this.db,
      sql`SELECT ${HEADER_COLUMNS} FROM client_certificates
          WHERE project_id = ${projectId}
          ORDER BY number NULLS LAST, created_at, id`,
    );
    return rows.map(toRecord);
  }

  /** Approved work lines of the sites with what is still open on them, in allocation order. */
  private async candidateLines(
    projectId: string,
    siteIds: readonly string[],
    excludeCertificateId: string | null,
  ): Promise<CandidateLine[]> {
    if (siteIds.length === 0) return [];
    // ADR-083: on a line split by scope an element is open only as far as every part is done on
    // it (the least of its parts' approved quantity), less what the certificates took of it
    // through any of its lines; that open quantity goes to its lines in allocation order.
    const rows = await rowsOf<LineRow>(
      this.db,
      sql`WITH base AS (
            SELECT ls.update_id, ls.line_no, ls.work_order_item_id, u.work_type, d.site_id,
                   d.id AS drawing_id, d.drawing_kind, u.drawing_id AS planning_drawing_id,
                   u.feature_id, df.feature_type, df.code AS feature_code,
                   ${ELEMENT_CABINET} AS cabinet_key,
                   ls.quantity, COALESCE(t.taken, 0) AS taken,
                   COALESCE(u.feature_id::text, 'd:' || u.drawing_id::text) AS element,
                   COALESCE(cl.scope_key, ls.own_scope_key) AS part,
                   u.work_date, u.received_at
            FROM execution_line_state ls
            JOIN execution_updates u ON u.project_id = ls.project_id AND u.id = ls.update_id
            JOIN design_revisions r ON r.project_id = u.project_id AND r.id = u.design_revision_id
            JOIN site_drawings d
              ON d.project_id = u.project_id AND d.id = COALESCE(u.drawing_id, r.drawing_id)
            ${joinElementNow()}
            LEFT JOIN contractor_lines cl
              ON cl.project_id = ls.project_id AND cl.id = ls.contractor_line_id
            LEFT JOIN LATERAL (
              SELECT sum(s.quantity) AS taken FROM client_certificate_sources_in_force s
              WHERE s.update_id = ls.update_id AND s.line_no = ls.line_no
                AND (${excludeCertificateId}::uuid IS NULL
                     OR s.certificate_id <> ${excludeCertificateId}::uuid)) t ON true
            WHERE ls.project_id = ${projectId} AND ls.role = 'work' AND ls.status = 'approved'
              AND d.site_id = ANY(${uuidArray(siteIds)})),
          item_parts AS (
            SELECT DISTINCT work_order_item_id, scope_key AS part FROM contractor_lines
            WHERE project_id = ${projectId} AND scope_key IS NOT NULL),
          element_done AS (
            SELECT e.work_order_item_id, e.element, min(COALESCE(q.done, 0)) AS done
            FROM (SELECT DISTINCT work_order_item_id, element FROM base
                  WHERE work_order_item_id IN (SELECT work_order_item_id FROM item_parts)) e
            JOIN item_parts p ON p.work_order_item_id = e.work_order_item_id
            LEFT JOIN LATERAL (
              SELECT sum(b.quantity) AS done FROM base b
              WHERE b.work_order_item_id = e.work_order_item_id AND b.element = e.element
                AND b.part = p.part) q ON true
            GROUP BY e.work_order_item_id, e.element),
          element_taken AS (
            SELECT work_order_item_id, element, sum(taken) AS taken FROM base
            GROUP BY work_order_item_id, element),
          open_lines AS (
            SELECT b.*,
                   CASE WHEN ed.done IS NULL THEN b.quantity - b.taken
                   ELSE LEAST(b.quantity - b.taken, GREATEST(
                     ed.done - et.taken - COALESCE(sum(b.quantity - b.taken) OVER (
                       PARTITION BY b.work_order_item_id, b.element
                       ORDER BY b.work_date, b.received_at, b.update_id, b.line_no
                       ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0), 0))
                   END AS open
            FROM base b
            LEFT JOIN element_done ed
              ON ed.work_order_item_id = b.work_order_item_id AND ed.element = b.element
            LEFT JOIN element_taken et
              ON et.work_order_item_id = b.work_order_item_id AND et.element = b.element)
          SELECT update_id, line_no, work_order_item_id, work_type, site_id, drawing_id,
                 drawing_kind, planning_drawing_id, feature_id, feature_type, feature_code,
                 cabinet_key, open::text AS open
          FROM open_lines
          WHERE open > 0
          ORDER BY work_date, received_at, update_id, line_no`,
    );
    return rows.map((row) => ({
      updateId: row.update_id,
      lineNo: row.line_no,
      workOrderItemId: row.work_order_item_id,
      workType: row.work_type,
      siteId: row.site_id,
      drawingId: row.drawing_id,
      drawingKind: row.drawing_kind,
      planningDrawingId: row.planning_drawing_id,
      featureId: row.feature_id,
      featureType: row.feature_type,
      featureCode: row.feature_code,
      cabinetKey: row.cabinet_key,
      open: toDecimalText(row.open),
    }));
  }

  async materialsOfLines(
    certificateId: string,
    lines: readonly Pick<Allocation, 'updateId' | 'lineNo'>[],
  ): Promise<TakenMaterial[]> {
    if (lines.length === 0) return [];
    const keys = lines.map(({ updateId, lineNo }) => ({ updateId, lineNo }));
    const rows = await rowsOf<MaterialRow>(
      this.db,
      sql`SELECT ms.id AS material_id, ms.version_no, ms.name_key, ms.name, ms.unit, ms.kind,
                 ms.quantity::text AS quantity
          FROM update_material_state ms
          JOIN jsonb_to_recordset(${JSON.stringify(keys)}::jsonb)
            AS q("updateId" uuid, "lineNo" integer)
            ON q."updateId" = ms.update_id AND q."lineNo" = ms.line_no
          JOIN execution_updates u ON u.project_id = ms.project_id AND u.id = ms.update_id
          WHERE NOT ms.removed AND NOT EXISTS (
            SELECT 1 FROM client_certificate_materials_in_force f
            WHERE f.material_id = ms.id AND f.certificate_id <> ${certificateId}::uuid)
          ORDER BY u.work_date, u.received_at, u.id, ms.line_no, ms.seq`,
    );
    return rows.map(toTaken);
  }

  async frozenMaterials(certificateId: string, version: number): Promise<TakenMaterial[]> {
    const rows = await rowsOf<MaterialRow>(
      this.db,
      sql`SELECT material_id, material_version_no AS version_no, name_key, name, unit, kind,
                 quantity::text AS quantity
          FROM client_certificate_materials
          WHERE certificate_id = ${certificateId} AND version = ${version}
          ORDER BY position`,
    );
    return rows.map(toTaken);
  }

  private async items(
    projectId: string,
    workOrderId: string,
    excludeCertificateId: string | null,
  ): Promise<ItemFacts[]> {
    const rows = await rowsOf<ItemRow>(
      this.db,
      sql`SELECT i.id, i.line_no, i.code, i.description, i.unit,
                 COALESCE(i.work_type, ci.work_type) AS work_type,
                 i.unit_price::text AS unit_price, i.quantity::text AS quantity,
                 COALESCE(inv.invoiced, 0)::text AS invoiced,
                 COALESCE(inv.cut_open, 0)::text AS cut_open
          FROM work_order_items i
          LEFT JOIN contract_items ci ON ci.id = i.contract_item_id
          LEFT JOIN (${invoicedSql(projectId, excludeCertificateId)}) inv
            ON inv.work_order_item_id = i.id
          WHERE i.project_id = ${projectId} AND i.work_order_id = ${workOrderId}
          ORDER BY i.line_no`,
    );
    return rows.map((row) => ({
      workOrderItemId: row.id,
      lineNo: row.line_no,
      code: row.code,
      description: row.description,
      unit: row.unit,
      workType: row.work_type,
      unitPrice: toDecimalText(row.unit_price),
      workOrderQuantity: toDecimalText(row.quantity),
      invoiced: toDecimalText(row.invoiced),
      clientCutOpen: toDecimalText(row.cut_open),
    }));
  }

  async scopeFacts(
    projectId: string,
    workOrderId: string,
    siteIds: readonly string[],
    mainElementIds: readonly string[],
    excludeCertificateId: string | null,
  ): Promise<ScopeFacts> {
    const sites = await rowsOf<{ id: string }>(
      this.db,
      sql`SELECT id FROM work_order_sites
          WHERE project_id = ${projectId} AND work_order_id = ${workOrderId}`,
    );
    // Cabinets drawn in any published revision of the site's drawings (by code or reading name).
    const cabinets = await rowsOf<{ site_id: string; key: string }>(
      this.db,
      sql`SELECT DISTINCT d.site_id, k.key
          FROM revision_elements df
          JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
          JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
          CROSS JOIN LATERAL (VALUES (${cabinetKey(sql`df.code`)}),
                                     (${cabinetKey(sql`df.attrs -> 'reading' ->> 'name'`)})) k(key)
          WHERE df.project_id = ${projectId} AND df.feature_type = 'cabinet'
            AND r.status = 'published' AND d.site_id = ANY(${uuidArray(siteIds)})
            AND k.key IS NOT NULL`,
    );
    const general =
      mainElementIds.length === 0
        ? []
        : await rowsOf<{ feature_id: string; site_id: string }>(
            this.db,
            sql`SELECT DISTINCT df.feature_id, d.site_id
                FROM revision_elements df
                JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
                JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
                WHERE df.project_id = ${projectId} AND r.status = 'published'
                  AND d.drawing_kind = 'general' AND d.site_id IS NOT NULL
                  AND df.feature_id = ANY(${uuidArray(mainElementIds)})`,
          );
    const cabinetKeysBySite = new Map<string, Set<string>>();
    for (const row of cabinets) {
      const keys = cabinetKeysBySite.get(row.site_id) ?? new Set<string>();
      keys.add(row.key);
      cabinetKeysBySite.set(row.site_id, keys);
    }
    const generalSitesByFeature = new Map<string, string[]>();
    for (const row of general) {
      generalSitesByFeature.set(row.feature_id, [
        ...(generalSitesByFeature.get(row.feature_id) ?? []),
        row.site_id,
      ]);
    }
    const ownSites = new Set(sites.map((site) => site.id));
    return {
      targets: { siteIds: ownSites, cabinetKeysBySite, generalSitesByFeature },
      lines: await this.candidateLines(
        projectId,
        siteIds.filter((id) => ownSites.has(id)),
        excludeCertificateId,
      ),
      items: await this.items(projectId, workOrderId, excludeCertificateId),
    };
  }

  async optionsFacts(projectId: string, workOrderId: string): Promise<OptionsFacts> {
    const sites = await rowsOf<{ id: string; name: string }>(
      this.db,
      sql`SELECT id, name FROM work_order_sites
          WHERE project_id = ${projectId} AND work_order_id = ${workOrderId}
          ORDER BY position, id`,
    );
    // The current published revision of every drawing still in use.
    const current = sql`SELECT DISTINCT ON (d.id) d.id AS drawing_id, d.site_id, d.drawing_kind,
                               s.position, r.id AS revision_id
                        FROM site_drawings d
                        JOIN work_order_sites s ON s.project_id = d.project_id AND s.id = d.site_id
                        JOIN design_revisions r ON r.project_id = d.project_id AND r.drawing_id = d.id
                        WHERE d.project_id = ${projectId} AND s.work_order_id = ${workOrderId}
                          AND d.withdrawn_at IS NULL AND r.status = 'published'
                        ORDER BY d.id, r.rev_no DESC`;
    const cabinets = await rowsOf<{ site_id: string; name: string; key: string }>(
      this.db,
      sql`SELECT DISTINCT ON (c.position, c.site_id, ${cabinetKey(sql`df.code`)})
                 c.site_id, btrim(df.code) AS name, ${cabinetKey(sql`df.code`)} AS key
          FROM (${current}) c
          JOIN ${revisionElements(sql`c.revision_id`)} df ON NOT df.cancelled AND NOT df.pending_add
          WHERE c.drawing_kind = 'secondary' AND df.feature_type = 'cabinet'
            AND ${cabinetKey(sql`df.code`)} IS NOT NULL
          ORDER BY c.position, c.site_id, ${cabinetKey(sql`df.code`)}, df.code`,
    );
    const elements = await rowsOf<{
      site_id: string;
      feature_id: string;
      feature_type: string;
      code: string | null;
      length_m: string | null;
      route_from: string | null;
      route_to: string | null;
    }>(
      this.db,
      sql`SELECT c.site_id, df.feature_id, df.feature_type, df.code,
                 df.length_m::text AS length_m,
                 ${ROUTE_FROM_CODE} AS route_from, ${ROUTE_TO_CODE} AS route_to
          FROM (${current}) c
          JOIN ${revisionElements(sql`c.revision_id`)} df ON NOT df.cancelled AND NOT df.pending_add
          WHERE c.drawing_kind = 'general'
          ORDER BY c.position, c.site_id, df.feature_type, df.code NULLS LAST, df.feature_id`,
    );
    return {
      sites,
      cabinets: cabinets.map((row) => ({
        siteId: row.site_id,
        cabinetName: row.name,
        key: row.key,
      })),
      elements: elements.map((row) => ({
        siteId: row.site_id,
        featureId: row.feature_id,
        featureType: row.feature_type,
        featureCode: row.code,
        lengthM: toDecimalTextOrNull(row.length_m),
        ...withRouteEnds(row),
      })),
      lines: await this.candidateLines(
        projectId,
        sites.map((site) => site.id),
        null,
      ),
      items: await this.items(projectId, workOrderId, null),
    };
  }

  drawingSources(
    projectId: string,
    siteIds: readonly string[],
    kinds: readonly DrawingKind[],
    at: Date,
  ): Promise<DrawingStateSource[]> {
    return new DrizzleDrawingStateQueries(this.db).sourcesOfSites(projectId, siteIds, kinds, at);
  }

  drawingMapping(projectId: string, revisionId: string): Promise<MappingRule[]> {
    return new DrizzleDrawingStateQueries(this.db).mappingOf(projectId, revisionId);
  }

  async insertDrawings(rows: readonly NewExport[]): Promise<void> {
    for (const row of rows) await insertExport(this.db, row);
  }

  async frozenNumbers(certificateId: string, version: number): Promise<CertificateNumberRow[]> {
    const rows = await rowsOf<{
      feature_id: string;
      site_id: string;
      cabinet_name: string;
      kind: string;
      plan_code: string | null;
      number: number;
      code: string;
    }>(
      this.db,
      sql`SELECT n.feature_id, n.site_id, n.cabinet_name, n.kind, n.plan_code, n.number, n.code
          FROM client_certificate_numbers n
          JOIN work_order_sites s ON s.project_id = n.project_id AND s.id = n.site_id
          WHERE n.certificate_id = ${certificateId} AND n.version = ${version}
          ORDER BY s.position, n.site_id, n.cabinet_name, n.kind, n.number`,
    );
    return rows.map((row) => ({
      featureId: row.feature_id,
      siteId: row.site_id,
      cabinetName: row.cabinet_name,
      kind: CertificateNumberKindSchema.parse(row.kind),
      planCode: row.plan_code,
      number: row.number,
      code: row.code,
      proposed: row.number,
    }));
  }

  async versionHeader(projectId: string, siteIds: readonly string[]): Promise<CertificateHeader> {
    const [order] = await rowsOf<{
      id: string;
      number: string;
      central: string | null;
      governorate: string | null;
      contract_number: string;
      contract_name: string;
    }>(
      this.db,
      sql`SELECT o.id, o.number, o.central, o.governorate, c.number AS contract_number,
                 c.name AS contract_name
          FROM work_orders o
          JOIN projects p ON p.id = o.project_id
          JOIN contracts c ON c.id = p.contract_id
          WHERE o.project_id = ${projectId}`,
    );
    if (!order) throw new Error(`project ${projectId} has no work order`);
    const sites = await rowsOf<{ id: string; name: string }>(
      this.db,
      sql`SELECT id, name FROM work_order_sites
          WHERE project_id = ${projectId} AND work_order_id = ${order.id}
            AND id = ANY(${uuidArray(siteIds)})
          ORDER BY position, id`,
    );
    return {
      contractNumber: order.contract_number,
      contractName: order.contract_name,
      workOrderNumber: order.number,
      central: order.central,
      governorate: order.governorate,
      sites,
    };
  }

  async latestVersion(certificateId: string, version: number): Promise<FrozenVersion> {
    const [row] = await rowsOf<{
      version: number;
      number: number;
      header: unknown;
      scope: unknown;
      issue_date: string;
      reason: string | null;
      vat_percent: string;
      allowance_percent: string | null;
      currency: string;
      totals: unknown;
    }>(
      this.db,
      sql`SELECT version, number, header, scope, to_char(issue_date, 'YYYY-MM-DD') AS issue_date, reason,
                 vat_percent::text AS vat_percent, allowance_percent::text AS allowance_percent,
                 currency, totals
          FROM client_certificate_versions
          WHERE certificate_id = ${certificateId} AND version = ${version}`,
    );
    if (!row) throw new Error(`certificate ${certificateId} has no version ${version}`);
    const lines = await rowsOf<{
      work_order_item_id: string;
      code: string;
      description: string;
      unit: string;
      work_type: WorkType;
      quantity: string;
      added_back_cut: string;
      unit_price: string;
      line_total: string;
      client_quantity: string | null;
    }>(
      this.db,
      sql`SELECT work_order_item_id, code, description, unit, work_type, quantity::text AS quantity,
                 added_back_cut::text AS added_back_cut, unit_price::text AS unit_price,
                 line_total::text AS line_total, client_quantity::text AS client_quantity
          FROM client_certificate_lines
          WHERE certificate_id = ${certificateId} AND version = ${version}
          ORDER BY position`,
    );
    return {
      version: row.version,
      number: row.number,
      header: HeaderSchema.parse(row.header),
      scope: CertificateScopeSchema.parse(row.scope),
      issueDate: row.issue_date,
      reason: row.reason,
      vatPercent: toDecimalText(row.vat_percent),
      allowancePercent: toDecimalTextOrNull(row.allowance_percent),
      currency: row.currency,
      totals: CertificateTotalsSchema.parse(row.totals),
      lines: lines.map((line): CertificateLine => {
        const quantity = toDecimalText(line.quantity);
        const clientQuantity = toDecimalTextOrNull(line.client_quantity);
        return {
          workOrderItemId: line.work_order_item_id,
          code: line.code,
          description: line.description,
          unit: line.unit,
          workType: line.work_type,
          quantity,
          addedBackCut: toDecimalText(line.added_back_cut),
          unitPrice: toDecimalText(line.unit_price),
          lineTotal: toDecimalText(line.line_total),
          clientQuantity,
          clientCut: clientQuantity === null ? null : subtractExact(quantity, clientQuantity),
        };
      }),
    };
  }

  async draftHistory(certificateId: string): Promise<CertificateVersionEntry[]> {
    const rows = await rowsOf<{ version: number; by_name: string | null; at: Date }>(
      this.db,
      sql`SELECT (e.payload ->> 'version')::int AS version, usr.display_name AS by_name, e.at
          FROM events e LEFT JOIN users usr ON usr.id = e.actor_id
          WHERE e.entity = 'certificate' AND e.entity_id = ${certificateId}
            AND e.type IN ('certificate.created', 'certificate.draft_changed')
          ORDER BY e.id`,
    );
    return rows.map((row) => ({
      version: row.version,
      reason: null,
      byName: row.by_name ?? '',
      at: iso(row.at),
    }));
  }

  async versionHistory(certificateId: string): Promise<CertificateVersionEntry[]> {
    const rows = await rowsOf<{
      version: number;
      reason: string | null;
      by_name: string;
      created_at: Date;
    }>(
      this.db,
      sql`SELECT v.version, v.reason, usr.display_name AS by_name, v.created_at
          FROM client_certificate_versions v JOIN users usr ON usr.id = v.created_by
          WHERE v.certificate_id = ${certificateId}
          ORDER BY v.version`,
    );
    return rows.map((row) => ({
      version: row.version,
      reason: row.reason,
      byName: row.by_name,
      at: iso(row.created_at),
    }));
  }

  async insertDraft(record: CertificateRecord, userId: string): Promise<void> {
    await this.db.execute(
      sql`INSERT INTO client_certificates
            (id, project_id, work_order_id, contract_id, status, version, scope, currency,
             created_by, created_at)
          VALUES (${record.id}, ${record.projectId}, ${record.workOrderId}, ${record.contractId},
                  'draft', ${record.version}, ${JSON.stringify(record.scope)}::jsonb,
                  ${record.currency}, ${userId}, ${record.createdAt})`,
    );
  }

  async updateDraftScope(
    certificateId: string,
    scope: CertificateScope,
    version: number,
  ): Promise<void> {
    await this.db.execute(
      sql`UPDATE client_certificates SET scope = ${JSON.stringify(scope)}::jsonb, version = ${version}
          WHERE id = ${certificateId} AND status = 'draft'`,
    );
  }

  async updateDraftNumbers(
    certificateId: string,
    numbers: readonly CertificateNumberEdit[],
    version: number,
  ): Promise<void> {
    await this.db.execute(
      sql`UPDATE client_certificates
          SET numbers = ${JSON.stringify(numbers)}::jsonb, version = ${version}
          WHERE id = ${certificateId} AND status = 'draft'`,
    );
  }

  async deleteDraft(certificateId: string): Promise<void> {
    await this.db.execute(
      sql`DELETE FROM client_certificates WHERE id = ${certificateId} AND status = 'draft'`,
    );
  }

  async takeNextNumber(contractId: string): Promise<number> {
    await this.db.execute(
      sql`INSERT INTO client_certificate_counters (contract_id, last_number)
          VALUES (${contractId}, 0) ON CONFLICT (contract_id) DO NOTHING`,
    );
    const [row] = await rowsOf<{ last_number: number }>(
      this.db,
      sql`UPDATE client_certificate_counters SET last_number = last_number + 1
          WHERE contract_id = ${contractId} RETURNING last_number`,
    );
    if (!row) throw new Error('certificate counter missing');
    return row.last_number;
  }

  async insertVersion(input: Parameters<CertificateTx['insertVersion']>[0]): Promise<void> {
    const { certificate, version } = input;
    // ADR-069: the contract's current Word template of the type, when it is usable.
    const wordTemplate = (type: CertificateDocumentType): SQL =>
      sql`(SELECT t.id FROM contract_document_templates t
           WHERE t.contract_id = ${certificate.contractId} AND t.type = ${type}
             AND cardinality(t.missing) = 0
             AND t.seq = (SELECT max(seq) FROM contract_document_templates
                          WHERE contract_id = ${certificate.contractId} AND type = ${type}))`;
    await this.db.execute(
      sql`INSERT INTO client_certificate_versions
            (certificate_id, project_id, version, number, header, scope, issue_date, reason,
             vat_percent, currency, totals, created_by, created_at, invoice_template_id,
             warranty_template_id, sector_letter_template_id, handover_template_id,
             allowance_percent)
          VALUES (${certificate.id}, ${certificate.projectId}, ${version.version}, ${version.number},
                  ${JSON.stringify(version.header)}::jsonb, ${JSON.stringify(version.scope)}::jsonb, ${version.issueDate}::date,
                  ${version.reason}, ${version.vatPercent}::numeric, ${version.currency},
                  ${JSON.stringify(version.totals)}::jsonb, ${input.userId}, ${input.at},
                  -- ADR-063 part 5-A: the version keeps the contract's current usable template.
                  (SELECT t.id FROM contract_invoice_templates t
                   WHERE t.contract_id = ${certificate.contractId} AND cardinality(t.missing) = 0
                     AND t.seq = (SELECT max(seq) FROM contract_invoice_templates
                                  WHERE contract_id = ${certificate.contractId})),
                  ${wordTemplate('warranty')}, ${wordTemplate('sectorLetter')},
                  ${wordTemplate('handover')}, ${version.allowancePercent}::numeric)`,
    );
    let position = 0;
    for (const line of version.lines) {
      position += 1;
      await this.db.execute(
        sql`INSERT INTO client_certificate_lines
              (certificate_id, project_id, version, work_order_item_id, position, code,
               description, unit, work_type, quantity, added_back_cut, unit_price, line_total)
            VALUES (${certificate.id}, ${certificate.projectId}, ${version.version},
                    ${line.workOrderItemId}, ${position}, ${line.code}, ${line.description},
                    ${line.unit}, ${line.workType}, ${line.quantity}::numeric,
                    ${line.addedBackCut}::numeric, ${line.unitPrice}::numeric,
                    ${line.lineTotal}::numeric)`,
      );
    }
    for (const source of input.sources) {
      await this.db.execute(
        sql`INSERT INTO client_certificate_sources
              (certificate_id, project_id, version, update_id, line_no, work_order_item_id,
               quantity)
            VALUES (${certificate.id}, ${certificate.projectId}, ${version.version},
                    ${source.updateId}, ${source.lineNo}, ${source.workOrderItemId},
                    ${source.quantity}::numeric)`,
      );
    }
    for (const [index, material] of input.materials.entries()) {
      await this.db.execute(
        sql`INSERT INTO client_certificate_materials
              (certificate_id, project_id, version, position, material_id, material_version_no,
               name_key, name, unit, kind, quantity)
            VALUES (${certificate.id}, ${certificate.projectId}, ${version.version}, ${index + 1},
                    ${material.materialId}, ${material.versionNo}, ${material.nameKey},
                    ${material.name}, ${material.unit}, ${material.kind},
                    ${material.quantity}::numeric)`,
      );
    }
    for (const row of input.numbers) {
      await this.db.execute(
        sql`INSERT INTO client_certificate_numbers
              (certificate_id, project_id, version, feature_id, site_id, cabinet_name, kind,
               plan_code, number, code)
            VALUES (${certificate.id}, ${certificate.projectId}, ${version.version},
                    ${row.featureId}, ${row.siteId}, ${row.cabinetName}, ${row.kind},
                    ${row.planCode}, ${row.number}, ${row.code})`,
      );
    }
  }

  async markVersion(input: Parameters<CertificateTx['markVersion']>[0]): Promise<void> {
    await this.db.execute(
      sql`UPDATE client_certificates
          SET status = 'issued', number = ${input.number}, version = ${input.version},
              scope = ${JSON.stringify(input.scope)}::jsonb, issued_at = ${input.issuedAt},
              numbers = '[]'::jsonb
          WHERE id = ${input.certificateId}`,
    );
  }

  async recordClientApproval(
    input: Parameters<CertificateTx['recordClientApproval']>[0],
  ): Promise<void> {
    for (const line of input.lines) {
      await this.db.execute(
        sql`UPDATE client_certificate_lines SET client_quantity = ${line.clientQuantity}::numeric
            WHERE certificate_id = ${input.certificateId} AND version = ${input.version}
              AND work_order_item_id = ${line.workOrderItemId}`,
      );
    }
    await this.db.execute(
      sql`UPDATE client_certificates
          SET status = 'client_approved', client_approved_on = ${input.approvedOn}::date,
              client_approval_note = ${input.note}, client_approved_by = ${input.userId},
              client_approved_at = ${input.at}
          WHERE id = ${input.certificateId}`,
    );
  }

  appendEvent(event: DomainEventInput): Promise<void> {
    return this.events.append(event);
  }
}

export class DrizzleCertificateUnitOfWork implements CertificateUnitOfWork {
  constructor(
    private readonly db: Database,
    private readonly lockTimeoutMs: number,
  ) {}

  run<T>(work: (tx: CertificateTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new DrizzleCertificateTx(tx, this.lockTimeoutMs)));
  }
}
