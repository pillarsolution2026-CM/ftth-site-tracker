-- 0048 ADR-097: the As-Built is the design filled by the recorded work.
--
-- 1. the part of a route each works line was done on; 2. «خلص» ticks; 3. As-Built edits of an
-- element's data (cancel, رينج, number / type / status) and new elements that take work at once;
-- 4. `revision_elements`: the elements of a published drawing as they stand, read by every query
-- that looks up an element of recorded work. The design tables are never touched.

ALTER TABLE sync_operations DROP CONSTRAINT sync_operations_kind_check;
ALTER TABLE sync_operations ADD CONSTRAINT sync_operations_kind_check
  CHECK (kind IN ('execution_update.record', 'asbuilt_edit.record', 'placement_point.propose',
                  'execution_line.correct', 'element_state.set'));

-- The connector marks of a Secondary that do not explain where a single starts.
ALTER TABLE cad_file_corrections DROP CONSTRAINT cad_file_corrections_problem_code_check;
ALTER TABLE cad_file_corrections ADD CONSTRAINT cad_file_corrections_problem_code_check
  CHECK (problem_code IN ('ROUTE_SPLIT', 'RING_LABEL_MISMATCH', 'WRONG_LAYER', 'LABEL_MISSING',
    'LABEL_TYPE_MISMATCH', 'LABEL_LENGTH_MISSING',
    'HANDHOLE_TYPE_MISSING', 'HANDHOLE_TYPE_UNKNOWN', 'HANDHOLE_NOT_DRAWN',
    'BOX_NUMBER_DUPLICATE', 'BOX_NOT_REACHED', 'CABINET_BOX_COUNT_MISMATCH',
    'CABINET_ZONE_MISSING', 'SPARE_CORES_MISMATCH', 'CABLE_SLACK_TOO_SHORT',
    'CABLE_SLACK_TOO_LONG', 'BOX_CABINET_UNKNOWN', 'CABINET_NAME_DUPLICATE',
    'CONNECTOR_SIZE_MISSING', 'SINGLE_START_UNCLEAR'));

-- ---------- 1. the executed part of a route ----------
-- `LinePart` of @ftth/shared, points in the project CRS (metres), checked by the API:
-- {"kind":"whole"} | {"kind":"between","from":[x,y],"to":[x,y]} | {"kind":"point","at":[x,y]}.
-- It says where only; the quantity is what counts. On a correction NULL keeps the part in force.

ALTER TABLE execution_update_lines
  ADD COLUMN part jsonb CHECK (part IS NULL OR part ->> 'kind' IN ('whole', 'between', 'point')),
  ADD CONSTRAINT execution_update_lines_part_work CHECK (part IS NULL OR role = 'work');
ALTER TABLE execution_line_corrections
  ADD COLUMN part jsonb CHECK (part IS NULL OR part ->> 'kind' IN ('whole', 'between', 'point'));

-- The line state carries the part in force (appended: the earlier columns keep their order).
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
       COALESCE(p.odf_ports, l.odf_ports) AS odf_ports,
       COALESCE(q.part, l.part) AS part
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
  ORDER BY z.correction_no DESC LIMIT 1) p ON true
LEFT JOIN LATERAL (
  SELECT w.part FROM execution_line_corrections w
  WHERE w.update_id = l.update_id AND w.line_no = l.line_no AND w.part IS NOT NULL
  ORDER BY w.correction_no DESC LIMIT 1) q ON true;

-- ---------- 2. «خلص» ----------
-- Append-only: the last row the server received for an element and stage is the one in force, and
-- taking a tick back is a new row.

CREATE TABLE element_stage_states (
  id                  uuid PRIMARY KEY,
  project_id          uuid        NOT NULL REFERENCES projects (id),
  client_op_id        uuid        NOT NULL UNIQUE REFERENCES sync_operations (client_op_id),
  feature_id          uuid        NOT NULL,
  design_revision_id  uuid        NOT NULL,
  stage               text        NOT NULL CHECK (stage IN ('civil', 'installation')),
  finished            boolean     NOT NULL,
  -- The route lies in a trench recorded on another one.
  shared_dig          boolean     NOT NULL DEFAULT false,
  user_id             uuid        NOT NULL REFERENCES users (id),
  device_id           uuid        NOT NULL,
  captured_at         timestamptz NOT NULL,   -- device clock (evidence only)
  received_at         timestamptz NOT NULL DEFAULT now(),
  sync_seq            bigint      NOT NULL DEFAULT nextval('execution_sync_seq'),
  CONSTRAINT element_stage_states_feature_fkey
    FOREIGN KEY (project_id, feature_id) REFERENCES features (project_id, id),
  CONSTRAINT element_stage_states_revision_fkey
    FOREIGN KEY (project_id, design_revision_id) REFERENCES design_revisions (project_id, id),
  CONSTRAINT element_stage_states_shared_dig CHECK (stage = 'civil' OR NOT shared_dig)
);
CREATE INDEX element_stage_states_latest_idx
  ON element_stage_states (project_id, feature_id, stage, sync_seq DESC);

CREATE TRIGGER element_stage_states_append_only BEFORE UPDATE OR DELETE ON element_stage_states
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER element_stage_states_no_truncate BEFORE TRUNCATE ON element_stage_states
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();

-- ---------- 3. changes of an element's data, and new elements ----------

-- An element added in the As-Built gets its identity row when the edit arrives, so work can be
-- recorded on it before it is reviewed. `first_revision_id` = the revision it was drawn on.
ALTER TABLE features ADD COLUMN origin text NOT NULL DEFAULT 'design'
  CHECK (origin IN ('design', 'asbuilt'));

ALTER TABLE asbuilt_edits
  -- `add_*`: the drawing layer it is on, its code («1-4/14») and what the drawing would have read on
  -- it (kind, status, reading, zoneCabinet: `design_features.attrs`), set by the API on arrival.
  ADD COLUMN layer text CHECK (length(layer) BETWEEN 1 AND 255),
  ADD COLUMN code text CHECK (length(code) BETWEEN 1 AND 200),
  ADD COLUMN attrs jsonb CHECK (attrs IS NULL OR jsonb_typeof(attrs) = 'object'),
  -- `convert`: what the element becomes. `change`: {code?, kind?, status?}.
  ADD COLUMN convert_to text CHECK (convert_to IN ('box', 'ring')),
  ADD COLUMN changes jsonb CHECK (changes IS NULL OR
    (jsonb_typeof(changes) = 'object' AND changes <> '{}'::jsonb
     AND changes - ARRAY['code', 'kind', 'status'] = '{}'::jsonb)),
  DROP CONSTRAINT asbuilt_edits_kind_check,
  ADD CONSTRAINT asbuilt_edits_kind_check CHECK (kind IN
    ('move', 'reshape', 'add_route', 'add_symbol', 'label',
     'cancel', 'restore', 'convert', 'change')),
  DROP CONSTRAINT asbuilt_edits_shape,
  ADD CONSTRAINT asbuilt_edits_shape CHECK (
    (kind IN ('move', 'add_symbol') AND GeometryType(geom) = 'POINT' AND feature_type <> 'route') OR
    (kind IN ('reshape', 'add_route') AND GeometryType(geom) = 'LINESTRING' AND feature_type = 'route') OR
    (kind = 'label' AND geom IS NULL AND label IS NOT NULL) OR
    (kind IN ('cancel', 'restore', 'convert', 'change') AND geom IS NULL)),
  ADD CONSTRAINT asbuilt_edits_convert CHECK (
    (convert_to IS NOT NULL) = (kind = 'convert')
    AND (convert_to IS NULL OR feature_type IN ('box', 'ring'))),
  ADD CONSTRAINT asbuilt_edits_changes CHECK ((changes IS NOT NULL) = (kind = 'change')),
  ADD CONSTRAINT asbuilt_edits_add_data CHECK (
    kind IN ('add_route', 'add_symbol') OR (layer IS NULL AND code IS NULL AND attrs IS NULL));
CREATE INDEX asbuilt_edits_added_on_idx ON asbuilt_edits (design_revision_id)
  WHERE kind IN ('add_route', 'add_symbol');

-- Approved data: `changes` holds the values in force, `converted_to` is NULL when the type is the
-- design's own. One version for the three (an edit of one makes a pending edit of another stale).
ALTER TABLE asbuilt_features
  ADD COLUMN data_version integer NOT NULL DEFAULT 0 CHECK (data_version >= 0),
  ADD COLUMN data_edit_id uuid,
  ADD COLUMN cancelled boolean NOT NULL DEFAULT false,
  ADD COLUMN converted_to text CHECK (converted_to IN ('box', 'ring')),
  ADD COLUMN changes jsonb CHECK (changes IS NULL OR
    (jsonb_typeof(changes) = 'object' AND changes - ARRAY['code', 'kind', 'status'] = '{}'::jsonb)),
  ADD CONSTRAINT asbuilt_features_data_edit_fkey
    FOREIGN KEY (project_id, data_edit_id) REFERENCES asbuilt_edits (project_id, id),
  ADD CONSTRAINT asbuilt_features_data_version CHECK (
    (data_version = 0) = (data_edit_id IS NULL)
    AND (data_version > 0 OR (NOT cancelled AND converted_to IS NULL AND changes IS NULL))),
  ADD CONSTRAINT asbuilt_features_converted CHECK (
    converted_to IS NULL OR (feature_type IN ('box', 'ring') AND converted_to <> feature_type));

CREATE OR REPLACE FUNCTION asbuilt_features_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.project_id <> OLD.project_id OR NEW.feature_id <> OLD.feature_id
       OR NEW.feature_type <> OLD.feature_type OR NEW.added <> OLD.added THEN
      RAISE EXCEPTION 'asbuilt_features: identity is fixed' USING ERRCODE = 'restrict_violation';
    END IF;
    -- One approval moves a version by exactly one step (security review L1).
    IF NEW.geometry_version NOT IN (OLD.geometry_version, OLD.geometry_version + 1)
       OR NEW.label_version NOT IN (OLD.label_version, OLD.label_version + 1)
       OR NEW.data_version NOT IN (OLD.data_version, OLD.data_version + 1) THEN
      RAISE EXCEPTION 'asbuilt_features: versions move one step at a time' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.data_version = OLD.data_version
       AND (NEW.cancelled, NEW.converted_to, NEW.changes, NEW.data_edit_id)
           IS DISTINCT FROM (OLD.cancelled, OLD.converted_to, OLD.changes, OLD.data_edit_id) THEN
      RAISE EXCEPTION 'asbuilt_features: data changes with its version' USING ERRCODE = 'restrict_violation';
    END IF;
  ELSIF NEW.geometry_version > 1 OR NEW.label_version > 1 OR NEW.data_version > 1 THEN
    RAISE EXCEPTION 'asbuilt_features: a new row starts at version 0 or 1' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.geometry_edit_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM asbuilt_edits e
        WHERE e.project_id = NEW.project_id AND e.id = NEW.geometry_edit_id
          AND e.feature_id = NEW.feature_id AND e.status = 'approved'
          AND e.kind IN ('move', 'reshape', 'add_route', 'add_symbol')
          AND e.approved_version = NEW.geometry_version) THEN
    RAISE EXCEPTION 'asbuilt_features: geometry must come from an approved edit' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.label_edit_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM asbuilt_edits e
        WHERE e.project_id = NEW.project_id AND e.id = NEW.label_edit_id
          AND e.feature_id = NEW.feature_id AND e.status = 'approved'
          AND e.label IS NOT NULL AND e.label = NEW.label
          AND e.approved_version = NEW.label_version) THEN
    RAISE EXCEPTION 'asbuilt_features: label must come from an approved edit' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.data_edit_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM asbuilt_edits e
        WHERE e.project_id = NEW.project_id AND e.id = NEW.data_edit_id
          AND e.feature_id = NEW.feature_id AND e.status = 'approved'
          AND e.approved_version = NEW.data_version
          AND CASE e.kind
                WHEN 'cancel' THEN NEW.cancelled
                WHEN 'restore' THEN NOT NEW.cancelled
                WHEN 'convert' THEN COALESCE(NEW.converted_to, NEW.feature_type) = e.convert_to
                WHEN 'change' THEN NEW.changes @> e.changes
                ELSE false
              END) THEN
    RAISE EXCEPTION 'asbuilt_features: data must come from an approved edit' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- An edit of an added element waits for the element itself to be approved, although it has its
-- identity from the start.
CREATE OR REPLACE FUNCTION asbuilt_edits_target_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  known_type text;
BEGIN
  IF NEW.kind IN ('add_route', 'add_symbol') THEN
    IF EXISTS (SELECT 1 FROM features f WHERE f.id = NEW.feature_id) THEN
      RAISE EXCEPTION 'asbuilt_edits: an added feature needs a new id' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  SELECT f.feature_type INTO known_type
    FROM features f
   WHERE f.project_id = NEW.project_id AND f.id = NEW.feature_id
     AND (f.origin = 'design' OR EXISTS (
           SELECT 1 FROM asbuilt_features a
            WHERE a.project_id = f.project_id AND a.feature_id = f.id AND a.added));
  IF known_type IS NULL THEN
    RAISE EXCEPTION 'asbuilt_edits: unknown feature %', NEW.feature_id USING ERRCODE = 'foreign_key_violation';
  ELSIF known_type <> NEW.feature_type THEN
    RAISE EXCEPTION 'asbuilt_edits: feature type mismatch' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- Elements added before this migration: their identity, and the code their label gave them.
INSERT INTO features (id, project_id, feature_type, first_revision_id, origin)
SELECT e.feature_id, e.project_id, e.feature_type, e.design_revision_id, 'asbuilt'
FROM asbuilt_edits e WHERE e.kind IN ('add_route', 'add_symbol');

-- ---------- 4. the elements of a published drawing as they stand ----------

-- What the drawing would have read on an element after its approved changes: the attrs of the
-- design with the kind, status, number and cabinet it was really built with.
CREATE FUNCTION built_attrs(base_type text, attrs jsonb, changes jsonb, converted_to text)
  RETURNS jsonb LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  out     jsonb := attrs;
  code    text  := changes ->> 'code';
  reading jsonb := attrs -> 'reading';
BEGIN
  IF changes ? 'kind' THEN out := out || jsonb_build_object('kind', changes -> 'kind'); END IF;
  IF changes ? 'status' THEN out := out || jsonb_build_object('status', changes -> 'status'); END IF;
  IF jsonb_typeof(reading) = 'object' THEN
    IF code IS NOT NULL THEN
      reading := reading || CASE base_type
        -- «1-4/14» → 14. Its cabinet is the one its way comes from: a number never moves it.
        WHEN 'box' THEN jsonb_build_object('number', regexp_replace(code, '^.*/', ''))
        WHEN 'hhi' THEN jsonb_build_object('number', code)
        ELSE '{}'::jsonb END;
    END IF;
    IF base_type = 'hhi' AND changes ? 'kind' THEN
      reading := reading || jsonb_build_object('type', changes -> 'kind', 'typeText', changes -> 'kind');
    END IF;
    out := out || jsonb_build_object('reading', reading);
  END IF;
  IF converted_to = 'ring' THEN
    -- A رينج has no box to read: its cabinet stays, as every other element has it.
    out := (out - 'reading') || jsonb_build_object('zoneCabinet', reading -> 'cabinet');
  ELSIF converted_to = 'box' THEN
    out := out || jsonb_build_object('reading', jsonb_build_object(
      'of', 'box', 'cabinet', out -> 'zoneCabinet',
      'number', to_jsonb(regexp_replace(code, '^.*/', '')),
      'cableCores', NULL, 'cableLengthM', NULL, 'shape', NULL, 'boxType', NULL,
      'texts', '{}'::jsonb));
  END IF;
  RETURN out;
END;
$$;

-- The columns of `design_features`, in its order, so a reader changes only the table it names:
-- every element of the revision under its approved data changes, and, on a published revision, the
-- elements added in the As-Built of its drawing on it or on an earlier one (not rejected).
-- A cabinet keeps the name of the design here: it is what ties its boxes and its other drawing to it.
-- Geometry: the design's own (the approved As-Built shape is `asbuilt_features.geom`), except an
-- added element, which has no design.
CREATE VIEW revision_elements AS
SELECT df.revision_id, df.feature_id, df.project_id,
       COALESCE(a.converted_to, df.feature_type) AS feature_type,
       CASE WHEN df.feature_type = 'cabinet' THEN df.code
            ELSE COALESCE(a.changes ->> 'code', df.code) END AS code,
       df.layer, df.block_name, df.source_kind, df.source_handle, df.geom, df.length_m,
       CASE WHEN COALESCE(a.data_version, 0) = 0 THEN df.attrs
            ELSE built_attrs(df.feature_type, df.attrs, COALESCE(a.changes, '{}'::jsonb), a.converted_to)
       END AS attrs,
       df.drawn_area,
       'design'::text AS origin,
       COALESCE(a.cancelled, false) AS cancelled,
       false AS pending_add
FROM design_features df
LEFT JOIN asbuilt_features a ON a.project_id = df.project_id AND a.feature_id = df.feature_id
UNION ALL
SELECT r.id, e.feature_id, e.project_id,
       COALESCE(a.converted_to, e.feature_type),
       COALESCE(a.changes ->> 'code', e.code, e.label),
       COALESCE(e.layer, ''), NULL::text,
       CASE WHEN e.kind = 'add_route' THEN 'curve' ELSE 'insert' END,
       'asbuilt:' || e.feature_id::text,
       COALESCE(a.geom, e.geom),
       CASE WHEN e.feature_type = 'route'
            THEN round(ST_Length(COALESCE(a.geom, e.geom))::numeric, 3)::numeric(14, 3) END,
       CASE WHEN COALESCE(a.data_version, 0) = 0 THEN COALESCE(e.attrs, '{}'::jsonb)
            ELSE built_attrs(e.feature_type, COALESCE(e.attrs, '{}'::jsonb),
                             COALESCE(a.changes, '{}'::jsonb), a.converted_to)
       END,
       NULL::geometry,
       'added'::text,
       COALESCE(a.cancelled, false),
       e.status = 'pending'
FROM asbuilt_edits e
JOIN design_revisions ar ON ar.project_id = e.project_id AND ar.id = e.design_revision_id
JOIN design_revisions r ON r.project_id = ar.project_id AND r.drawing_id = ar.drawing_id
  AND r.rev_no >= ar.rev_no AND r.status = 'published'
LEFT JOIN asbuilt_features a ON a.project_id = e.project_id AND a.feature_id = e.feature_id
WHERE e.kind IN ('add_route', 'add_symbol') AND e.status <> 'rejected';

COMMENT ON VIEW revision_elements IS
  'ADR-097: the elements of a revision as they stand (design + approved data changes + added). Read it, not design_features, wherever recorded work meets its element.';
