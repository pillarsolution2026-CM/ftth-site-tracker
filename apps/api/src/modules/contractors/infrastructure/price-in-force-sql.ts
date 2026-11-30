import { sql, type SQL } from 'drizzle-orm';

/**
 * A contractor line's price in force on a day (ADR-052 P3-5): a subquery of one row with the
 * column `unit_price`, for a LATERAL join. The contractor's portal and the contractor certificate
 * both use it, so they can never show different prices.
 *
 * The latest price starting on or before the day. ADR-057: no work predates his registration (his
 * first price), so the first-price fallback is only a guard.
 */
export function priceInForceSql(contractorLineId: SQL, day: SQL): SQL {
  return sql`(
      SELECT p.unit_price FROM contractor_line_prices p
      WHERE p.contractor_line_id = ${contractorLineId}
      ORDER BY (p.effective_from > ${day}),
               CASE WHEN p.effective_from <= ${day} THEN p.effective_from END DESC,
               p.effective_from ASC
      LIMIT 1
    )`;
}
