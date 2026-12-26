import {
  EVENT_ENTITIES,
  EVENT_TYPES,
  ContractorCertificateHeaderSchema,
  ContractorCertificateScopeSchema,
  type CertificateVersionEntry,
  type ContractorCertificatePlace,
  type ContractorCertificateScope,
  type WorkType,
} from '@ftth/shared';
import { sql } from 'drizzle-orm';
import { toDecimalText, toDecimalTextOrNull } from '../../../common/decimal-text.js';
import { ROUTE_FROM_CODE, ROUTE_TO_CODE, withRouteEnds } from '../../../db/route-ends.js';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import { lockProjectForSync } from '../../../common/project-sync-lock.js';
import type { Database, DbHandle } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { cabinetKey, ELEMENT_CABINET } from '../../../db/element-cabinet.js';
import { JOIN_ELEMENT } from '../../../db/recorded-updates.js';
import { revisionElements } from '../../../db/revision-elements.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import { priceInForceSql } from '../../contractors/infrastructure/price-in-force-sql.js';
import type {
  ContractorCertificateRecord,
  ContractorCertificateTx,
  ContractorCertificateUnitOfWork,
  ContractorOptionsFacts,
  ContractorOrderContext,
  ContractorPdfRecord,
  ContractorPdfRepository,
  ContractorScopeFacts,
  FrozenContractorVersion,
} from '../application/contractor-certificate.ports.js';
import type { DrawingKind } from '../domain/certificate.js';
import {
  contractorScopeKey,
  type ContractorCandidateLine,
  type ContractorItemFacts,
  type DrawnIn,
} from '../domain/contractor-certificate.js';

interface HeaderRow {
  id: string;
  project_id: string;
  work_order_id: string;
  contract_id: string;
  contractor_id: string;
  status: ContractorCertificateRecord['status'];
  number: number | null;
  version: number;
  scope: unknown;
  currency: string;
  created_at: Date;
  issued_at: Date | null;
}

const HEADER_COLUMNS = sql`id, project_id, work_order_id, contract_id, contractor_id, status,
  number, version, scope, currency, created_at, issued_at`;

const toRecord = (row: HeaderRow): ContractorCertificateRecord => ({
  id: row.id,
  projectId: row.project_id,
  workOrderId: row.work_order_id,
  contractId: row.contract_id,
  contractorId: row.contractor_id,
  status: row.status,
  number: row.number,
  version: row.version,
  scope: ContractorCertificateScopeSchema.parse(row.scope),
  currency: row.currency,
  createdAt: new Date(row.created_at),
  issuedAt: row.issued_at === null ? null : new Date(row.issued_at),
});

const iso = (value: Date | string): string => new Date(value).toISOString();

export class DrizzleContractorCertificateTx implements ContractorCertificateTx {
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

  async context(projectId: string): Promise<ContractorOrderContext | null> {
    const [row] = await rowsOf<{
      work_order_id: string;
      contract_id: string;
      currency: string;
      contract_number: string;
      contract_name: string | null;
      work_order_number: string;
      central: string | null;
      governorate: string | null;
    }>(
      this.db,
      sql`SELECT o.id AS work_order_id, c.id AS contract_id, c.currency,
                 c.number AS contract_number, c.name AS contract_name,
                 o.number AS work_order_number, o.central, o.governorate
          FROM work_orders o
          JOIN projects p ON p.id = o.project_id
          JOIN contracts c ON c.id = p.contract_id
          WHERE o.project_id = ${projectId}`,
    );
    if (!row) return null;
    const contractors = await rowsOf<{ id: string; name: string }>(
      this.db,
      sql`SELECT k.id, k.name FROM contractor_registrations r
          JOIN contractors k ON k.id = r.contractor_id
          WHERE r.project_id = ${projectId} AND r.work_order_id = ${row.work_order_id}
          ORDER BY k.name, k.id`,
    );
    return {
      workOrderId: row.work_order_id,
      contractId: row.contract_id,
      currency: row.currency,
      contractNumber: row.contract_number,
      contractName: row.contract_name,
      workOrderNumber: row.work_order_number,
      central: row.central,
      governorate: row.governorate,
      contractors,
    };
  }

  async find(
    projectId: string,
    certificateId: string,
    lock: boolean,
  ): Promise<ContractorCertificateRecord | null> {
    const [row] = await rowsOf<HeaderRow>(
      this.db,
      sql`SELECT ${HEADER_COLUMNS} FROM contractor_certificates
          WHERE project_id = ${projectId} AND id = ${certificateId}
          ${lock ? sql`FOR UPDATE` : sql``}`,
    );
    return row ? toRecord(row) : null;
  }

  async list(projectId: string): Promise<ContractorCertificateRecord[]> {
    const rows = await rowsOf<HeaderRow>(
      this.db,
      sql`SELECT ${HEADER_COLUMNS} FROM contractor_certificates
          WHERE project_id = ${projectId}
          ORDER BY contractor_id, number NULLS LAST, created_at, id`,
    );
    return rows.map(toRecord);
  }

  async listIssuedOf(contractorId: string): Promise<ContractorCertificateRecord[]> {
    const rows = await rowsOf<HeaderRow>(
      this.db,
      sql`SELECT ${HEADER_COLUMNS} FROM contractor_certificates
          WHERE contractor_id = ${contractorId} AND status = 'issued'
          ORDER BY issued_at DESC, number DESC, id`,
    );
    return rows.map(toRecord);
  }

  async findIssuedOf(
    contractorId: string,
    certificateId: string,
  ): Promise<ContractorCertificateRecord | null> {
    const [row] = await rowsOf<HeaderRow>(
      this.db,
      sql`SELECT ${HEADER_COLUMNS} FROM contractor_certificates
          WHERE contractor_id = ${contractorId} AND id = ${certificateId} AND status = 'issued'`,
    );
    return row ? toRecord(row) : null;
  }

  /** His approved work lines on the sites with what is still open, in a stable order. */
  private async candidateLines(
    projectId: string,
    workOrderId: string,
    contractorId: string,
    siteIds: readonly string[],
    excludeCertificateId: string | null,
  ): Promise<ContractorCandidateLine[]> {
    if (siteIds.length === 0) return [];
    const rows = await rowsOf<{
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
      unit_price: string;
      scope: string | null;
      supervisor_id: string;
      supervisor_name: string;
    }>(
      this.db,
      sql`SELECT ls.update_id, ls.line_no, ls.work_order_item_id, u.work_type, d.site_id,
                 d.id AS drawing_id, d.drawing_kind, u.drawing_id AS planning_drawing_id,
                 u.feature_id, df.feature_type, df.code AS feature_code,
                 ${ELEMENT_CABINET} AS cabinet_key,
                 (ls.quantity - COALESCE(t.taken, 0))::text AS open,
                 price.unit_price::text AS unit_price, cl.scope,
                 usr.id AS supervisor_id, usr.display_name AS supervisor_name
          FROM contractor_registrations reg
          JOIN contractor_lines cl
            ON cl.project_id = reg.project_id AND cl.registration_id = reg.id
          JOIN execution_line_state ls
            ON ls.project_id = cl.project_id AND ls.contractor_line_id = cl.id
          JOIN execution_updates u ON u.project_id = ls.project_id AND u.id = ls.update_id
          JOIN users usr ON usr.id = u.user_id
          JOIN design_revisions r ON r.project_id = u.project_id AND r.id = u.design_revision_id
          JOIN site_drawings d
            ON d.project_id = u.project_id AND d.id = COALESCE(u.drawing_id, r.drawing_id)
          ${JOIN_ELEMENT}
          LEFT JOIN LATERAL (
            SELECT sum(s.quantity) AS taken FROM contractor_certificate_sources_in_force s
            WHERE s.update_id = ls.update_id AND s.line_no = ls.line_no
              AND (${excludeCertificateId}::uuid IS NULL
                   OR s.certificate_id <> ${excludeCertificateId}::uuid)) t ON true
          CROSS JOIN LATERAL ${priceInForceSql(sql`cl.id`, sql`u.work_date`)} price
          WHERE reg.project_id = ${projectId} AND reg.work_order_id = ${workOrderId}
            AND reg.contractor_id = ${contractorId}
            AND ls.role = 'work' AND ls.status = 'approved'
            AND d.site_id = ANY(${uuidArray(siteIds)})
            AND ls.quantity - COALESCE(t.taken, 0) > 0
          ORDER BY u.work_date, u.received_at, u.id, ls.line_no`,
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
      unitPrice: toDecimalText(row.unit_price),
      scope: row.scope,
      supervisorId: row.supervisor_id,
      supervisorName: row.supervisor_name,
    }));
  }

  private async items(projectId: string, workOrderId: string): Promise<ContractorItemFacts[]> {
    const rows = await rowsOf<{
      id: string;
      line_no: number;
      code: string;
      description: string;
      unit: string;
      work_type: WorkType | null;
    }>(
      this.db,
      sql`SELECT i.id, i.line_no, i.code, i.description, i.unit,
                 COALESCE(i.work_type, ci.work_type) AS work_type
          FROM work_order_items i
          LEFT JOIN contract_items ci ON ci.id = i.contract_item_id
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
    }));
  }

  private sites(projectId: string, workOrderId: string): Promise<{ id: string; name: string }[]> {
    return rowsOf<{ id: string; name: string }>(
      this.db,
      sql`SELECT id, name FROM work_order_sites
          WHERE project_id = ${projectId} AND work_order_id = ${workOrderId}
          ORDER BY position, id`,
    );
  }

  /**
   * Cabinets drawn in any published revision of the sites' drawings (by code or reading name), as
   * the client certificate matches them; the drawing kind tells where each one is drawn.
   */
  private cabinetsDrawn(projectId: string, siteIds: readonly string[]) {
    return rowsOf<{ site_id: string; key: string; drawing_id: string; drawing_kind: DrawingKind }>(
      this.db,
      sql`SELECT DISTINCT d.site_id, k.key, d.id AS drawing_id, d.drawing_kind
          FROM revision_elements df
          JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
          JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
          CROSS JOIN LATERAL (VALUES (${cabinetKey(sql`df.code`)}),
                                     (${cabinetKey(sql`df.attrs -> 'reading' ->> 'name'`)})) k(key)
          WHERE df.project_id = ${projectId} AND df.feature_type = 'cabinet'
            AND r.status = 'published' AND d.site_id = ANY(${uuidArray(siteIds)})
            AND k.key IS NOT NULL`,
    );
  }

  /** Features of the sites' General drawings (published revisions); `ids` null = all of them. */
  private elementsDrawn(
    projectId: string,
    siteIds: readonly string[],
    ids: readonly string[] | null,
  ) {
    return rowsOf<{ feature_id: string; site_id: string; drawing_id: string }>(
      this.db,
      sql`SELECT DISTINCT df.feature_id, d.site_id, d.id AS drawing_id
          FROM revision_elements df
          JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
          JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
          WHERE df.project_id = ${projectId} AND r.status = 'published'
            AND d.drawing_kind = 'general' AND d.site_id = ANY(${uuidArray(siteIds)})
            ${ids === null ? sql`` : sql`AND df.feature_id = ANY(${uuidArray(ids)})`}`,
    );
  }

  private static drawnIn(
    cabinets: Awaited<ReturnType<DrizzleContractorCertificateTx['cabinetsDrawn']>>,
    elements: Awaited<ReturnType<DrizzleContractorCertificateTx['elementsDrawn']>>,
  ): DrawnIn {
    return {
      // A cabinet pick is a Secondary cabinet: its symbol on the General does not cover that one.
      cabinets: cabinets
        .filter((row) => row.drawing_kind === 'secondary')
        .map((row) => ({ siteId: row.site_id, key: row.key, drawingId: row.drawing_id })),
      elements: elements.map((row) => ({ featureId: row.feature_id, drawingId: row.drawing_id })),
    };
  }

  async scopeFacts(
    input: Parameters<ContractorCertificateTx['scopeFacts']>[0],
  ): Promise<ContractorScopeFacts> {
    const { projectId, workOrderId, scope } = input;
    const sites = await this.sites(projectId, workOrderId);
    const ownSites = new Set(sites.map((site) => site.id));
    const siteIds = scope.siteIds.filter((id) => ownSites.has(id));
    const cabinets = await this.cabinetsDrawn(projectId, siteIds);
    const elements =
      scope.mainElementFeatureIds.length === 0
        ? []
        : await this.elementsDrawn(projectId, siteIds, scope.mainElementFeatureIds);
    const cabinetKeysBySite = new Map<string, Set<string>>();
    for (const row of cabinets) {
      const keys = cabinetKeysBySite.get(row.site_id) ?? new Set<string>();
      keys.add(row.key);
      cabinetKeysBySite.set(row.site_id, keys);
    }
    const generalSitesByFeature = new Map<string, string[]>();
    for (const row of elements) {
      generalSitesByFeature.set(row.feature_id, [
        ...(generalSitesByFeature.get(row.feature_id) ?? []),
        row.site_id,
      ]);
    }
    return {
      targets: { siteIds: ownSites, cabinetKeysBySite, generalSitesByFeature },
      sites,
      drawn: DrizzleContractorCertificateTx.drawnIn(cabinets, elements),
      lines: await this.candidateLines(
        projectId,
        workOrderId,
        input.contractorId,
        siteIds,
        input.excludeCertificateId,
      ),
      items: await this.items(projectId, workOrderId),
    };
  }

  async optionsFacts(
    projectId: string,
    workOrderId: string,
    contractorId: string | null,
  ): Promise<ContractorOptionsFacts> {
    const sites = await this.sites(projectId, workOrderId);
    const siteIds = sites.map((site) => site.id);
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
    const drawn =
      contractorId === null
        ? { cabinets: [], elements: [] }
        : DrizzleContractorCertificateTx.drawnIn(
            await this.cabinetsDrawn(projectId, siteIds),
            await this.elementsDrawn(projectId, siteIds, null),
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
      drawn,
      lines:
        contractorId === null
          ? []
          : await this.candidateLines(projectId, workOrderId, contractorId, siteIds, null),
    };
  }

  async frozenVersion(certificateId: string, version: number): Promise<FrozenContractorVersion> {
    const [row] = await rowsOf<{
      version: number;
      number: number;
      scope: unknown;
      header: unknown;
      issue_date: string;
      reason: string | null;
      currency: string;
      total: string;
    }>(
      this.db,
      sql`SELECT version, number, scope, header, to_char(issue_date, 'YYYY-MM-DD') AS issue_date,
                 reason, currency, total::text AS total
          FROM contractor_certificate_versions
          WHERE certificate_id = ${certificateId} AND version = ${version}`,
    );
    if (!row) throw new Error(`contractor certificate ${certificateId} has no version ${version}`);
    interface LineRow {
      work_order_item_id: string;
      code: string;
      description: string;
      scope: string | null;
      unit: string;
      work_type: WorkType;
      quantity: string;
      unit_price: string;
      line_total: string;
    }
    const lines = await rowsOf<LineRow>(
      this.db,
      sql`SELECT work_order_item_id, code, description, scope, unit, work_type,
                 quantity::text AS quantity, unit_price::text AS unit_price,
                 line_total::text AS line_total
          FROM contractor_certificate_lines
          WHERE certificate_id = ${certificateId} AND version = ${version}
          ORDER BY position`,
    );
    const detail = await rowsOf<
      LineRow & {
        place: ContractorCertificatePlace;
        site_id: string;
        site_name: string;
        cabinet_name: string | null;
        supervisor_id: string;
        supervisor_name: string;
      }
    >(
      this.db,
      sql`SELECT d.work_order_item_id, l.code, l.description, l.scope, l.unit, l.work_type,
                 d.quantity::text AS quantity, d.unit_price::text AS unit_price,
                 d.line_total::text AS line_total, d.place, d.site_id, d.site_name, d.cabinet_name,
                 d.supervisor_id, d.supervisor_name
          FROM contractor_certificate_details d
          JOIN contractor_certificate_lines l
            ON l.certificate_id = d.certificate_id AND l.version = d.version
           AND l.work_order_item_id = d.work_order_item_id AND l.scope_key = d.scope_key
           AND l.unit_price = d.unit_price
          WHERE d.certificate_id = ${certificateId} AND d.version = ${version}
          ORDER BY d.position`,
    );
    const toLine = (line: LineRow) => ({
      workOrderItemId: line.work_order_item_id,
      code: line.code,
      description: line.description,
      scope: line.scope,
      unit: line.unit,
      workType: line.work_type,
      quantity: toDecimalText(line.quantity),
      unitPrice: toDecimalText(line.unit_price),
      lineTotal: toDecimalText(line.line_total),
    });
    return {
      version: row.version,
      number: row.number,
      scope: ContractorCertificateScopeSchema.parse(row.scope),
      issueDate: row.issue_date,
      reason: row.reason,
      currency: row.currency,
      header: ContractorCertificateHeaderSchema.parse(row.header),
      lines: lines.map(toLine),
      detail: detail.map((line) => ({
        ...toLine(line),
        place: line.place,
        siteId: line.site_id,
        siteName: line.site_name,
        cabinetName: line.cabinet_name,
        supervisorId: line.supervisor_id,
        supervisorName: line.supervisor_name,
      })),
      total: toDecimalText(row.total),
    };
  }

  async draftHistory(certificateId: string): Promise<CertificateVersionEntry[]> {
    const rows = await rowsOf<{ version: number; by_name: string | null; at: Date }>(
      this.db,
      sql`SELECT (e.payload ->> 'version')::int AS version, usr.display_name AS by_name, e.at
          FROM events e LEFT JOIN users usr ON usr.id = e.actor_id
          WHERE e.entity = 'contractor_certificate' AND e.entity_id = ${certificateId}
            AND e.type IN ('contractor_certificate.created', 'contractor_certificate.draft_changed')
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
          FROM contractor_certificate_versions v JOIN users usr ON usr.id = v.created_by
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

  async insertDraft(record: ContractorCertificateRecord, userId: string): Promise<void> {
    await this.db.execute(
      sql`INSERT INTO contractor_certificates
            (id, project_id, work_order_id, contract_id, contractor_id, status, version, scope,
             currency, created_by, created_at)
          VALUES (${record.id}, ${record.projectId}, ${record.workOrderId}, ${record.contractId},
                  ${record.contractorId}, 'draft', ${record.version},
                  ${JSON.stringify(record.scope)}::jsonb, ${record.currency}, ${userId},
                  ${record.createdAt})`,
    );
  }

  async updateDraftScope(
    certificateId: string,
    scope: ContractorCertificateScope,
    version: number,
  ): Promise<void> {
    await this.db.execute(
      sql`UPDATE contractor_certificates
          SET scope = ${JSON.stringify(scope)}::jsonb, version = ${version}
          WHERE id = ${certificateId} AND status = 'draft'`,
    );
  }

  async deleteDraft(certificateId: string): Promise<void> {
    await this.db.execute(
      sql`DELETE FROM contractor_certificates WHERE id = ${certificateId} AND status = 'draft'`,
    );
  }

  async takeNextNumber(contractId: string, contractorId: string): Promise<number> {
    await this.db.execute(
      sql`INSERT INTO contractor_certificate_counters (contract_id, contractor_id, last_number)
          VALUES (${contractId}, ${contractorId}, 0)
          ON CONFLICT (contract_id, contractor_id) DO NOTHING`,
    );
    const [row] = await rowsOf<{ last_number: number }>(
      this.db,
      sql`UPDATE contractor_certificate_counters SET last_number = last_number + 1
          WHERE contract_id = ${contractId} AND contractor_id = ${contractorId}
          RETURNING last_number`,
    );
    if (!row) throw new Error('contractor certificate counter missing');
    return row.last_number;
  }

  async insertVersion(
    input: Parameters<ContractorCertificateTx['insertVersion']>[0],
  ): Promise<void> {
    const { certificate, version } = input;
    await this.db.execute(
      sql`INSERT INTO contractor_certificate_versions
            (certificate_id, project_id, version, number, scope, header, issue_date, reason,
             currency, total, created_by, created_at)
          VALUES (${certificate.id}, ${certificate.projectId}, ${version.version},
                  ${version.number}, ${JSON.stringify(version.scope)}::jsonb,
                  ${JSON.stringify(version.header)}::jsonb, ${version.issueDate}::date,
                  ${version.reason}, ${version.currency}, ${version.total}::numeric,
                  ${input.userId}, ${input.at})`,
    );
    for (const [index, line] of version.lines.entries()) {
      await this.db.execute(
        sql`INSERT INTO contractor_certificate_lines
              (certificate_id, project_id, version, position, work_order_item_id, code,
               description, scope, scope_key, unit, work_type, quantity, unit_price, line_total)
            VALUES (${certificate.id}, ${certificate.projectId}, ${version.version}, ${index + 1},
                    ${line.workOrderItemId}, ${line.code}, ${line.description}, ${line.scope},
                    ${contractorScopeKey(line.scope)}, ${line.unit}, ${line.workType},
                    ${line.quantity}::numeric, ${line.unitPrice}::numeric,
                    ${line.lineTotal}::numeric)`,
      );
    }
    for (const [index, row] of version.detail.entries()) {
      await this.db.execute(
        sql`INSERT INTO contractor_certificate_details
              (certificate_id, project_id, version, position, place, site_id, site_name,
               cabinet_name, work_order_item_id, scope_key, unit_price, supervisor_id,
               supervisor_name, quantity, line_total)
            VALUES (${certificate.id}, ${certificate.projectId}, ${version.version}, ${index + 1},
                    ${row.place}, ${row.siteId}, ${row.siteName}, ${row.cabinetName},
                    ${row.workOrderItemId}, ${contractorScopeKey(row.scope)},
                    ${row.unitPrice}::numeric, ${row.supervisorId}, ${row.supervisorName},
                    ${row.quantity}::numeric, ${row.lineTotal}::numeric)`,
      );
    }
    for (const source of input.sources) {
      await this.db.execute(
        sql`INSERT INTO contractor_certificate_sources
              (certificate_id, project_id, version, update_id, line_no, work_order_item_id,
               scope_key, quantity, unit_price)
            VALUES (${certificate.id}, ${certificate.projectId}, ${version.version},
                    ${source.updateId}, ${source.lineNo}, ${source.workOrderItemId},
                    ${contractorScopeKey(source.scope)},
                    ${source.quantity}::numeric, ${source.unitPrice}::numeric)`,
      );
    }
  }

  async markVersion(input: Parameters<ContractorCertificateTx['markVersion']>[0]): Promise<void> {
    await this.db.execute(
      sql`UPDATE contractor_certificates
          SET status = 'issued', number = ${input.number}, version = ${input.version},
              scope = ${JSON.stringify(input.scope)}::jsonb, issued_at = ${input.issuedAt}
          WHERE id = ${input.certificateId}`,
    );
  }

  appendEvent(event: DomainEventInput): Promise<void> {
    return this.events.append(event);
  }
}

export class DrizzleContractorCertificateUnitOfWork implements ContractorCertificateUnitOfWork {
  constructor(
    private readonly db: Database,
    private readonly lockTimeoutMs: number,
  ) {}

  run<T>(work: (tx: ContractorCertificateTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work(new DrizzleContractorCertificateTx(tx, this.lockTimeoutMs)),
    );
  }
}

export class DrizzleContractorPdfRepository implements ContractorPdfRepository {
  constructor(private readonly db: Database) {}

  async find(certificateId: string, version: number): Promise<ContractorPdfRecord | null> {
    const [row] = await rowsOf<{
      storage_key: string;
      size_bytes: string | number;
      sha256: string;
      created_by: string | null;
      created_at: Date;
    }>(
      this.db,
      sql`SELECT storage_key, size_bytes, sha256, created_by, created_at FROM contractor_certificate_pdfs
          WHERE certificate_id = ${certificateId} AND version = ${version}`,
    );
    if (!row) return null;
    return {
      certificateId,
      version,
      storageKey: row.storage_key,
      sizeBytes: Number(row.size_bytes),
      sha256: row.sha256,
      createdById: row.created_by,
      createdAt: new Date(row.created_at),
    };
  }

  insert(
    record: ContractorPdfRecord,
    context: { projectId: string; number: number },
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const rows = await rowsOf(
        tx,
        sql`INSERT INTO contractor_certificate_pdfs
              (certificate_id, version, storage_key, size_bytes, sha256, created_by, created_at)
            VALUES (${record.certificateId}, ${record.version}, ${record.storageKey},
                    ${record.sizeBytes}, ${record.sha256}, ${record.createdById},
                    ${record.createdAt})
            ON CONFLICT (certificate_id, version) DO NOTHING
            RETURNING version`,
      );
      if (rows.length === 0) return false;
      await new DrizzleEventLog(tx).append({
        projectId: context.projectId,
        entity: EVENT_ENTITIES.contractorCertificate,
        entityId: record.certificateId,
        type: EVENT_TYPES.contractorCertificatePdfFrozen,
        actorId: record.createdById,
        payload: {
          number: context.number,
          version: record.version,
          sizeBytes: record.sizeBytes,
          sha256: record.sha256,
        },
      });
      return true;
    });
  }
}
