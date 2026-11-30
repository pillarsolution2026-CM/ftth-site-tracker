import {
  BOX_MAIN_GROUP,
  MaterialKindSchema,
  MaterialSpecsSchema,
  type InstalledMaterial,
  type LineReviewDecision,
  type LineReviewStatus,
  type MaterialDetails,
  type MaterialRow,
  type PatchCordTotals,
} from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { toDecimalText, toDecimalTextOrNull } from '../../../common/decimal-text.js';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import { lockProjectForSync } from '../../../common/project-sync-lock.js';
import { contractItemMains } from '../../../db/contract-main-groups.js';
import type { Database, DbHandle } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { cabinetKey, ELEMENT_CABINET } from '../../../db/element-cabinet.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import type { ExecutionScope } from '../../execution/application/ports.js';
import {
  FROM_UPDATES,
  inScope,
} from '../../execution/infrastructure/drizzle-update-list.queries.js';
import type {
  CabinetRef,
  CabinetTotals,
  InstalledMaterialsTx,
  InstalledMaterialsUnitOfWork,
  MaterialRecord,
  UpdateFacts,
} from '../application/installed-materials.ports.js';
import type { WorkLine } from '../domain/installed-materials.js';
import { buildBaseList, buildRows } from '../domain/materials-lists.js';
import { DrizzleMaterialsQueries } from './drizzle-materials.repository.js';

/** The element as drawn in the update's own revision (what ELEMENT_CABINET reads). */
const JOIN_ELEMENT = sql`LEFT JOIN design_features df
  ON df.revision_id = u.design_revision_id AND df.feature_id = u.feature_id`;

const iso = (value: string): string => new Date(value).toISOString();

interface DetailColumns {
  quantity: string;
  drumStart: string | null;
  drumEnd: string | null;
  bundleNo: number | null;
  tubeColour: string | null;
  address: string | null;
}

const toDetails = (row: DetailColumns): MaterialDetails => ({
  drumStart: toDecimalTextOrNull(row.drumStart),
  drumEnd: toDecimalTextOrNull(row.drumEnd),
  bundleNo: row.bundleNo,
  tubeColour: row.tubeColour,
  address: row.address,
});

interface VersionJson extends DetailColumns {
  versionNo: number;
  removed: boolean;
  savedByName: string;
  savedAt: string;
}

interface DecisionJson {
  decisionNo: number;
  decision: LineReviewDecision;
  reason: string | null;
  decidedByName: string;
  decidedAt: string;
}

interface MaterialDbRow {
  id: string;
  name: string;
  name_key: string;
  unit: string;
  kind: string;
  specs: unknown;
  main_group: string;
  status: LineReviewStatus;
  removed: boolean;
  version_no: number;
  decision_count: number;
  in_certificate: boolean;
  versions: VersionJson[];
  decisions: DecisionJson[];
}

function toRecord(row: MaterialDbRow): MaterialRecord {
  const last = row.versions.at(-1);
  if (!last) throw new Error(`material ${row.id} has no version`);
  const quantity = toDecimalText(last.quantity);
  const details = toDetails(last);
  const frozen = {
    name: row.name,
    unit: row.unit,
    kind: MaterialKindSchema.parse(row.kind),
    specs: MaterialSpecsSchema.parse(row.specs),
    main: row.main_group,
  };
  const view: InstalledMaterial = {
    id: row.id,
    ...frozen,
    quantity,
    details,
    status: row.status,
    reason:
      row.status === 'rejected' || row.status === 'returned'
        ? (row.decisions.at(-1)?.reason ?? null)
        : null,
    inCertificate: row.in_certificate,
    versions: row.versions.map((version) => ({
      versionNo: version.versionNo,
      quantity: toDecimalText(version.quantity),
      details: toDetails(version),
      removed: version.removed,
      savedByName: version.savedByName,
      savedAt: iso(version.savedAt),
    })),
    decisions: row.decisions.map((entry) => ({ ...entry, decidedAt: iso(entry.decidedAt) })),
  };
  return {
    view,
    line: {
      id: row.id,
      ...frozen,
      nameKey: row.name_key,
      quantity,
      details,
      status: row.status,
      removed: row.removed,
      versionNo: row.version_no,
      decisionCount: row.decision_count,
      inCertificate: row.in_certificate,
    },
  };
}

/**
 * Patch-cord totals per cabinet (site + key) over the updates whose element is the cabinet or one
 * of its boxes. `boxItems`: the contract items of the BOX works main group.
 */
function totalsSql(input: {
  projectId: string;
  where: SQL;
  boxItems: readonly string[];
  exceptUpdateId: string | null;
}): SQL {
  return sql`WITH el AS (
      SELECT u.id, u.project_id, u.feature_id, df.feature_type, d.site_id,
             ${ELEMENT_CABINET} AS key
      ${FROM_UPDATES}
      ${JOIN_ELEMENT}
      WHERE u.project_id = ${input.projectId} AND df.feature_type IN ('cabinet', 'box')
        AND d.site_id IS NOT NULL AND ${input.where}
    ), mats AS (
      SELECT el.site_id, el.key,
             sum(ms.quantity) FILTER (WHERE ms.kind = 'cabinet_splitter') AS splitters,
             sum(ms.quantity) FILTER (WHERE ms.kind = 'patch_cord') AS recorded
      FROM el JOIN update_material_state ms ON ms.project_id = el.project_id AND ms.update_id = el.id
      WHERE NOT ms.removed AND ms.status <> 'rejected'
        AND (${input.exceptUpdateId}::uuid IS NULL OR el.id <> ${input.exceptUpdateId}::uuid)
      GROUP BY el.site_id, el.key
    ), boxes AS (
      SELECT el.site_id, el.key, count(DISTINCT el.feature_id)::int AS boxes
      FROM el
      JOIN execution_line_state ls ON ls.project_id = el.project_id AND ls.update_id = el.id
      JOIN work_order_items i ON i.project_id = ls.project_id AND i.id = ls.work_order_item_id
      WHERE el.feature_type = 'box' AND ls.role = 'work' AND ls.status <> 'rejected'
        AND i.contract_item_id = ANY(${uuidArray(input.boxItems)})
      GROUP BY el.site_id, el.key
    ), totals AS (
      SELECT c.site_id, c.key, COALESCE(m.splitters, 0)::text AS splitters,
             COALESCE(m.recorded, 0)::text AS recorded, COALESCE(b.boxes, 0) AS boxes
      FROM (SELECT DISTINCT site_id, key FROM el WHERE key IS NOT NULL) c
      LEFT JOIN mats m ON m.site_id = c.site_id AND m.key = c.key
      LEFT JOIN boxes b ON b.site_id = c.site_id AND b.key = c.key
    )`;
}

interface TotalsRow {
  splitters: string;
  recorded: string;
  boxes: number;
}

const toTotals = (row: TotalsRow): PatchCordTotals => ({
  splitters: toDecimalText(row.splitters),
  recorded: toDecimalText(row.recorded),
  boxes: row.boxes,
});

export class DrizzleInstalledMaterialsTx implements InstalledMaterialsTx {
  private readonly events: DrizzleEventLog;
  /** Works main groups are read once per transaction (they read the whole BOQ). */
  private readonly mains = new Map<string, Map<string, string>>();

  constructor(
    private readonly db: DbHandle,
    private readonly lockTimeoutMs: number,
  ) {
    this.events = new DrizzleEventLog(db);
  }

  lockProject(projectId: string): Promise<void> {
    return lockProjectForSync(this.db, projectId, this.lockTimeoutMs);
  }

  async findUpdate(
    projectId: string,
    updateId: string,
    scope: ExecutionScope,
    lock: boolean,
  ): Promise<UpdateFacts | null> {
    const [row] = await rowsOf<{
      id: string;
      user_id: string;
      site_id: string | null;
      feature_type: string | null;
      cabinet_key: string | null;
      contract_id: string | null;
    }>(
      this.db,
      sql`SELECT u.id, u.user_id, d.site_id, u.feature_type, ${ELEMENT_CABINET} AS cabinet_key,
                 (SELECT p.contract_id FROM projects p WHERE p.id = u.project_id) AS contract_id
          ${FROM_UPDATES}
          ${JOIN_ELEMENT}
          WHERE u.project_id = ${projectId} AND u.id = ${updateId} AND ${inScope(scope)}
          ${lock ? sql`FOR UPDATE OF u` : sql``}`,
    );
    if (!row) return null;
    return {
      id: row.id,
      recordedBy: row.user_id,
      siteId: row.site_id,
      featureType: row.feature_type,
      cabinetKey: row.cabinet_key,
      contractId: row.contract_id,
    };
  }

  async versionOf(updateId: string): Promise<number> {
    const [row] = await rowsOf<{ version: number }>(
      this.db,
      sql`SELECT ((SELECT count(*) FROM update_material_saves WHERE update_id = ${updateId})
                  + (SELECT count(*) FROM update_material_decisions x
                     JOIN update_materials m ON m.id = x.material_id
                     WHERE m.update_id = ${updateId}))::int AS version`,
    );
    return row?.version ?? 0;
  }

  async materials(updateId: string): Promise<MaterialRecord[]> {
    const rows = await rowsOf<MaterialDbRow>(
      this.db,
      sql`SELECT ms.id, ms.name, ms.name_key, ms.unit, ms.kind, ms.specs, ms.main_group, ms.status,
                 ms.removed, ms.version_no, ms.decision_count,
                 EXISTS (SELECT 1 FROM client_certificate_materials_in_force f
                         WHERE f.material_id = ms.id) AS in_certificate,
                 (SELECT json_agg(json_build_object(
                     'versionNo', v.version_no, 'removed', v.removed,
                     'quantity', v.quantity::text, 'drumStart', v.drum_start::text,
                     'drumEnd', v.drum_end::text, 'bundleNo', v.bundle_no,
                     'tubeColour', v.tube_colour, 'address', v.address,
                     'savedByName', usr.display_name, 'savedAt', s.saved_at)
                   ORDER BY v.version_no)
                  FROM update_material_versions v
                  JOIN update_material_saves s
                    ON s.update_id = v.update_id AND s.save_no = v.save_no
                  JOIN users usr ON usr.id = s.saved_by
                  WHERE v.material_id = ms.id) AS versions,
                 (SELECT COALESCE(json_agg(json_build_object(
                     'decisionNo', x.decision_no, 'decision', x.decision, 'reason', x.reason,
                     'decidedByName', usr.display_name, 'decidedAt', x.decided_at)
                   ORDER BY x.decision_no), '[]')
                  FROM update_material_decisions x JOIN users usr ON usr.id = x.decided_by
                  WHERE x.material_id = ms.id) AS decisions
          FROM update_material_state ms
          WHERE ms.update_id = ${updateId}
          ORDER BY ms.seq`,
    );
    return rows.map(toRecord);
  }

  private async mainsOf(contractId: string): Promise<Map<string, string>> {
    const known = this.mains.get(contractId);
    if (known) return known;
    const mains = (await contractItemMains(this.db, contractId)).get(contractId) ?? new Map();
    this.mains.set(contractId, mains);
    return mains;
  }

  async workLines(update: UpdateFacts): Promise<WorkLine[]> {
    const rows = await rowsOf<{
      quantity: string;
      status: LineReviewStatus;
      contract_item_id: string | null;
    }>(
      this.db,
      sql`SELECT ls.quantity::text AS quantity, ls.status, i.contract_item_id
          FROM execution_line_state ls
          JOIN work_order_items i ON i.project_id = ls.project_id AND i.id = ls.work_order_item_id
          WHERE ls.update_id = ${update.id} AND ls.role = 'work'
          ORDER BY ls.line_no`,
    );
    const mains =
      update.contractId === null
        ? new Map<string, string>()
        : await this.mainsOf(update.contractId);
    return rows.map((row) => ({
      quantity: toDecimalText(row.quantity),
      status: row.status,
      main: row.contract_item_id === null ? null : (mains.get(row.contract_item_id) ?? null),
    }));
  }

  async listOf(contractId: string): Promise<MaterialRow[]> {
    const lists = new DrizzleMaterialsQueries(this.db);
    const sheet = await lists.contractSheet(contractId);
    const entries = sheet ? sheet.entries : buildBaseList(await lists.baseChanges());
    return buildRows(entries, await lists.choices(), null);
  }

  private async boxItems(contractId: string | null): Promise<string[]> {
    if (contractId === null) return [];
    const mains = await this.mainsOf(contractId);
    return [...mains].flatMap(([itemId, main]) => (main === BOX_MAIN_GROUP ? [itemId] : []));
  }

  async cabinetTotals(
    projectId: string,
    contractId: string | null,
    cabinet: CabinetRef,
    exceptUpdateId: string | null,
  ): Promise<PatchCordTotals> {
    const [row] = await rowsOf<TotalsRow>(
      this.db,
      sql`${totalsSql({
        projectId,
        where: sql`d.site_id = ${cabinet.siteId} AND ${ELEMENT_CABINET} = ${cabinet.key}`,
        boxItems: await this.boxItems(contractId),
        exceptUpdateId,
      })} SELECT splitters, recorded, boxes FROM totals`,
    );
    return row ? toTotals(row) : { splitters: '0', recorded: '0', boxes: 0 };
  }

  async allCabinetTotals(projectId: string, scope: ExecutionScope): Promise<CabinetTotals[]> {
    const [project] = await rowsOf<{ contract_id: string | null }>(
      this.db,
      sql`SELECT contract_id FROM projects WHERE id = ${projectId}`,
    );
    const rows = await rowsOf<
      TotalsRow & { site_id: string; site_name: string; cabinet_name: string }
    >(
      this.db,
      // The name as drawn (a cabinet symbol of the site), else the key its boxes are read with.
      sql`${totalsSql({
        projectId,
        where: inScope(scope),
        boxItems: await this.boxItems(project?.contract_id ?? null),
        exceptUpdateId: null,
      })}
          SELECT t.site_id, s.name AS site_name, t.splitters, t.recorded, t.boxes,
                 COALESCE((
                   SELECT btrim(df.code)
                   FROM site_drawings d
                   JOIN design_revisions r ON r.project_id = d.project_id AND r.drawing_id = d.id
                   JOIN design_features df ON df.revision_id = r.id
                   WHERE d.project_id = ${projectId} AND d.site_id = t.site_id
                     AND r.status = 'published' AND df.feature_type = 'cabinet'
                     AND ${cabinetKey(sql`df.code`)} = t.key
                   ORDER BY r.published_at DESC, df.code LIMIT 1), t.key) AS cabinet_name
          FROM totals t
          JOIN work_order_sites s ON s.project_id = ${projectId} AND s.id = t.site_id
          ORDER BY s.position, s.id, t.key`,
    );
    return rows.map((row) => ({
      siteId: row.site_id,
      siteName: row.site_name,
      cabinetName: row.cabinet_name,
      ...toTotals(row),
    }));
  }

  async nextSaveNo(updateId: string): Promise<number> {
    const [row] = await rowsOf<{ next: number }>(
      this.db,
      sql`SELECT (COALESCE(max(save_no), 0) + 1)::int AS next
          FROM update_material_saves WHERE update_id = ${updateId}`,
    );
    return row?.next ?? 1;
  }

  async insertSave(input: Parameters<InstalledMaterialsTx['insertSave']>[0]): Promise<void> {
    await this.db.execute(
      sql`INSERT INTO update_material_saves (project_id, update_id, save_no, saved_by, saved_at)
          VALUES (${input.projectId}, ${input.updateId}, ${input.saveNo}, ${input.userId},
                  ${input.at})`,
    );
  }

  async insertMaterial(
    input: Parameters<InstalledMaterialsTx['insertMaterial']>[0],
  ): Promise<void> {
    const { material } = input;
    await this.db.execute(
      sql`INSERT INTO update_materials
            (id, project_id, update_id, name_key, name, unit, kind, specs, main_group)
          VALUES (${input.id}, ${input.projectId}, ${input.updateId}, ${material.nameKey},
                  ${material.name}, ${material.unit}, ${material.kind},
                  ${JSON.stringify(material.specs)}::jsonb, ${material.main})`,
    );
  }

  async insertVersion(input: Parameters<InstalledMaterialsTx['insertVersion']>[0]): Promise<void> {
    const { details } = input;
    await this.db.execute(
      sql`INSERT INTO update_material_versions
            (material_id, version_no, update_id, save_no, decision_no, removed, quantity,
             drum_start, drum_end, bundle_no, tube_colour, address)
          VALUES (${input.materialId}, ${input.versionNo}, ${input.updateId}, ${input.saveNo},
                  ${input.decisionCount}, ${input.removed}, ${input.quantity}::numeric,
                  ${details.drumStart}::numeric, ${details.drumEnd}::numeric, ${details.bundleNo},
                  ${details.tubeColour}, ${details.address})`,
    );
  }

  async insertDecision(
    input: Parameters<InstalledMaterialsTx['insertDecision']>[0],
  ): Promise<void> {
    const { line } = input;
    await this.db.execute(
      sql`INSERT INTO update_material_decisions
            (material_id, decision_no, version_no, decision, reason, decided_by, decided_at)
          VALUES (${line.id}, ${line.decisionCount + 1}, ${line.versionNo}, ${input.decision},
                  ${input.reason}, ${input.userId}, ${input.at})`,
    );
  }

  appendEvent(event: DomainEventInput): Promise<void> {
    return this.events.append(event);
  }
}

export class DrizzleInstalledMaterialsUnitOfWork implements InstalledMaterialsUnitOfWork {
  constructor(
    private readonly db: Database,
    private readonly lockTimeoutMs: number,
  ) {}

  run<T>(work: (tx: InstalledMaterialsTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work(new DrizzleInstalledMaterialsTx(tx, this.lockTimeoutMs)),
    );
  }

  read<T>(work: (tx: InstalledMaterialsTx) => Promise<T>): Promise<T> {
    return this.db.transaction(
      (tx) => work(new DrizzleInstalledMaterialsTx(tx, this.lockTimeoutMs)),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
