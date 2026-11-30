import {
  MaterialKindSchema,
  MaterialSpecsSchema,
  type InstalledMaterial,
  type MaterialDetails,
  type MaterialRow,
} from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { toDecimalText, toDecimalTextOrNull } from '../../../common/decimal-text.js';
import type { DbHandle } from '../../../db/db.module.js';
import { rowsOf } from '../../../db/sql.js';
import { buildBaseList, buildRows } from '../domain/materials-lists.js';
import { DrizzleMaterialsQueries } from './drizzle-materials.repository.js';

export interface DetailColumns {
  drumStart: string | null;
  drumEnd: string | null;
  bundleNo: number | null;
  tubeColour: string | null;
  address: string | null;
}

export const toDetails = (row: DetailColumns): MaterialDetails => ({
  drumStart: toDecimalTextOrNull(row.drumStart),
  drumEnd: toDecimalTextOrNull(row.drumEnd),
  bundleNo: row.bundleNo,
  tubeColour: row.tubeColour,
  address: row.address,
});

/**
 * The materials of one line (alias `ls`) as JSON, in recording order, each with every version
 * (removed ones too: see `installedMaterials`).
 */
export const LINE_MATERIALS_JSON: SQL = sql`(
  SELECT COALESCE(json_agg(json_build_object(
      'id', m.id, 'name', m.name, 'unit', m.unit, 'kind', m.kind, 'specs', m.specs,
      'main', m.main_group,
      'versions', (SELECT json_agg(json_build_object(
          'versionNo', v.version_no, 'removed', v.removed, 'quantity', v.quantity::text,
          'drumStart', v.drum_start::text, 'drumEnd', v.drum_end::text, 'bundleNo', v.bundle_no,
          'tubeColour', v.tube_colour, 'address', v.address,
          'savedByName', usr.display_name, 'savedAt', sv.saved_at) ORDER BY v.version_no)
        FROM update_material_versions v
        JOIN update_material_saves sv ON sv.update_id = v.update_id AND sv.save_no = v.save_no
        JOIN users usr ON usr.id = sv.saved_by
        WHERE v.material_id = m.id)) ORDER BY m.seq), '[]')
  FROM update_materials m WHERE m.update_id = ls.update_id AND m.line_no = ls.line_no)`;

export interface MaterialJson {
  id: string;
  name: string;
  unit: string;
  kind: string;
  specs: unknown;
  main: string;
  versions: (DetailColumns & {
    versionNo: number;
    removed: boolean;
    quantity: string;
    savedByName: string;
    savedAt: string;
  })[];
}

/** The materials in force (removed ones out) with their history. */
export function installedMaterials(rows: readonly MaterialJson[]): InstalledMaterial[] {
  return rows.flatMap((row) => {
    const last = row.versions.at(-1);
    if (last === undefined || last.removed) return [];
    return [
      {
        id: row.id,
        name: row.name,
        unit: row.unit,
        kind: MaterialKindSchema.parse(row.kind),
        specs: MaterialSpecsSchema.parse(row.specs),
        main: row.main,
        quantity: toDecimalText(last.quantity),
        details: toDetails(last),
        versions: row.versions.map((version) => ({
          versionNo: version.versionNo,
          quantity: toDecimalText(version.quantity),
          details: toDetails(version),
          removed: version.removed,
          savedByName: version.savedByName,
          savedAt: new Date(version.savedAt).toISOString(),
        })),
      },
    ];
  });
}

export async function contractOf(db: DbHandle, projectId: string): Promise<string | null> {
  const [project] = await rowsOf<{ contract_id: string | null }>(
    db,
    sql`SELECT contract_id FROM projects WHERE id = ${projectId}`,
  );
  return project?.contract_id ?? null;
}

/** The materials list in force of the project's contract: its own sheet, else the base list. */
export async function projectMaterials(db: DbHandle, projectId: string): Promise<MaterialRow[]> {
  const contractId = await contractOf(db, projectId);
  if (contractId === null) return [];
  const lists = new DrizzleMaterialsQueries(db);
  const sheet = await lists.contractSheet(contractId);
  const entries = sheet ? sheet.entries : buildBaseList(await lists.baseChanges());
  return buildRows(entries, await lists.choices(), null);
}
