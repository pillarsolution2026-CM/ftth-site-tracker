import { sql, type SQL } from 'drizzle-orm';

/** cabinetNameKey of the shared package, in SQL. */
export const cabinetKey = (value: SQL): SQL =>
  sql`NULLIF(upper(regexp_replace(${value}, '[[:space:]]', '', 'g')), '')`;

/**
 * The cabinet an element belongs to (ADR-063 part 4), read from the design feature of the update's
 * own revision: a cabinet by its code (any drawing), a Secondary box by its reading cabinet (also
 * once it is a رينج, ADR-097), and any other Secondary element, or a box whose name says no
 * cabinet, by `attrs.zoneCabinet` (absent / null = outside every zone).
 */
export const ELEMENT_CABINET = sql`CASE
  WHEN df.feature_type = 'cabinet' THEN ${cabinetKey(sql`df.code`)}
  WHEN d.drawing_kind <> 'secondary' THEN NULL
  WHEN df.attrs -> 'reading' ->> 'of' = 'box'
       AND jsonb_typeof(df.attrs -> 'reading' -> 'cabinet') = 'string'
    THEN ${cabinetKey(sql`df.attrs -> 'reading' ->> 'cabinet'`)}
  WHEN jsonb_typeof(df.attrs -> 'zoneCabinet') = 'string'
    THEN ${cabinetKey(sql`df.attrs ->> 'zoneCabinet'`)}
END`;
