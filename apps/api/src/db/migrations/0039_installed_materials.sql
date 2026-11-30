-- 0039 Phase 5 part 7-B (ADR-065): materials installed with the recorded works.
-- All append-only: a line keeps the name / unit / kind / specs / group it was recorded with; its
-- quantity and details come from its last version, its status from its decisions.

CREATE TABLE update_materials (
  id          uuid PRIMARY KEY,
  seq         bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  project_id  uuid NOT NULL,
  update_id   uuid NOT NULL,
  name_key    text NOT NULL CHECK (btrim(name_key) <> '' AND length(name_key) <= 600),
  name        text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 300),
  unit        text NOT NULL CHECK (btrim(unit) <> '' AND length(unit) <= 40),
  kind        text NOT NULL CHECK (kind ~ '^[a-z_]{1,40}$'),
  specs       jsonb NOT NULL CHECK (jsonb_typeof(specs) = 'object'),
  main_group  text NOT NULL CHECK (btrim(main_group) <> '' AND length(main_group) <= 80),
  CONSTRAINT update_materials_update_fkey
    FOREIGN KEY (project_id, update_id) REFERENCES execution_updates (project_id, id)
);
CREATE INDEX update_materials_update_idx ON update_materials (project_id, update_id);

-- One row per accepted save of an update's materials (its optimistic lock counts these rows and
-- the decisions).
CREATE TABLE update_material_saves (
  project_id uuid NOT NULL,
  update_id  uuid NOT NULL,
  save_no    integer NOT NULL CHECK (save_no >= 1),
  saved_by   uuid NOT NULL REFERENCES users (id),
  saved_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (update_id, save_no),
  CONSTRAINT update_material_saves_update_fkey
    FOREIGN KEY (project_id, update_id) REFERENCES execution_updates (project_id, id)
);

-- `decision_no` = the line's decision count when it was saved: a version saved after the decision
-- in force (>=) makes the line pending again.
CREATE TABLE update_material_versions (
  material_id uuid NOT NULL REFERENCES update_materials (id),
  version_no  integer NOT NULL CHECK (version_no >= 1),
  update_id   uuid NOT NULL,
  save_no     integer NOT NULL,
  decision_no integer NOT NULL CHECK (decision_no >= 0),
  removed     boolean NOT NULL DEFAULT false,
  quantity    numeric(18, 4) NOT NULL CHECK (quantity > 0),
  drum_start  numeric(18, 4) CHECK (drum_start >= 0),
  drum_end    numeric(18, 4) CHECK (drum_end >= 0),
  bundle_no   integer CHECK (bundle_no BETWEEN 1 AND 999),
  tube_colour text CHECK (btrim(tube_colour) <> '' AND length(tube_colour) <= 60),
  address     text CHECK (btrim(address) <> '' AND length(address) <= 300),
  PRIMARY KEY (material_id, version_no),
  CONSTRAINT update_material_versions_save_fkey
    FOREIGN KEY (update_id, save_no) REFERENCES update_material_saves (update_id, save_no),
  CONSTRAINT update_material_versions_drum CHECK (
    (drum_start IS NULL) = (drum_end IS NULL)
    AND (drum_start IS NULL OR abs(drum_end - drum_start) = quantity))
);

CREATE TABLE update_material_decisions (
  material_id uuid NOT NULL REFERENCES update_materials (id),
  decision_no integer NOT NULL CHECK (decision_no >= 1),
  version_no  integer NOT NULL,
  decision    text NOT NULL CHECK (decision IN ('approve', 'reject', 'return')),
  reason      text CHECK (length(reason) <= 2000),
  decided_by  uuid NOT NULL REFERENCES users (id),
  decided_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (material_id, decision_no),
  CONSTRAINT update_material_decisions_version_fkey
    FOREIGN KEY (material_id, version_no) REFERENCES update_material_versions (material_id, version_no),
  CONSTRAINT update_material_decisions_reason CHECK (decision = 'approve' OR reason IS NOT NULL)
);

-- One row per material line; `removed` lines count nowhere.
CREATE VIEW update_material_state AS
SELECT m.id, m.seq, m.project_id, m.update_id, m.name_key, m.name, m.unit, m.kind, m.specs,
       m.main_group, v.version_no, v.removed, v.quantity, v.drum_start, v.drum_end, v.bundle_no,
       v.tube_colour, v.address, COALESCE(d.decision_no, 0) AS decision_count,
       CASE
         WHEN d.decision IS NULL THEN 'pending'
         WHEN d.decision = 'approve' THEN 'approved'
         WHEN d.decision = 'reject' THEN 'rejected'
         WHEN v.decision_no >= d.decision_no THEN 'pending'
         ELSE 'returned'
       END AS status
FROM update_materials m
JOIN LATERAL (
  SELECT x.* FROM update_material_versions x
  WHERE x.material_id = m.id ORDER BY x.version_no DESC LIMIT 1) v ON true
LEFT JOIN LATERAL (
  SELECT y.decision, y.decision_no FROM update_material_decisions y
  WHERE y.material_id = m.id ORDER BY y.decision_no DESC LIMIT 1) d ON true;

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['update_materials', 'update_material_saves',
                              'update_material_versions', 'update_material_decisions'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation()', name || '_append_only', name);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation()', name || '_no_truncate', name);
  END LOOP;
END $$;
