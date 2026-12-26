import {
  coreRangeOfLine,
  MaterialKindSchema,
  OdfPortsSchema,
  type MaterialRow,
  type OdfPortRange,
  type PatchCordTotals,
  type UpdateLineRef,
} from '@ftth/shared';
import { sql } from 'drizzle-orm';
import { toDecimalText } from '../../../common/decimal-text.js';
import type { DbHandle } from '../../../db/db.module.js';
import { ELEMENT_CABINET } from '../../../db/element-cabinet.js';
import { FROM_UPDATES, JOIN_ELEMENT } from '../../../db/recorded-updates.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import { pointName } from '../../finance/domain/takeoff-sheets.js';
import { boxLabel } from '../domain/box-label.js';
import type { DrizzleContractItemGroups } from '../../work-orders/infrastructure/drizzle-contract-item-groups.js';
import type {
  CabinetRef,
  ElementPlace,
  LineContext,
  LineMaterialsStore,
} from '../application/line-materials.ports.js';
import type { LineMaterial } from '../domain/installed-materials.js';
import { boxItemsOf, totalsSql, toTotals, type TotalsRow } from './cabinet-totals-sql.js';
import {
  contractOf,
  projectMaterials,
  toDetails,
  type DetailColumns,
} from './line-materials-sql.js';

/** One transaction; `groups` is the transaction's own reader (the BOQ is read once). */
export class DrizzleLineMaterialsStore implements LineMaterialsStore {
  constructor(
    private readonly db: DbHandle,
    private readonly groups: DrizzleContractItemGroups,
  ) {}

  listOf(projectId: string): Promise<MaterialRow[]> {
    return projectMaterials(this.db, projectId);
  }

  async placeOf(projectId: string, revisionId: string, featureId: string): Promise<ElementPlace> {
    const [row] = await rowsOf<{ site_id: string | null; cabinet_key: string | null }>(
      this.db,
      sql`SELECT d.site_id, ${ELEMENT_CABINET} AS cabinet_key
          FROM revision_elements df
          JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
          JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
          WHERE df.project_id = ${projectId} AND df.revision_id = ${revisionId}
            AND df.feature_id = ${featureId}`,
    );
    return { siteId: row?.site_id ?? null, cabinetKey: row?.cabinet_key ?? null };
  }

  async lineContext(projectId: string, ref: UpdateLineRef): Promise<LineContext> {
    const [row] = await rowsOf<{
      role: string;
      contract_item_id: string | null;
      description: string;
      feature_id: string | null;
      feature_type: string | null;
      planning: boolean;
      site_id: string | null;
      cabinet_key: string | null;
      scope: string | null;
    }>(
      this.db,
      // ADR-084: the performer's part — the contractor line's scope, else the own crew's part.
      sql`SELECT l.role, i.contract_item_id, i.description, u.feature_id::text, u.feature_type,
                 d.site_id,
                 (u.feature_id IS NULL OR u.work_type = 'planning') AS planning,
                 ${ELEMENT_CABINET} AS cabinet_key,
                 COALESCE(cl.scope, l.own_scope) AS scope
          ${FROM_UPDATES}
          ${JOIN_ELEMENT}
          JOIN execution_update_lines l ON l.project_id = u.project_id AND l.update_id = u.id
          JOIN work_order_items i ON i.project_id = l.project_id AND i.id = l.work_order_item_id
          LEFT JOIN contractor_lines cl
            ON cl.project_id = l.project_id AND cl.id = l.contractor_line_id
          WHERE u.project_id = ${projectId} AND u.id = ${ref.updateId} AND l.line_no = ${ref.lineNo}`,
    );
    if (!row) throw new Error('line disappeared inside the transaction');
    const itemId = row.role === 'work' ? row.contract_item_id : null;
    const groups = await this.groups.groupsOf(itemId === null ? [] : [itemId]);
    const group = itemId === null ? null : (groups.get(itemId) ?? null);
    return {
      main: group?.main ?? null,
      cores: itemId === null ? null : coreRangeOfLine({ description: row.description, group }),
      featureId: row.feature_id,
      featureType: row.feature_type,
      planning: row.planning,
      siteId: row.site_id,
      cabinetKey: row.cabinet_key,
      scope: row.role === 'work' ? row.scope : null,
    };
  }

  async portsInCabinet(
    projectId: string,
    cabinet: CabinetRef,
    exceptFeatureId: string,
  ): Promise<{ boxName: string; ranges: OdfPortRange[] }[]> {
    const rows = await rowsOf<{
      code: string | null;
      reading_number: string | null;
      reading_name: string | null;
      reading_type: string | null;
      odf_ports: unknown;
    }>(
      this.db,
      sql`SELECT df.code, df.attrs -> 'reading' ->> 'number' AS reading_number,
                 df.attrs -> 'reading' ->> 'name' AS reading_name,
                 df.attrs -> 'reading' ->> 'type' AS reading_type, ls.odf_ports
          ${FROM_UPDATES}
          ${JOIN_ELEMENT}
          JOIN execution_line_state ls
            ON ls.project_id = u.project_id AND ls.update_id = u.id AND ls.role = 'work'
          WHERE u.project_id = ${projectId} AND u.feature_id IS NOT NULL
            AND u.feature_id <> ${exceptFeatureId} AND df.feature_type = 'box'
            AND d.site_id = ${cabinet.siteId} AND ${ELEMENT_CABINET} = ${cabinet.key}
            AND ls.status <> 'rejected' AND jsonb_array_length(COALESCE(ls.odf_ports, '[]')) > 0
          ORDER BY u.work_date, u.received_at, u.id, ls.line_no`,
    );
    return rows.flatMap((row) => {
      const ranges = OdfPortsSchema.safeParse(row.odf_ports);
      if (!ranges.success) return [];
      // ADR-086: the refusal names the box as the sheet does, «Box 1 (1-4/1)».
      const boxName = boxLabel(
        pointName({
          featureType: 'box',
          code: row.code,
          readingNumber: row.reading_number,
          readingName: row.reading_name,
          readingType: row.reading_type,
        }),
        row.code,
      );
      return [{ boxName, ranges: ranges.data }];
    });
  }

  async mainsOf(
    projectId: string,
    workOrderItemIds: readonly string[],
  ): Promise<Map<string, string>> {
    const rows = await rowsOf<{ id: string; contract_item_id: string | null }>(
      this.db,
      sql`SELECT id, contract_item_id FROM work_order_items
          WHERE project_id = ${projectId} AND id = ANY(${uuidArray(workOrderItemIds)})`,
    );
    const groups = await this.groups.groupsOf(
      rows.flatMap((row) => (row.contract_item_id === null ? [] : [row.contract_item_id])),
    );
    const mains = new Map<string, string>();
    for (const { id, contract_item_id: itemId } of rows) {
      const group = itemId === null ? undefined : groups.get(itemId);
      if (group) mains.set(id, group.main);
    }
    return mains;
  }

  async inForce(projectId: string, refs: readonly UpdateLineRef[]): Promise<LineMaterial[]> {
    if (refs.length === 0) return [];
    const rows = await rowsOf<
      DetailColumns & {
        id: string;
        updateId: string;
        lineNo: number;
        name: string;
        kind: string;
        quantity: string;
        versionNo: number;
      }
    >(
      this.db,
      sql`SELECT ms.id, ms.update_id AS "updateId", ms.line_no AS "lineNo", ms.name, ms.kind,
                 ms.quantity::text AS quantity, ms.version_no AS "versionNo",
                 ms.drum_start::text AS "drumStart", ms.drum_end::text AS "drumEnd",
                 ms.bundle_no AS "bundleNo", ms.tube_colour AS "tubeColour", ms.address
          FROM update_material_state ms
          JOIN jsonb_to_recordset(${JSON.stringify(refs)}::jsonb)
            AS q("updateId" uuid, "lineNo" integer)
            ON q."updateId" = ms.update_id AND q."lineNo" = ms.line_no
          WHERE ms.project_id = ${projectId} AND NOT ms.removed
          ORDER BY ms.update_id, ms.line_no, ms.seq`,
    );
    return rows.map((row) => ({
      id: row.id,
      updateId: row.updateId,
      lineNo: row.lineNo,
      name: row.name,
      kind: MaterialKindSchema.parse(row.kind),
      quantity: toDecimalText(row.quantity),
      details: toDetails(row),
      versionNo: row.versionNo,
    }));
  }

  async cabinetTotals(projectId: string, cabinet: CabinetRef): Promise<PatchCordTotals> {
    const contractId = await contractOf(this.db, projectId);
    const mains =
      contractId === null
        ? new Map<string, string>()
        : await this.groups.mainsOfContract(contractId);
    const [row] = await rowsOf<TotalsRow>(
      this.db,
      sql`${totalsSql({
        projectId,
        where: sql`d.site_id = ${cabinet.siteId} AND ${ELEMENT_CABINET} = ${cabinet.key}`,
        boxItems: boxItemsOf(mains),
      })} SELECT splitters, recorded, boxes FROM totals`,
    );
    return row ? toTotals(row) : { splitters: '0', recorded: '0', boxes: 0 };
  }

  async nextSaveNo(updateId: string): Promise<number> {
    const [row] = await rowsOf<{ next: number }>(
      this.db,
      sql`SELECT (COALESCE(max(save_no), 0) + 1)::int AS next
          FROM update_material_saves WHERE update_id = ${updateId}`,
    );
    return row?.next ?? 1;
  }

  async save(input: Parameters<LineMaterialsStore['save']>[0]): Promise<void> {
    const { projectId, updateId, saveNo } = input;
    await this.db.execute(
      sql`INSERT INTO update_material_saves (project_id, update_id, save_no, saved_by, saved_at)
          VALUES (${projectId}, ${updateId}, ${saveNo}, ${input.userId}, ${input.at.toISOString()})`,
    );
    // One statement each; `seq` follows the order of the list.
    await this.db.execute(
      sql`INSERT INTO update_materials
            (id, project_id, update_id, line_no, name_key, name, unit, kind, specs, main_group)
          SELECT (t.e->>'id')::uuid, ${projectId}::uuid, ${updateId}::uuid,
                 (t.e->>'lineNo')::int, t.e->>'nameKey', t.e->>'name', t.e->>'unit',
                 t.e->>'kind', t.e->'specs', t.e->>'main'
          FROM jsonb_array_elements(${JSON.stringify(input.added)}::jsonb)
               WITH ORDINALITY AS t(e, ord)
          ORDER BY t.ord`,
    );
    const versions = [
      ...input.added.map(({ id, quantity, details }) => ({
        ...details,
        id,
        quantity,
        versionNo: 1,
        removed: false,
      })),
      ...input.versions.map(({ material, quantity, details, removed }) => ({
        ...details,
        id: material.id,
        quantity,
        versionNo: material.versionNo + 1,
        removed,
      })),
    ];
    // Quantities travel as JSON strings: exact numeric, never a float.
    await this.db.execute(
      sql`INSERT INTO update_material_versions
            (material_id, version_no, update_id, save_no, decision_no, removed, quantity,
             drum_start, drum_end, bundle_no, tube_colour, address)
          SELECT (t.e->>'id')::uuid, (t.e->>'versionNo')::int, ${updateId}::uuid, ${saveNo}::int,
                 0, (t.e->>'removed')::boolean, (t.e->>'quantity')::numeric,
                 (t.e->>'drumStart')::numeric, (t.e->>'drumEnd')::numeric,
                 (t.e->>'bundleNo')::int, t.e->>'tubeColour', t.e->>'address'
          FROM jsonb_array_elements(${JSON.stringify(versions)}::jsonb) AS t(e)`,
    );
  }
}
