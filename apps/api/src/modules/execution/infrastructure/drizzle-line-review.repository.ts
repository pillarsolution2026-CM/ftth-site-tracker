import { updateStatusOf, type LineReviewState, type UpdateLineRef } from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import { lockProjectForSync } from '../../../common/project-sync-lock.js';
import { toDecimalText } from '../../../common/decimal-text.js';
import type { Database, DbHandle } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import { DrizzleLineMaterialsStore } from '../../materials/infrastructure/drizzle-line-materials.store.js';
import { DrizzleContractItemGroups } from '../../work-orders/infrastructure/drizzle-contract-item-groups.js';
import type {
  LineFacts,
  LineReviewTx,
  LineReviewUnitOfWork,
} from '../application/line-review.ports.js';
import type { ExecutionScope } from '../application/ports.js';
import type { ItemAcceptance } from '../domain/line-review.js';
import { cabinetTakenByOtherDrawing } from './cabinet-drawings.js';
import {
  IN_CERTIFICATE_SQL,
  mapReviewState,
  REVIEW_STATE_JSON,
  type ReviewStateRow,
} from './line-review-sql.js';

/** `<updateId>:<lineNo>`: the key a line has in events and in lookups. */
export const lineKey = (ref: UpdateLineRef): string => `${ref.updateId}:${ref.lineNo}`;

function keyArray(refs: readonly UpdateLineRef[]): SQL {
  if (refs.length === 0) return sql`ARRAY[]::text[]`;
  return sql`ARRAY[${sql.join(
    refs.map((ref) => sql`${lineKey(ref)}`),
    sql`, `,
  )}]::text[]`;
}

/** The line key as SQL, matching `keyArray` (alias `ls` of the view). */
const LINE_KEY_SQL = sql`(ls.update_id::text || ':' || ls.line_no::text)`;

export class DrizzleLineReviewTx implements LineReviewTx {
  readonly materials: DrizzleLineMaterialsStore;
  private readonly events: DrizzleEventLog;

  constructor(
    private readonly db: DbHandle,
    private readonly lockTimeoutMs: number,
  ) {
    this.events = new DrizzleEventLog(db);
    this.materials = new DrizzleLineMaterialsStore(db, DrizzleContractItemGroups.perRequest(db));
  }

  lockProject(projectId: string): Promise<void> {
    return lockProjectForSync(this.db, projectId, this.lockTimeoutMs);
  }

  async lockLines(
    projectId: string,
    refs: readonly UpdateLineRef[],
    scope: ExecutionScope,
  ): Promise<LineFacts[]> {
    // The reach of the drawing the update was recorded on (ADR-054); a line outside it is absent.
    const inScope =
      scope.kind === 'project'
        ? sql`true`
        : scope.siteIds.length === 0
          ? sql`false`
          : sql`d.site_id = ANY(${uuidArray(scope.siteIds)})`;
    const rows = await rowsOf<{
      update_id: string;
      line_no: number;
      role: LineFacts['role'];
      status: LineFacts['status'];
      quantity: string;
      decision_count: number;
      correction_count: number;
      work_order_item_id: string;
      contractor_line_id: string | null;
      part: string | null;
      recorded_by: string;
      update_status: LineFacts['update']['status'];
      feature_type: string | null;
      feature_id: string | null;
      design_revision_id: string;
      length_m: string | null;
      width_m: string | null;
      depth_m: string | null;
    }>(
      this.db,
      sql`SELECT ls.update_id, ls.line_no, ls.role, ls.status, ls.quantity::text AS quantity,
                 ls.decision_count, ls.correction_count, ls.work_order_item_id,
                 ls.contractor_line_id, COALESCE(cl.scope_key, ls.own_scope_key) AS part,
                 u.user_id AS recorded_by, u.status AS update_status,
                 u.feature_type, u.feature_id, u.design_revision_id,
                 l.length_m::text AS length_m, l.width_m::text AS width_m, l.depth_m::text AS depth_m
          FROM execution_updates u
          JOIN design_revisions r ON r.project_id = u.project_id AND r.id = u.design_revision_id
          JOIN site_drawings d
            ON d.project_id = u.project_id AND d.id = COALESCE(u.drawing_id, r.drawing_id)
          JOIN execution_line_state ls ON ls.project_id = u.project_id AND ls.update_id = u.id
          JOIN execution_update_lines l ON l.update_id = ls.update_id AND l.line_no = ls.line_no
          LEFT JOIN contractor_lines cl
            ON cl.project_id = ls.project_id AND cl.id = ls.contractor_line_id
          WHERE u.project_id = ${projectId} AND ${LINE_KEY_SQL} = ANY(${keyArray(refs)})
            AND ${inScope}
          ORDER BY u.id, ls.line_no
          FOR UPDATE OF u`,
    );
    return rows.map((row) => ({
      updateId: row.update_id,
      lineNo: row.line_no,
      role: row.role,
      status: row.status,
      quantity: toDecimalText(row.quantity),
      decisionCount: row.decision_count,
      correctionCount: row.correction_count,
      workOrderItemId: row.work_order_item_id,
      contractorLineId: row.contractor_line_id,
      part: row.part,
      recordedBy: row.recorded_by,
      update: {
        status: row.update_status,
        featureType: row.feature_type,
        featureId: row.feature_id,
        designRevisionId: row.design_revision_id,
      },
      dimensions:
        row.length_m === null || row.width_m === null || row.depth_m === null
          ? null
          : {
              lengthM: toDecimalText(row.length_m),
              widthM: toDecimalText(row.width_m),
              depthM: toDecimalText(row.depth_m),
            },
    }));
  }

  /** ADR-063: lines in the latest version of an issued client or contractor certificate. */
  async linesInCertificate(
    projectId: string,
    refs: readonly UpdateLineRef[],
  ): Promise<Set<string>> {
    if (refs.length === 0) return new Set();
    const rows = await rowsOf<{ update_id: string; line_no: number }>(
      this.db,
      sql`SELECT ls.update_id, ls.line_no FROM execution_line_state ls
          WHERE ls.project_id = ${projectId} AND ${LINE_KEY_SQL} = ANY(${keyArray(refs)})
            AND ${IN_CERTIFICATE_SQL}`,
    );
    return new Set(rows.map((row) => lineKey({ updateId: row.update_id, lineNo: row.line_no })));
  }

  async acceptanceOf(projectId: string, itemIds: readonly string[]): Promise<ItemAcceptance[]> {
    // ADR-083: a line split by scope gives one row per part, its lines of that part only.
    const rows = await rowsOf<{
      id: string;
      code: string;
      quantity: string;
      part: string | null;
      accepted: string;
    }>(
      this.db,
      sql`WITH parts AS (
            SELECT DISTINCT cl.work_order_item_id, cl.scope_key AS part FROM contractor_lines cl
            WHERE cl.project_id = ${projectId} AND cl.work_order_item_id = ANY(${uuidArray(itemIds)})
              AND cl.scope_key IS NOT NULL)
          SELECT i.id, i.code, i.quantity::text AS quantity, p.part,
                 COALESCE((SELECT sum(s.quantity) FROM execution_line_state s
                           LEFT JOIN contractor_lines lc
                             ON lc.project_id = s.project_id AND lc.id = s.contractor_line_id
                           WHERE s.project_id = i.project_id AND s.work_order_item_id = i.id
                             AND s.status = 'approved'
                             AND (p.part IS NULL
                                  OR COALESCE(lc.scope_key, s.own_scope_key) = p.part)), 0)::text
                   AS accepted
          FROM work_order_items i
          LEFT JOIN parts p ON p.work_order_item_id = i.id
          WHERE i.project_id = ${projectId} AND i.id = ANY(${uuidArray(itemIds)})
          ORDER BY i.id, p.part`,
    );
    return rows.map((row) => ({
      workOrderItemId: row.id,
      code: row.code,
      workOrderQuantity: toDecimalText(row.quantity),
      part: row.part,
      acceptedNow: toDecimalText(row.accepted),
    }));
  }

  async contractorWouldExceed(
    projectId: string,
    line: LineFacts,
    newQuantity: string,
  ): Promise<boolean> {
    if (line.contractorLineId === null) return false;
    const [row] = await rowsOf<{ exceeded: boolean }>(
      this.db,
      sql`SELECT (${newQuantity}::numeric + COALESCE((
                   SELECT sum(s.quantity) FROM execution_line_state s
                   WHERE s.contractor_line_id = cl.id AND s.status <> 'rejected'
                     AND NOT (s.update_id = ${line.updateId} AND s.line_no = ${line.lineNo})
                 ), 0)) > cl.quantity AS exceeded
          FROM contractor_lines cl
          WHERE cl.project_id = ${projectId} AND cl.id = ${line.contractorLineId}
          FOR UPDATE OF cl`,
    );
    return row?.exceeded === true;
  }

  async contractorLinesExceeded(projectId: string, ids: readonly string[]): Promise<Set<string>> {
    // Locked first, summed after: the sum sees what a writer this one waited for committed.
    await this.db.execute(
      sql`SELECT 1 FROM contractor_lines
          WHERE project_id = ${projectId} AND id = ANY(${uuidArray(ids)})
          ORDER BY id FOR UPDATE`,
    );
    const rows = await rowsOf<{ id: string }>(
      this.db,
      sql`SELECT cl.id FROM contractor_lines cl
          WHERE cl.project_id = ${projectId} AND cl.id = ANY(${uuidArray(ids)})
            AND cl.quantity < (SELECT COALESCE(sum(s.quantity), 0) FROM execution_line_state s
                               WHERE s.contractor_line_id = cl.id AND s.status <> 'rejected')`,
    );
    return new Set(rows.map((row) => row.id));
  }

  cabinetTakenByOtherDrawing(
    projectId: string,
    revisionId: string,
    featureId: string,
  ): Promise<boolean> {
    return cabinetTakenByOtherDrawing(this.db, projectId, revisionId, featureId);
  }

  async elementsNotStanding(
    projectId: string,
    featureIds: readonly string[],
  ): Promise<Map<string, 'waiting' | 'gone'>> {
    const rows = await rowsOf<{ id: string; problem: 'waiting' | 'gone' | null }>(
      this.db,
      sql`SELECT f.id, CASE
                   WHEN a.cancelled OR e.status = 'rejected' THEN 'gone'
                   WHEN e.status = 'pending' THEN 'waiting' END AS problem
          FROM features f
          LEFT JOIN asbuilt_features a ON a.project_id = f.project_id AND a.feature_id = f.id
          LEFT JOIN asbuilt_edits e ON f.origin = 'asbuilt' AND e.project_id = f.project_id
            AND e.feature_id = f.id AND e.kind IN ('add_route', 'add_symbol')
          WHERE f.project_id = ${projectId} AND f.id = ANY(${uuidArray(featureIds)})`,
    );
    return new Map(rows.flatMap((row) => (row.problem === null ? [] : [[row.id, row.problem]])));
  }

  async insertDecision(input: Parameters<LineReviewTx['insertDecision']>[0]): Promise<void> {
    const { line, input: decision } = input;
    await this.db.execute(
      sql`INSERT INTO execution_line_decisions
            (project_id, update_id, line_no, decision_no, decision, reason, decided_by, decided_at)
          VALUES (${input.projectId}, ${line.updateId}, ${line.lineNo}, ${line.decisionCount + 1},
                  ${decision.decision}, ${decision.reason}, ${input.deciderId}, ${input.at})`,
    );
  }

  async insertCorrection(input: Parameters<LineReviewTx['insertCorrection']>[0]): Promise<void> {
    const { line, dimensions } = input;
    await this.db.execute(
      sql`INSERT INTO execution_line_corrections
            (project_id, update_id, line_no, correction_no, decision_no, quantity_before,
             quantity_after, length_m, width_m, depth_m, note, corrected_by, corrected_at,
             odf_ports, part)
          VALUES (${input.projectId}, ${line.updateId}, ${line.lineNo}, ${line.correctionCount + 1},
                  ${line.decisionCount}, ${line.quantity}::numeric, ${input.quantityAfter}::numeric,
                  ${dimensions?.lengthM ?? null}::numeric, ${dimensions?.widthM ?? null}::numeric,
                  ${dimensions?.depthM ?? null}::numeric, ${input.note}, ${input.correctorId},
                  ${input.at},
                  ${input.odfPorts === null ? null : JSON.stringify(input.odfPorts)}::jsonb,
                  ${input.part === null ? null : JSON.stringify(input.part)}::jsonb)`,
    );
  }

  async refreshUpdateStatus(projectId: string, updateId: string, at: Date): Promise<void> {
    const states = await rowsOf<{ status: LineReviewState['status'] }>(
      this.db,
      sql`SELECT status FROM execution_line_state
          WHERE project_id = ${projectId} AND update_id = ${updateId}`,
    );
    const status = updateStatusOf(states.map((state) => state.status));
    // The phone reads the update status (and the reason of a rejection): the latest decision of
    // the update tells who and why. The update guard allows exactly these columns to change and
    // bumps `sync_seq` so the phone pulls it.
    const [latest] = await rowsOf<{ decided_by: string; reason: string | null }>(
      this.db,
      sql`SELECT decided_by, reason FROM execution_line_decisions
          WHERE project_id = ${projectId} AND update_id = ${updateId}
          ORDER BY decided_at DESC, line_no DESC, decision_no DESC LIMIT 1`,
    );
    const decided = status !== 'pending' && latest !== undefined;
    // ADR-071: the row is updated on EVERY decision and correction, even when the update's own
    // status stays the same (one line returned among pending ones), so the guard bumps `sync_seq`
    // and the phone pulls the new line states. The review columns change only with the status, as
    // before.
    await this.db.execute(
      sql`UPDATE execution_updates
          SET status = ${status},
              review_reason = CASE WHEN status IS DISTINCT FROM ${status}
                THEN ${decided && status === 'rejected' ? latest.reason : null}::text
                ELSE review_reason END,
              reviewed_by = CASE WHEN status IS DISTINCT FROM ${status}
                THEN ${decided ? latest.decided_by : null}::uuid
                ELSE reviewed_by END,
              reviewed_at = CASE WHEN status IS DISTINCT FROM ${status}
                THEN ${decided ? at : null}::timestamptz
                ELSE reviewed_at END
          WHERE project_id = ${projectId} AND id = ${updateId}`,
    );
  }

  async readStates(projectId: string, refs: readonly UpdateLineRef[]): Promise<LineReviewState[]> {
    const rows = await rowsOf<{ state: ReviewStateRow }>(
      this.db,
      sql`SELECT ${REVIEW_STATE_JSON} AS state
          FROM execution_line_state ls
          WHERE ls.project_id = ${projectId} AND ${LINE_KEY_SQL} = ANY(${keyArray(refs)})
          ORDER BY ls.update_id, ls.line_no`,
    );
    const byKey = new Map(rows.map((row) => [lineKey(row.state), mapReviewState(row.state)]));
    return refs.flatMap((ref) => {
      const state = byKey.get(lineKey(ref));
      return state ? [state] : [];
    });
  }

  appendEvent(event: DomainEventInput): Promise<void> {
    return this.events.append(event);
  }
}

export class DrizzleLineReviewUnitOfWork implements LineReviewUnitOfWork {
  constructor(
    private readonly db: Database,
    private readonly lockTimeoutMs: number,
  ) {}

  run<T>(work: (tx: LineReviewTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new DrizzleLineReviewTx(tx, this.lockTimeoutMs)));
  }
}
