import {
  coreRangeOfLine,
  drawingLayersOf,
  scopeKeyOf,
  type AsBuiltEdit,
  type AsBuiltGeometry,
  type DrawingLayer,
  type DrawingStateSource,
  type LinePerformer,
  type MappingRule,
  type OpResult,
  type ProjectXY,
} from '@ftth/shared';
import { toDecimalTextOrNull } from '../../../common/decimal-text.js';
import type { ApprovedVersions } from '../../asbuilt/domain/review.js';
import { approvedVersionsOf } from '../../asbuilt/infrastructure/asbuilt-sql.js';
import { DrizzleDrawingStateQueries } from '../../asbuilt/infrastructure/drizzle-drawing-state.queries.js';
import { lockProjectForSync } from '../../../common/project-sync-lock.js';
import { sql, type SQL } from 'drizzle-orm';
import { DrizzleLineReviewTx } from './drizzle-line-review.repository.js';
import { DrizzleLineMaterialsStore } from '../../materials/infrastructure/drizzle-line-materials.store.js';
import { DrizzleContractItemGroups } from '../../work-orders/infrastructure/drizzle-contract-item-groups.js';
import type { Database, DbHandle } from '../../../db/db.module.js';
import { cabinetTakenByOtherDrawing } from './cabinet-drawings.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type {
  ContractorLineFacts,
  ExecutionScope,
  ExecutionTx,
  ExecutionUnitOfWork,
  FeatureInRevision,
  ItemFacts,
  LatestRevision,
  NewAsBuiltEdit,
  NewElementState,
  NewGpsProposal,
  NewUpdate,
  PlanningDrawing,
  ProposalTarget,
  StoredOperation,
} from '../application/ports.js';

export { rowsOf, uuidArray };

/**
 * True for elements of a revision whose drawing belongs to one of the caller's sites (ADR-054):
 * revision -> `drawing_id` -> `site_drawings.site_id`. A drawing without a site (NULL) is never in
 * a site scope. ADR-097: an element added in the As-Built (not rejected) is of the drawing it was
 * added on.
 */
export function siteCondition(
  projectId: string,
  revisionColumn: SQL,
  featureColumn: SQL,
  scope: ExecutionScope,
): SQL {
  if (scope.kind === 'project') return sql`true`;
  if (scope.siteIds.length === 0) return sql`false`;
  return sql`EXISTS (
    SELECT 1 FROM design_revisions sr
    JOIN site_drawings sd ON sd.project_id = sr.project_id AND sd.id = sr.drawing_id
    WHERE sr.project_id = ${projectId} AND sr.id = ${revisionColumn}
      AND sd.site_id = ANY(${uuidArray(scope.siteIds)})
      AND (EXISTS (
          SELECT 1 FROM design_features sdf
          WHERE sdf.revision_id = sr.id AND sdf.feature_id = ${featureColumn})
        OR EXISTS (
          SELECT 1 FROM asbuilt_edits sa
          JOIN design_revisions ar ON ar.project_id = sa.project_id AND ar.id = sa.design_revision_id
          WHERE sa.project_id = sr.project_id AND sa.feature_id = ${featureColumn}
            AND sa.kind IN ('add_route', 'add_symbol') AND sa.status <> 'rejected'
            AND ar.drawing_id = sr.drawing_id)))`;
}

/** text[] of enum constants (no commas by construction); empty list → '{}'. */
function enumArray(values: readonly string[]): SQL {
  return sql`string_to_array(${values.join(',')}, ',')::text[]`;
}

export class DrizzleExecutionTx implements ExecutionTx {
  readonly materials: DrizzleLineMaterialsStore;
  readonly lineReview: DrizzleLineReviewTx;
  private readonly events: DrizzleEventLog;
  private readonly groups: DrizzleContractItemGroups;

  constructor(
    private readonly db: DbHandle,
    private readonly lockTimeoutMs: number,
  ) {
    this.events = new DrizzleEventLog(db);
    this.groups = DrizzleContractItemGroups.perRequest(db);
    this.materials = new DrizzleLineMaterialsStore(db, this.groups);
    this.lineReview = new DrizzleLineReviewTx(db, lockTimeoutMs);
  }

  async lockProject(projectId: string): Promise<void> {
    await lockProjectForSync(this.db, projectId, this.lockTimeoutMs);
  }

  async findOperation(clientOpId: string): Promise<StoredOperation | null> {
    const [row] = await rowsOf<{
      project_id: string;
      user_id: string;
      device_id: string;
      payload_sha256: string;
      result: OpResult;
    }>(
      this.db,
      sql`SELECT project_id, user_id, device_id, payload_sha256, result
          FROM sync_operations WHERE client_op_id = ${clientOpId}`,
    );
    return row
      ? {
          projectId: row.project_id,
          userId: row.user_id,
          deviceId: row.device_id,
          payloadSha256: row.payload_sha256,
          result: row.result,
        }
      : null;
  }

  async insertOperation(input: {
    clientOpId: string;
    projectId: string;
    userId: string;
    deviceId: string;
    kind: string;
    payloadSha256: string;
    result: OpResult;
    receivedAt: Date;
  }): Promise<void> {
    await this.db.execute(sql`
      INSERT INTO sync_operations
        (client_op_id, project_id, user_id, device_id, kind, payload_sha256, result, received_at)
      VALUES (${input.clientOpId}, ${input.projectId}, ${input.userId}, ${input.deviceId},
              ${input.kind}, ${input.payloadSha256}, ${JSON.stringify(input.result)}::jsonb,
              ${input.receivedAt.toISOString()})`);
  }

  async featureExists(projectId: string, featureId: string): Promise<boolean> {
    const rows = await rowsOf(
      this.db,
      // A new element that was rejected is no element of the project any more.
      sql`SELECT 1 FROM features f
          WHERE f.project_id = ${projectId} AND f.id = ${featureId}
            AND (f.origin = 'design' OR NOT EXISTS (
              SELECT 1 FROM asbuilt_edits e
              WHERE e.project_id = f.project_id AND e.feature_id = f.id
                AND e.kind IN ('add_route', 'add_symbol') AND e.status = 'rejected'))`,
    );
    return rows.length > 0;
  }

  async featureInPublishedRevision(
    projectId: string,
    revisionId: string,
    featureId: string,
  ): Promise<FeatureInRevision | null> {
    const [row] = await rowsOf<{
      feature_type: FeatureInRevision['featureType'];
      published_at: Date;
      cancelled: boolean;
    }>(
      this.db,
      sql`SELECT df.feature_type, r.published_at, df.cancelled
          FROM revision_elements df
          JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
          WHERE df.project_id = ${projectId} AND df.revision_id = ${revisionId}
            AND df.feature_id = ${featureId} AND r.status = 'published'`,
    );
    return row
      ? {
          featureType: row.feature_type,
          revisionPublishedAt: new Date(row.published_at),
          cancelled: row.cancelled,
        }
      : null;
  }

  async cabinetTakenByOtherDrawing(
    projectId: string,
    revisionId: string,
    featureId: string,
  ): Promise<boolean> {
    return cabinetTakenByOtherDrawing(this.db, projectId, revisionId, featureId);
  }

  async featureInScope(
    projectId: string,
    revisionId: string,
    featureId: string,
    scope: ExecutionScope,
  ): Promise<boolean> {
    const [row] = await rowsOf<{ ok: boolean }>(
      this.db,
      sql`SELECT ${siteCondition(projectId, sql`${revisionId}::uuid`, sql`${featureId}::uuid`, scope)} AS ok`,
    );
    return row?.ok === true;
  }

  async latestPublishedRevision(
    projectId: string,
    ofRevisionId?: string,
  ): Promise<LatestRevision | null> {
    return latestPublished(this.db, projectId, { ofRevisionId });
  }

  async featureInRevision(
    projectId: string,
    revisionId: string,
    featureId: string,
  ): Promise<boolean> {
    const rows = await rowsOf(
      this.db,
      sql`SELECT 1 FROM revision_elements
          WHERE project_id = ${projectId} AND revision_id = ${revisionId} AND feature_id = ${featureId}`,
    );
    return rows.length > 0;
  }

  async findItems(
    projectId: string,
    itemIds: readonly string[],
    scope: ExecutionScope,
  ): Promise<ItemFacts[]> {
    // ADR-056 security review M1: like the catalog (ADR-054), a supervisor records only on lines of
    // the work orders his sites belong to; a line of another work order is ITEM_NOT_FOUND.
    if (scope.kind === 'sites' && scope.siteIds.length === 0) return [];
    const inScope =
      scope.kind === 'project'
        ? sql`true`
        : sql`work_order_id IN (SELECT s.work_order_id FROM work_order_sites s
                              WHERE s.project_id = ${projectId} AND s.id = ANY(${uuidArray(scope.siteIds)}))`;
    const rows = await rowsOf<{
      id: string;
      work_type: ItemFacts['workType'];
      unit: string;
      description: string;
      contract_item_id: string | null;
      scopes: { scope: string; scopeKey: string }[];
    }>(
      this.db,
      // ADR-083: the scopes its contractor lines split it into, one per key (first written).
      sql`SELECT i.id, i.work_type, i.unit, i.description, i.contract_item_id,
                 COALESCE((
                   SELECT json_agg(json_build_object('scope', s.scope, 'scopeKey', s.scope_key)
                                   ORDER BY s.scope_key)
                   FROM (SELECT DISTINCT ON (cl.scope_key) cl.scope, cl.scope_key
                         FROM contractor_lines cl
                         WHERE cl.project_id = i.project_id AND cl.work_order_item_id = i.id
                           AND cl.scope_key IS NOT NULL
                         ORDER BY cl.scope_key, cl.created_at, cl.id) s), '[]') AS scopes
          FROM work_order_items i
          WHERE i.project_id = ${projectId} AND i.id = ANY(${uuidArray(itemIds)}) AND ${inScope}`,
    );
    // ADR-056: the effective ADR-048 group of the contract line decides who takes dimensions.
    const groups = await this.groups.groupsOf(
      rows.flatMap((row) => (row.contract_item_id === null ? [] : [row.contract_item_id])),
    );
    return rows.map((row) => {
      const group =
        row.contract_item_id === null ? null : (groups.get(row.contract_item_id) ?? null);
      return {
        id: row.id,
        workType: row.work_type,
        unit: row.unit,
        group,
        scopes: row.scopes,
        cores: coreRangeOfLine({ description: row.description, group }),
      };
    });
  }

  async lockContractorLines(
    projectId: string,
    ids: readonly string[],
  ): Promise<ContractorLineFacts[]> {
    // Lock in id order so two pushes taking several lines cannot deadlock.
    const locked = await rowsOf<{
      id: string;
      work_order_item_id: string;
      quantity: string;
      registered_on: string;
      scope: string | null;
    }>(
      this.db,
      sql`SELECT cl.id, cl.work_order_item_id, cl.quantity::text AS quantity,
                 to_char(r.registered_on, 'YYYY-MM-DD') AS registered_on, cl.scope
          FROM contractor_lines cl
          JOIN contractor_registrations r ON r.id = cl.registration_id
          WHERE cl.project_id = ${projectId} AND cl.id = ANY(${uuidArray(ids)})
          ORDER BY cl.id FOR UPDATE OF cl`,
    );
    if (locked.length === 0) return [];
    const recorded = await rowsOf<{ contractor_line_id: string; recorded: string }>(
      this.db,
      sql`SELECT l.contractor_line_id, sum(l.quantity)::text AS recorded
          FROM execution_line_state l
          WHERE l.project_id = ${projectId} AND l.contractor_line_id = ANY(${uuidArray(ids)})
            AND l.status <> 'rejected'
          GROUP BY l.contractor_line_id`,
    );
    const recordedOf = new Map(recorded.map((row) => [row.contractor_line_id, row.recorded]));
    return locked.map((row) => ({
      id: row.id,
      workOrderItemId: row.work_order_item_id,
      quantity: row.quantity,
      recordedQuantity: recordedOf.get(row.id) ?? '0',
      registeredOn: row.registered_on,
      scope: row.scope,
    }));
  }

  async wouldOverrun(
    projectId: string,
    lines: readonly {
      workOrderItemId: string;
      quantity: string;
      performer?: LinePerformer | null;
    }[],
  ): Promise<boolean> {
    // Exact numeric arithmetic in PostgreSQL; quantities never pass through a float.
    const incoming = sql.join(
      lines.map((line) => {
        const performer = line.performer ?? null;
        const contractorLineId =
          performer?.kind === 'contractor' ? performer.contractorLineId : null;
        const ownScopeKey = performer?.kind === 'self' ? scopeKeyOf(performer.scope) : null;
        return sql`(${line.workOrderItemId}::uuid, ${line.quantity}::numeric,
                    ${contractorLineId}::uuid, ${ownScopeKey}::text)`;
      }),
      sql`, `,
    );
    // ADR-083: on a line split by scope (its contractor lines carry scopes) each part is compared
    // with the work-order quantity on its own; any other line as a whole.
    const [row] = await rowsOf<{ overrun: boolean }>(
      this.db,
      sql`WITH incoming(item_id, qty, contractor_line_id, own_scope_key) AS (VALUES ${incoming}),
               split AS (SELECT DISTINCT cl.work_order_item_id FROM contractor_lines cl
                         WHERE cl.project_id = ${projectId} AND cl.scope_key IS NOT NULL
                           AND cl.work_order_item_id IN (SELECT item_id FROM incoming)),
               adding AS (
                 SELECT n.item_id,
                        CASE WHEN n.item_id IN (SELECT work_order_item_id FROM split)
                             THEN COALESCE(cl.scope_key, n.own_scope_key) END AS part,
                        sum(n.qty) AS qty
                 FROM incoming n
                 LEFT JOIN contractor_lines cl
                   ON cl.project_id = ${projectId} AND cl.id = n.contractor_line_id
                 GROUP BY 1, 2)
          SELECT EXISTS (
            SELECT 1 FROM adding a
            JOIN work_order_items i ON i.project_id = ${projectId} AND i.id = a.item_id
            WHERE a.qty + COALESCE((
              SELECT sum(l.quantity) FROM execution_line_state l
              LEFT JOIN contractor_lines lc
                ON lc.project_id = l.project_id AND lc.id = l.contractor_line_id
              WHERE l.project_id = ${projectId} AND l.work_order_item_id = a.item_id
                AND l.status <> 'rejected'
                AND (a.part IS NULL OR COALESCE(lc.scope_key, l.own_scope_key) = a.part)), 0)
              > i.quantity
          ) AS overrun`,
    );
    return row?.overrun === true;
  }

  async gpsDistanceM(
    projectId: string,
    revisionId: string,
    featureId: string,
    gps: { lon: number; lat: number },
  ): Promise<number> {
    const [row] = await rowsOf<{ d: string }>(
      this.db,
      sql`SELECT round(ST_Distance(
                ST_Transform(ST_SetSRID(ST_MakePoint(${gps.lon}, ${gps.lat}), 4326), ST_SRID(df.geom)),
                df.geom)::numeric, 3)::text AS d
          FROM revision_elements df
          WHERE df.project_id = ${projectId} AND df.revision_id = ${revisionId}
            AND df.feature_id = ${featureId}`,
    );
    if (!row) throw new Error('feature disappeared inside the transaction');
    return Number(row.d);
  }

  async anyPhotoExists(photoIds: readonly string[]): Promise<boolean> {
    const rows = await rowsOf(
      this.db,
      sql`SELECT 1 FROM execution_photos WHERE id = ANY(${uuidArray(photoIds)}) LIMIT 1`,
    );
    return rows.length > 0;
  }

  async planningDrawing(projectId: string, drawingId: string): Promise<PlanningDrawing | null> {
    const [row] = await rowsOf<{ id: string; site_id: string | null }>(
      this.db,
      sql`SELECT d.id, d.site_id FROM site_drawings d
          WHERE d.project_id = ${projectId} AND d.id = ${drawingId}
            AND EXISTS (SELECT 1 FROM design_revisions r
                        WHERE r.project_id = d.project_id AND r.drawing_id = d.id
                          AND r.status = 'published')`,
    );
    return row ? { drawingId: row.id, siteId: row.site_id } : null;
  }

  async publishedRevisionOfDrawing(
    projectId: string,
    drawingId: string,
    revisionId: string,
  ): Promise<{ publishedAt: Date; crsEpsg: number } | null> {
    const [row] = await rowsOf<{ published_at: Date; crs_epsg: number }>(
      this.db,
      sql`SELECT published_at, crs_epsg FROM design_revisions
          WHERE project_id = ${projectId} AND id = ${revisionId} AND drawing_id = ${drawingId}
            AND status = 'published'`,
    );
    return row ? { publishedAt: new Date(row.published_at), crsEpsg: row.crs_epsg } : null;
  }

  async insertUpdate(update: NewUpdate): Promise<void> {
    const gps = update.gps;
    const gpsPoint = gps
      ? sql`ST_SetSRID(ST_MakePoint(${gps.lon}, ${gps.lat}), 4326)`
      : sql`NULL::geometry`;
    if (update.featureId === null) {
      // ADR-056: a planning update. The fix is kept in the project CRS of the revision, with no
      // distance (there is no element to measure it against).
      await this.db.execute(sql`
        INSERT INTO execution_updates (
          id, project_id, client_op_id, feature_id, feature_type, drawing_id, design_revision_id,
          work_type, user_id, device_id, captured_at, work_date, received_at, label, note,
          gps_wgs84, gps_accuracy_m, gps_at, gps_geom, flags, acknowledged_warnings)
        SELECT ${update.id}, ${update.projectId}, ${update.clientOpId}, NULL, NULL,
               ${update.drawingId}::uuid, ${update.designRevisionId}, ${update.workType},
               ${update.userId}, ${update.deviceId}, ${update.capturedAt.toISOString()},
               ${update.workDate}::date, ${update.receivedAt.toISOString()}, ${update.label}, ${update.note},
               ${gpsPoint}, ${gps?.accuracyM ?? null}, ${gps ? gps.at.toISOString() : null},
               CASE WHEN ${gps !== null} THEN ST_Transform(${gpsPoint}, r.crs_epsg) END,
               ${enumArray(update.flags)}, ${enumArray(update.acknowledgedWarnings)}
        FROM design_revisions r
        WHERE r.project_id = ${update.projectId} AND r.id = ${update.designRevisionId}`);
    } else {
      await this.db.execute(sql`
        INSERT INTO execution_updates (
          id, project_id, client_op_id, feature_id, feature_type, design_revision_id, work_type,
          user_id, device_id, captured_at, work_date, received_at, label, note,
          gps_wgs84, gps_accuracy_m, gps_at, gps_geom, gps_distance_m,
          flags, acknowledged_warnings)
        SELECT ${update.id}, ${update.projectId}, ${update.clientOpId}, ${update.featureId},
               ${update.featureType}, ${update.designRevisionId}, ${update.workType},
               ${update.userId}, ${update.deviceId}, ${update.capturedAt.toISOString()},
               ${update.workDate}::date, ${update.receivedAt.toISOString()}, ${update.label}, ${update.note},
               ${gpsPoint}, ${gps?.accuracyM ?? null}, ${gps ? gps.at.toISOString() : null},
               CASE WHEN ${gps !== null} THEN ST_Transform(${gpsPoint}, ST_SRID(df.geom)) END,
               CASE WHEN ${gps !== null}
                 THEN round(ST_Distance(ST_Transform(${gpsPoint}, ST_SRID(df.geom)), df.geom)::numeric, 3)
               END,
               ${enumArray(update.flags)},
               ${enumArray(update.acknowledgedWarnings)}
        FROM revision_elements df
        WHERE df.project_id = ${update.projectId} AND df.revision_id = ${update.designRevisionId}
          AND df.feature_id = ${update.featureId}`);
    }
    for (const [index, line] of update.lines.entries()) {
      await this.db.execute(sql`
        INSERT INTO execution_update_lines
          (update_id, project_id, line_no, role, work_order_item_id, quantity,
           performer, contractor_line_id, own_scope, own_scope_key, length_m, width_m, depth_m,
           odf_ports, part)
        VALUES (${update.id}, ${update.projectId}, ${index + 1}, ${line.role},
                ${line.workOrderItemId}, ${line.quantity}::numeric,
                ${line.performer?.kind ?? null},
                ${line.performer?.kind === 'contractor' ? line.performer.contractorLineId : null},
                ${line.performer?.kind === 'self' ? (line.performer.scope ?? null) : null},
                ${line.performer?.kind === 'self' ? scopeKeyOf(line.performer.scope) : null},
                ${line.dimensions?.lengthM ?? null}::numeric,
                ${line.dimensions?.widthM ?? null}::numeric,
                ${line.dimensions?.depthM ?? null}::numeric,
                ${(line.odfPorts ?? []).length > 0 ? JSON.stringify(line.odfPorts) : null}::jsonb,
                ${line.part ? JSON.stringify(line.part) : null}::jsonb)`);
    }
    for (const photo of update.photos) {
      await this.db.execute(sql`
        INSERT INTO execution_photos
          (id, project_id, update_id, requirement_key, sha256, size_bytes, content_type, taken_at,
           gps_wgs84, gps_accuracy_m)
        VALUES (${photo.photoId}, ${update.projectId}, ${update.id}, ${photo.requirementKey},
                ${photo.sha256}, ${photo.sizeBytes}, 'image/jpeg', ${photo.takenAt.toISOString()},
                ${photo.gps ? sql`ST_SetSRID(ST_MakePoint(${photo.gps.lon}, ${photo.gps.lat}), 4326)` : sql`NULL`},
                ${photo.gps?.accuracyM ?? null})`);
    }
  }

  async appendEvent(event: DomainEventInput): Promise<void> {
    await this.events.append(event);
  }

  // ---- As-Built edits (Phase 4, ADR-030) -------------------------------------------------

  async publishedRevision(
    projectId: string,
    revisionId: string,
  ): Promise<{ publishedAt: Date; crsEpsg: number } | null> {
    const [row] = await rowsOf<{ published_at: Date; crs_epsg: number }>(
      this.db,
      sql`SELECT published_at, crs_epsg FROM design_revisions
          WHERE project_id = ${projectId} AND id = ${revisionId} AND status = 'published'`,
    );
    return row ? { publishedAt: new Date(row.published_at), crsEpsg: row.crs_epsg } : null;
  }

  async featureIdTaken(featureId: string): Promise<boolean> {
    // `features.id` and the one-add-per-id index are global, so the check is too.
    const rows = await rowsOf(
      this.db,
      sql`SELECT 1 FROM features WHERE id = ${featureId}
          UNION ALL
          SELECT 1 FROM asbuilt_edits WHERE feature_id = ${featureId}
            AND kind IN ('add_route', 'add_symbol')
          LIMIT 1`,
    );
    return rows.length > 0;
  }

  async asBuiltTarget(
    projectId: string,
    featureId: string,
  ): Promise<{
    featureType: AsBuiltEdit['featureType'];
    origin: 'design' | 'added';
    cancelled: boolean;
  } | null> {
    const [row] = await rowsOf<{
      feature_type: AsBuiltEdit['featureType'];
      origin: 'design' | 'added';
      cancelled: boolean;
    }>(
      this.db,
      // `features.feature_type`: what it was drawn as; an approved «رينج» is a data change. A new
      // element takes edits once it is approved.
      sql`SELECT f.feature_type, CASE f.origin WHEN 'design' THEN 'design' ELSE 'added' END AS origin,
                 COALESCE(a.cancelled, false) AS cancelled
          FROM features f
          LEFT JOIN asbuilt_features a ON a.project_id = f.project_id AND a.feature_id = f.id
          WHERE f.project_id = ${projectId} AND f.id = ${featureId}
            AND (f.origin = 'design' OR a.added)`,
    );
    return row
      ? { featureType: row.feature_type, origin: row.origin, cancelled: row.cancelled }
      : null;
  }

  async geometryFacts(
    srid: number,
    geometry: AsBuiltGeometry,
  ): Promise<{ valid: boolean; lengthM: number }> {
    const [row] = await rowsOf<{ valid: boolean; length_m: number }>(
      this.db,
      sql`SELECT ST_IsValid(g) AS valid, ST_Length(g) AS length_m
          FROM (SELECT ${projectGeometry(geometry, srid)} AS g) s`,
    );
    return { valid: row?.valid === true, lengthM: Number(row?.length_m ?? 0) };
  }

  async revisionInScope(
    projectId: string,
    revisionId: string,
    scope: ExecutionScope,
  ): Promise<boolean> {
    if (scope.kind === 'project') return true;
    if (scope.siteIds.length === 0) return false;
    const [row] = await rowsOf<{ ok: boolean }>(
      this.db,
      sql`SELECT EXISTS (
            SELECT 1 FROM design_revisions r
            JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
            WHERE r.project_id = ${projectId} AND r.id = ${revisionId}
              AND d.site_id = ANY(${uuidArray(scope.siteIds)})) AS ok`,
    );
    return row?.ok === true;
  }

  async addedFeatureInScope(
    projectId: string,
    featureId: string,
    scope: ExecutionScope,
  ): Promise<boolean> {
    if (scope.kind === 'project') return true;
    if (scope.siteIds.length === 0) return false;
    const [row] = await rowsOf<{ ok: boolean }>(
      this.db,
      // The site comes through the drawing of the revision the add edit was recorded on
      // (asbuilt_edits.design_revision_id); nothing else links an added feature to a site.
      sql`SELECT EXISTS (
            SELECT 1 FROM asbuilt_features a
            JOIN asbuilt_edits e ON e.project_id = a.project_id AND e.feature_id = a.feature_id
              AND e.kind IN ('add_route', 'add_symbol')
            JOIN design_revisions r ON r.project_id = e.project_id AND r.id = e.design_revision_id
            JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
            WHERE a.project_id = ${projectId} AND a.feature_id = ${featureId} AND a.added
              AND d.site_id = ANY(${uuidArray(scope.siteIds)})) AS ok`,
    );
    return row?.ok === true;
  }

  async geometryOutsideDrawing(
    projectId: string,
    revisionId: string,
    srid: number,
    geometry: AsBuiltGeometry,
    toleranceM: number,
  ): Promise<boolean> {
    const [row] = await rowsOf<{ outside: boolean }>(
      this.db,
      sql`SELECT coalesce(NOT ST_CoveredBy(
                 ${projectGeometry(geometry, srid)},
                 ST_SetSRID(ST_Expand(ST_Extent(df.geom), ${toleranceM}::float8)::geometry, ${srid}::int)),
               true) AS outside
          FROM design_features df
          WHERE df.project_id = ${projectId} AND df.revision_id = ${revisionId}`,
    );
    return row?.outside !== false;
  }

  async approvedVersions(projectId: string, featureId: string): Promise<ApprovedVersions> {
    return approvedVersionsOf(this.db, projectId, featureId);
  }

  // ---- The As-Built drawing from recorded work (ADR-097) ----------------------------------

  drawingSource(
    projectId: string,
    revisionId: string,
    at: Date,
  ): Promise<DrawingStateSource | null> {
    return new DrizzleDrawingStateQueries(this.db).sourceOfRevision(projectId, revisionId, at);
  }

  async pointsOffRoute(
    projectId: string,
    revisionId: string,
    featureId: string,
    points: readonly ProjectXY[],
    toleranceM: number,
  ): Promise<boolean> {
    const marked = sql.join(
      points.map(([x, y]) => sql`(${x}::float8, ${y}::float8)`),
      sql`, `,
    );
    const [row] = await rowsOf<{ off: boolean }>(
      this.db,
      sql`WITH shapes AS (
            SELECT df.geom FROM revision_elements df
            WHERE df.project_id = ${projectId} AND df.revision_id = ${revisionId}
              AND df.feature_id = ${featureId}
            UNION ALL
            SELECT a.geom FROM asbuilt_features a
            WHERE a.project_id = ${projectId} AND a.feature_id = ${featureId} AND a.geom IS NOT NULL
            UNION ALL
            SELECT e.geom FROM asbuilt_edits e
            WHERE e.project_id = ${projectId} AND e.feature_id = ${featureId}
              AND e.status = 'pending' AND e.geom IS NOT NULL
          )
          SELECT EXISTS (
            SELECT 1 FROM (VALUES ${marked}) p(x, y)
            WHERE NOT EXISTS (
              SELECT 1 FROM shapes s
              WHERE ST_DWithin(s.geom, ST_SetSRID(ST_MakePoint(p.x, p.y), ST_SRID(s.geom)),
                               ${toleranceM}::float8))) AS off`,
    );
    return row?.off === true;
  }

  async newElementPlace(
    projectId: string,
    revisionId: string,
    srid: number,
    geometry: AsBuiltGeometry,
  ): Promise<{
    drawing: 'general' | 'secondary';
    layers: DrawingLayer[];
    cabinet: string | null;
  }> {
    const [row] = await rowsOf<{
      drawing_kind: 'general' | 'secondary';
      rules: MappingRule[];
      cabinet: string | null;
    }>(
      this.db,
      sql`SELECT r.drawing_kind, r.rules,
                 (SELECT c.name FROM (
                    SELECT df.geom, CASE df.feature_type
                             WHEN 'cabinet' THEN df.code
                             WHEN 'box' THEN COALESCE(df.attrs -> 'reading' ->> 'cabinet',
                                                      df.attrs ->> 'zoneCabinet')
                             ELSE df.attrs ->> 'zoneCabinet' END AS name
                    FROM revision_elements df
                    WHERE df.project_id = r.project_id AND df.revision_id = r.id
                      AND NOT df.cancelled) c
                  WHERE c.name IS NOT NULL AND btrim(c.name) <> ''
                  ORDER BY c.geom <-> ${projectGeometry(geometry, srid)}, c.name
                  LIMIT 1) AS cabinet
          FROM design_revisions r
          WHERE r.project_id = ${projectId} AND r.id = ${revisionId}`,
    );
    return {
      drawing: row?.drawing_kind ?? 'general',
      layers: drawingLayersOf(row?.rules ?? []),
      cabinet: row?.drawing_kind === 'secondary' ? row.cabinet : null,
    };
  }

  async insertElementState(state: NewElementState): Promise<void> {
    await this.db.execute(sql`
      INSERT INTO element_stage_states
        (id, project_id, client_op_id, feature_id, design_revision_id, stage, finished, shared_dig,
         user_id, device_id, captured_at, received_at)
      VALUES (${state.id}, ${state.projectId}, ${state.clientOpId}, ${state.featureId},
              ${state.designRevisionId}, ${state.stage}, ${state.finished}, ${state.sharedDig},
              ${state.userId}, ${state.deviceId}, ${state.capturedAt.toISOString()},
              ${state.receivedAt.toISOString()})`);
  }

  async insertAsBuiltEdit(edit: NewAsBuiltEdit): Promise<{ lengthM: string | null }> {
    const gps = edit.gps;
    const [row] = await rowsOf<{ length_m: string | null }>(
      this.db,
      sql`INSERT INTO asbuilt_edits (
            id, project_id, client_op_id, feature_id, kind, feature_type, design_revision_id,
            base_version, geom, label, note, user_id, device_id, captured_at, received_at,
            gps_wgs84, gps_accuracy_m, gps_at, flags, layer, code, attrs, convert_to, changes)
          VALUES (
            ${edit.id}, ${edit.projectId}, ${edit.clientOpId}, ${edit.featureId}, ${edit.kind},
            ${edit.featureType}, ${edit.designRevisionId}, ${edit.baseVersion}::int,
            ${edit.geometry ? projectGeometry(edit.geometry, edit.srid) : sql`NULL::geometry`},
            ${edit.label}, ${edit.note}, ${edit.userId}, ${edit.deviceId},
            ${edit.capturedAt.toISOString()}, ${edit.receivedAt.toISOString()},
            ${gps ? sql`ST_SetSRID(ST_MakePoint(${gps.lon}, ${gps.lat}), 4326)` : sql`NULL::geometry`},
            ${gps?.accuracyM ?? null}::double precision,
            ${gps ? gps.at.toISOString() : null}::timestamptz,
            ${enumArray(edit.flags)}, ${edit.added?.layer ?? null}, ${edit.added?.code ?? null},
            ${edit.added ? JSON.stringify(edit.added.attrs) : null}::jsonb, ${edit.convertTo},
            ${edit.changes ? JSON.stringify(edit.changes) : null}::jsonb)
          RETURNING length_m::text AS length_m`,
    );
    if (edit.added) {
      // ADR-097: its identity, so work can be recorded on it before the element is reviewed.
      await this.db.execute(sql`
        INSERT INTO features (id, project_id, feature_type, first_revision_id, origin)
        VALUES (${edit.featureId}, ${edit.projectId}, ${edit.featureType},
                ${edit.designRevisionId}, 'asbuilt')`);
    }
    return { lengthM: toDecimalTextOrNull(row?.length_m ?? null) };
  }

  // ---- GPS point proposals (ADR-037) -----------------------------------------------------

  async proposalTarget(
    projectId: string,
    revisionId: string,
    featureId: string,
  ): Promise<ProposalTarget | null> {
    const [row] = await rowsOf<{
      feature_type: string;
      code: string | null;
      handle: string;
      cad_file_id: string;
    }>(
      this.db,
      sql`SELECT df.feature_type, df.code, df.source_handle AS handle, r.cad_file_id
          FROM design_features df
          JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
          WHERE df.project_id = ${projectId} AND df.revision_id = ${revisionId}
            AND df.feature_id = ${featureId} AND r.status = 'published'
            AND r.drawing_kind = 'general'`,
    );
    return row
      ? {
          featureType: row.feature_type,
          code: row.code,
          handle: row.handle,
          cadFileId: row.cad_file_id,
        }
      : null;
  }

  async insertGpsProposal(proposal: NewGpsProposal): Promise<void> {
    const { fix, photo } = proposal;
    await this.db.execute(sql`
      INSERT INTO gps_point_proposals (
        id, project_id, client_op_id, design_revision_id, feature_id, cad_file_id, handle,
        feature_type, code, fix, accuracy_m, fix_at, received_at, proposed_by, device_id, note)
      VALUES (
        ${proposal.id}, ${proposal.projectId}, ${proposal.clientOpId}, ${proposal.designRevisionId},
        ${proposal.featureId}, ${proposal.cadFileId}, ${proposal.handle}, ${proposal.featureType},
        ${proposal.code}, ST_SetSRID(ST_MakePoint(${fix.lon}, ${fix.lat}), 4326), ${fix.accuracyM},
        ${fix.at.toISOString()}, ${proposal.receivedAt.toISOString()}, ${proposal.proposedBy},
        ${proposal.deviceId}, ${proposal.note})`);
    if (photo) {
      await this.db.execute(sql`
        INSERT INTO execution_photos
          (id, project_id, proposal_id, requirement_key, sha256, size_bytes, content_type,
           taken_at, gps_wgs84, gps_accuracy_m)
        VALUES (${photo.photoId}, ${proposal.projectId}, ${proposal.id}, ${photo.requirementKey},
                ${photo.sha256}, ${photo.sizeBytes}, 'image/jpeg', ${photo.takenAt.toISOString()},
                ${photo.gps ? sql`ST_SetSRID(ST_MakePoint(${photo.gps.lon}, ${photo.gps.lat}), 4326)` : sql`NULL`},
                ${photo.gps?.accuracyM ?? null})`);
    }
  }
}

/** A project-CRS (metres) GeoJSON geometry in the revision's SRID; never transformed. */
function projectGeometry(geometry: AsBuiltGeometry, srid: number): SQL {
  return sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify({
    type: geometry.type,
    coordinates: geometry.coordinates,
  })}::text), ${srid}::int)`;
}

/**
 * The latest published revision (ADR-049 part B): of `drawingId`, of the drawing of
 * `ofRevisionId`, else of the General published last in the project. A revision number is shared
 * by one site publication, so ties are broken by the publication time.
 */
export async function latestPublished(
  db: DbHandle,
  projectId: string,
  scope: { drawingId?: string | undefined; ofRevisionId?: string | undefined } = {},
): Promise<LatestRevision | null> {
  const drawing = scope.drawingId
    ? sql`AND drawing_id = ${scope.drawingId}`
    : scope.ofRevisionId
      ? sql`AND drawing_id = (SELECT drawing_id FROM design_revisions
                              WHERE project_id = ${projectId} AND id = ${scope.ofRevisionId})`
      : sql`AND drawing_kind = 'general'`;
  const [row] = await rowsOf<{
    id: string;
    drawing_id: string;
    rev_no: number;
    published_at: Date;
    tiles_storage_key: string | null;
  }>(
    db,
    sql`SELECT id, drawing_id, rev_no, published_at, tiles_storage_key FROM design_revisions
        WHERE project_id = ${projectId} AND status = 'published' ${drawing}
        ORDER BY ${scope.drawingId || scope.ofRevisionId ? sql`rev_no DESC` : sql`published_at DESC, rev_no DESC`}
        LIMIT 1`,
  );
  return row
    ? {
        id: row.id,
        drawingId: row.drawing_id,
        revNo: row.rev_no,
        publishedAt: new Date(row.published_at),
        hasTiles: row.tiles_storage_key !== null,
      }
    : null;
}

export class DrizzleExecutionUnitOfWork implements ExecutionUnitOfWork {
  constructor(
    private readonly db: Database,
    private readonly lockTimeoutMs: number,
  ) {}

  run<T>(work: (tx: ExecutionTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new DrizzleExecutionTx(tx, this.lockTimeoutMs)));
  }
}
