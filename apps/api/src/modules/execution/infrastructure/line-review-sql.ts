import type { LineReviewState } from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { toDecimalText } from '../../../common/decimal-text.js';

/**
 * ADR-063 parts 4 and 6: the line (alias `ls`) is in the latest version of an issued client or
 * contractor certificate; its decision is locked from then on.
 */
export const IN_CERTIFICATE_SQL: SQL = sql`(EXISTS (
  SELECT 1 FROM client_certificate_sources_in_force cs
  WHERE cs.update_id = ls.update_id AND cs.line_no = ls.line_no) OR EXISTS (
  SELECT 1 FROM contractor_certificate_sources_in_force ks
  WHERE ks.update_id = ls.update_id AND ks.line_no = ls.line_no))`;

/**
 * ADR-063: the review state of one line as JSON, read from the view `execution_line_state`
 * (alias `ls`) with its decision and correction history. Names are resolved here.
 */
export const REVIEW_STATE_JSON: SQL = sql`json_build_object(
  'updateId', ls.update_id,
  'lineNo', ls.line_no,
  'status', ls.status,
  'quantity', ls.quantity::text,
  'recordedQuantity', ls.recorded_quantity::text,
  'decisionCount', ls.decision_count,
  'correctionCount', ls.correction_count,
  'inCertificate', ${IN_CERTIFICATE_SQL},
  'reason', (SELECT x.reason FROM execution_line_decisions x
             WHERE x.update_id = ls.update_id AND x.line_no = ls.line_no
               AND ls.status IN ('rejected', 'returned')
             ORDER BY x.decision_no DESC LIMIT 1),
  'decisions', (SELECT COALESCE(json_agg(json_build_object(
                    'decisionNo', x.decision_no, 'decision', x.decision, 'reason', x.reason,
                    'decidedByName', usr.display_name, 'decidedAt', x.decided_at)
                  ORDER BY x.decision_no), '[]')
                FROM execution_line_decisions x JOIN users usr ON usr.id = x.decided_by
                WHERE x.update_id = ls.update_id AND x.line_no = ls.line_no),
  'corrections', (SELECT COALESCE(json_agg(json_build_object(
                    'correctionNo', y.correction_no, 'quantityBefore', y.quantity_before::text,
                    'quantityAfter', y.quantity_after::text, 'note', y.note,
                    'correctedByName', usr.display_name, 'correctedAt', y.corrected_at)
                  ORDER BY y.correction_no), '[]')
                FROM execution_line_corrections y JOIN users usr ON usr.id = y.corrected_by
                WHERE y.update_id = ls.update_id AND y.line_no = ls.line_no))`;

export interface ReviewStateRow {
  updateId: string;
  lineNo: number;
  status: LineReviewState['status'];
  quantity: string;
  recordedQuantity: string;
  decisionCount: number;
  correctionCount: number;
  /** Absent in rows read before part 4 (treated as false). */
  inCertificate?: boolean;
  reason: string | null;
  decisions: {
    decisionNo: number;
    decision: LineReviewState['decisions'][number]['decision'];
    reason: string | null;
    decidedByName: string;
    decidedAt: string;
  }[];
  corrections: {
    correctionNo: number;
    quantityBefore: string;
    quantityAfter: string;
    note: string | null;
    correctedByName: string;
    correctedAt: string;
  }[];
}

const iso = (value: string): string => new Date(value).toISOString();

export function mapReviewState(row: ReviewStateRow): LineReviewState {
  return {
    updateId: row.updateId,
    lineNo: row.lineNo,
    status: row.status,
    quantity: toDecimalText(row.quantity),
    recordedQuantity: toDecimalText(row.recordedQuantity),
    decisionCount: row.decisionCount,
    correctionCount: row.correctionCount,
    reason: row.reason,
    inCertificate: row.inCertificate === true,
    decisions: row.decisions.map((entry) => ({ ...entry, decidedAt: iso(entry.decidedAt) })),
    corrections: row.corrections.map((entry) => ({
      ...entry,
      quantityBefore: toDecimalText(entry.quantityBefore),
      quantityAfter: toDecimalText(entry.quantityAfter),
      correctedAt: iso(entry.correctedAt),
    })),
  };
}
