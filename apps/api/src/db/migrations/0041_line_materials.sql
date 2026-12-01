-- 0041 ADR-066: a material belongs to a works line and follows its review.

ALTER TABLE update_materials ADD COLUMN line_no integer;
-- Trial data of 0039 (recorded on the update as a whole) goes to its first work line.
ALTER TABLE update_materials DISABLE TRIGGER update_materials_append_only;
UPDATE update_materials m
SET line_no = (SELECT min(l.line_no) FROM execution_update_lines l
               WHERE l.update_id = m.update_id AND l.role = 'work');
ALTER TABLE update_materials ENABLE TRIGGER update_materials_append_only;
ALTER TABLE update_materials
  ALTER COLUMN line_no SET NOT NULL,
  ADD CONSTRAINT update_materials_line_fkey
    FOREIGN KEY (update_id, line_no) REFERENCES execution_update_lines (update_id, line_no);
CREATE INDEX update_materials_line_idx ON update_materials (update_id, line_no);

-- update_material_decisions is kept as history and no longer read; the status is the line's.
-- `decision_no` of a version is 0 from now on.
DROP VIEW update_material_state;
CREATE VIEW update_material_state AS
SELECT m.id, m.seq, m.project_id, m.update_id, m.line_no, m.name_key, m.name, m.unit, m.kind,
       m.specs, m.main_group, v.version_no, v.removed, v.quantity, v.drum_start, v.drum_end,
       v.bundle_no, v.tube_colour, v.address, ls.status
FROM update_materials m
JOIN execution_line_state ls ON ls.update_id = m.update_id AND ls.line_no = m.line_no
JOIN LATERAL (
  SELECT x.* FROM update_material_versions x
  WHERE x.material_id = m.id ORDER BY x.version_no DESC LIMIT 1) v ON true;
