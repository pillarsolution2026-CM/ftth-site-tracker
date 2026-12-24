-- ADR-085 (owner 2026-12-24): the supervisor records by hand where a box's cable lands in the
-- cabinet — ODF, cassette, ports from–to (`odf-ports.ts` in @ftth/shared, checked by the API).
-- The cross-connection sheet writes these and no longer computes the ODF2 ports.
--
-- `odf_ports` is a JSON array of {odf, cassette, from, to}; NULL = none recorded. On a correction
-- NULL keeps the ports in force (an older phone sends none) and `[]` removes them.

ALTER TABLE execution_update_lines
  ADD COLUMN odf_ports jsonb CHECK (odf_ports IS NULL OR jsonb_typeof(odf_ports) = 'array');
ALTER TABLE execution_line_corrections
  ADD COLUMN odf_ports jsonb CHECK (odf_ports IS NULL OR jsonb_typeof(odf_ports) = 'array');

-- The line state carries the ports in force (appended: the earlier columns keep their order):
-- the latest correction that sent ports, else the recorded ones.
CREATE OR REPLACE VIEW execution_line_state AS
SELECT l.project_id, l.update_id, l.line_no, l.role, l.work_order_item_id, l.contractor_line_id,
       COALESCE(c.quantity_after, l.quantity) AS quantity,
       l.quantity AS recorded_quantity,
       COALESCE(d.decision_no, 0) AS decision_count,
       COALESCE(c.correction_no, 0) AS correction_count,
       CASE
         WHEN d.decision IS NULL THEN 'pending'
         WHEN d.decision = 'approve' THEN 'approved'
         WHEN d.decision = 'reject' THEN 'rejected'
         WHEN c.decision_no >= d.decision_no THEN 'pending'
         ELSE 'returned'
       END AS status,
       l.own_scope_key,
       COALESCE(p.odf_ports, l.odf_ports) AS odf_ports
FROM execution_update_lines l
LEFT JOIN LATERAL (
  SELECT x.decision, x.decision_no FROM execution_line_decisions x
  WHERE x.update_id = l.update_id AND x.line_no = l.line_no
  ORDER BY x.decision_no DESC LIMIT 1) d ON true
LEFT JOIN LATERAL (
  SELECT y.quantity_after, y.correction_no, y.decision_no FROM execution_line_corrections y
  WHERE y.update_id = l.update_id AND y.line_no = l.line_no
  ORDER BY y.correction_no DESC LIMIT 1) c ON true
LEFT JOIN LATERAL (
  SELECT z.odf_ports FROM execution_line_corrections z
  WHERE z.update_id = l.update_id AND z.line_no = l.line_no AND z.odf_ports IS NOT NULL
  ORDER BY z.correction_no DESC LIMIT 1) p ON true;
