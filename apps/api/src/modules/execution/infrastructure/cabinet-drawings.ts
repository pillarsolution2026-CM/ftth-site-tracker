import { sql } from 'drizzle-orm';
import type { DbHandle } from '../../../db/db.module.js';
import { rowsOf } from '../../../db/sql.js';
import { revisionElements } from '../../../db/revision-elements.js';

/** ADR-058: the cabinet of the same name and site has non-rejected work on another drawing. */
export async function cabinetTakenByOtherDrawing(
  db: DbHandle,
  projectId: string,
  revisionId: string,
  featureId: string,
): Promise<boolean> {
  // Name key = `cabinetNameKey` of @ftth/shared: trimmed, upper case, no whitespace. A cabinet
  // without a name matches nothing (publishing already refuses unnamed shared cabinets).
  const [row] = await rowsOf<{ taken: boolean }>(
    db,
    sql`WITH mine AS (
          SELECT upper(regexp_replace(df.code, '[[:space:]]', '', 'g')) AS name_key,
                 r.drawing_id, d.site_id
          FROM revision_elements df
          JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
          JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
          WHERE df.project_id = ${projectId} AND df.revision_id = ${revisionId}
            AND df.feature_id = ${featureId} AND df.feature_type = 'cabinet'
            AND df.code IS NOT NULL
        )
        SELECT EXISTS (
          SELECT 1
          FROM mine
          JOIN execution_updates u ON u.project_id = ${projectId}
          JOIN design_revisions ur ON ur.project_id = u.project_id AND ur.id = u.design_revision_id
          JOIN site_drawings ud ON ud.project_id = ur.project_id AND ud.id = ur.drawing_id
          JOIN ${revisionElements(sql`u.design_revision_id`, sql`u.feature_id`)} uf ON true
          WHERE u.feature_type = 'cabinet' AND u.status <> 'rejected'
            AND ur.drawing_id <> mine.drawing_id
            AND ud.site_id IS NOT DISTINCT FROM mine.site_id
            AND uf.code IS NOT NULL
            AND upper(regexp_replace(uf.code, '[[:space:]]', '', 'g')) = mine.name_key
        ) AS taken`,
  );
  return row?.taken === true;
}
