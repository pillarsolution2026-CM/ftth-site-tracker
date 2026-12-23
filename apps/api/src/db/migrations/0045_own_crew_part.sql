-- ADR-083 (owner 2026-12-23): a work-order line its contractors split by scope (تركيب / لحام …)
-- counts for the client once per element, when every part is done; the own crew («الشركة نفسها»)
-- names the part it did. `own_scope` is the scope as written on the line's contractor lines,
-- `own_scope_key` its comparison key (`scopeKeyOf` in @ftth/shared), both set by the API.

ALTER TABLE execution_update_lines
  ADD COLUMN own_scope text CHECK (btrim(own_scope) <> '' AND length(own_scope) <= 200),
  ADD COLUMN own_scope_key text CHECK (own_scope_key <> '' AND length(own_scope_key) <= 200),
  ADD CONSTRAINT execution_update_lines_own_scope_pair
    CHECK ((own_scope IS NULL) = (own_scope_key IS NULL)),
  ADD CONSTRAINT execution_update_lines_own_scope_self
    CHECK (own_scope IS NULL OR performer = 'self');

-- Once per performer inside one update: the own crew once per part.
DROP INDEX execution_update_lines_item_key;
CREATE UNIQUE INDEX execution_update_lines_item_key
  ON execution_update_lines (
    update_id, role, work_order_item_id, COALESCE(performer, ''),
    COALESCE(contractor_line_id, '00000000-0000-0000-0000-000000000000'),
    COALESCE(own_scope_key, ''));

-- The line state carries the own crew's part (appended: the earlier columns keep their order).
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
       l.own_scope_key
FROM execution_update_lines l
LEFT JOIN LATERAL (
  SELECT x.decision, x.decision_no FROM execution_line_decisions x
  WHERE x.update_id = l.update_id AND x.line_no = l.line_no
  ORDER BY x.decision_no DESC LIMIT 1) d ON true
LEFT JOIN LATERAL (
  SELECT y.quantity_after, y.correction_no, y.decision_no FROM execution_line_corrections y
  WHERE y.update_id = l.update_id AND y.line_no = l.line_no
  ORDER BY y.correction_no DESC LIMIT 1) c ON true;
