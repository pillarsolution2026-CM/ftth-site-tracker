import { sql } from 'drizzle-orm';
import { contractItemMains } from '../../../db/contract-main-groups.js';
import type { DbHandle } from '../../../db/db.module.js';
import { cabinetKey } from '../../../db/element-cabinet.js';
import { inScope } from '../../../db/recorded-updates.js';
import { revisionElements } from '../../../db/revision-elements.js';
import { rowsOf } from '../../../db/sql.js';
import type { ExecutionScope } from '../../execution/application/ports.js';
import type {
  CabinetMaterialsQueries,
  CabinetTotals,
} from '../application/installed-materials.ports.js';
import { boxItemsOf, totalsSql, toTotals, type TotalsRow } from './cabinet-totals-sql.js';
import { contractOf } from './line-materials-sql.js';

export class DrizzleCabinetMaterialsQueries implements CabinetMaterialsQueries {
  constructor(private readonly db: DbHandle) {}

  async allCabinetTotals(projectId: string, scope: ExecutionScope): Promise<CabinetTotals[]> {
    const contractId = await contractOf(this.db, projectId);
    const mains =
      contractId === null
        ? undefined
        : (await contractItemMains(this.db, contractId)).get(contractId);
    const rows = await rowsOf<
      TotalsRow & { site_id: string; site_name: string; cabinet_name: string }
    >(
      this.db,
      // The name as drawn (a cabinet symbol of the site), else the key its boxes are read with.
      sql`${totalsSql({
        projectId,
        where: inScope(scope),
        boxItems: boxItemsOf(mains ?? new Map()),
      })}
          SELECT t.site_id, s.name AS site_name, t.splitters, t.recorded, t.boxes,
                 COALESCE((
                   SELECT btrim(df.code)
                   FROM site_drawings d
                   JOIN design_revisions r ON r.project_id = d.project_id AND r.drawing_id = d.id
                   JOIN ${revisionElements(sql`r.id`)} df ON true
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
}
