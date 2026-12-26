-- 0049 ADR-097: the As-Built numbers a client certificate gives, and the drawing files.
--
-- 1. the numbers of the boxes and رينج of a certificate version, frozen with it; 2. `revision_elements`
-- reads the number in force; 3. a DXF export carries the drawing model the API built, and may be the
-- drawing of a certificate version.

-- ---------- 1. the numbers ----------

-- The numbers the PM changed by hand on a draft: [{featureId, number}]; the others are proposed
-- live. An issued version has its own frozen rows below.
ALTER TABLE client_certificates
  ADD COLUMN numbers jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(numbers) = 'array');

CREATE TABLE client_certificate_numbers (
  certificate_id  uuid     NOT NULL,
  project_id      uuid     NOT NULL,
  version         integer  NOT NULL,
  feature_id      uuid     NOT NULL,
  site_id         uuid     NOT NULL,
  cabinet_name    text     NOT NULL CHECK (btrim(cabinet_name) <> ''),
  kind            text     NOT NULL CHECK (kind IN ('box', 'ring')),
  plan_code       text,
  number          integer  NOT NULL CHECK (number BETWEEN 1 AND 9999),
  -- As written: «1-4/3», «R2».
  code            text     NOT NULL CHECK (length(code) BETWEEN 1 AND 200),
  PRIMARY KEY (certificate_id, version, feature_id),
  CONSTRAINT client_certificate_numbers_once
    UNIQUE (certificate_id, version, site_id, cabinet_name, kind, number),
  CONSTRAINT client_certificate_numbers_version_fkey
    FOREIGN KEY (certificate_id, version) REFERENCES client_certificate_versions (certificate_id, version),
  CONSTRAINT client_certificate_numbers_feature_fkey
    FOREIGN KEY (project_id, feature_id) REFERENCES features (project_id, id)
);
CREATE INDEX client_certificate_numbers_feature_idx ON client_certificate_numbers (feature_id);
CREATE TRIGGER client_certificate_numbers_open BEFORE INSERT ON client_certificate_numbers
  FOR EACH ROW EXECUTE FUNCTION client_certificate_version_open();
CREATE TRIGGER client_certificate_numbers_append_only
  BEFORE UPDATE OR DELETE ON client_certificate_numbers
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER client_certificate_numbers_no_truncate
  BEFORE TRUNCATE ON client_certificate_numbers
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();

-- The number an element carries now: of the certificate version made last among the latest version
-- of each certificate. Asked for one element at a time (index above).
CREATE FUNCTION built_number(element uuid) RETURNS text LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT n.code
  FROM client_certificate_numbers n
  JOIN client_certificates c ON c.id = n.certificate_id AND c.version = n.version
  JOIN client_certificate_versions v ON v.certificate_id = n.certificate_id AND v.version = n.version
  WHERE n.feature_id = element AND c.status <> 'draft'
  ORDER BY v.created_at DESC, n.certificate_id DESC
  LIMIT 1
$$;

-- ---------- 2. the elements read their number ----------

-- As in 0048, with the certificate's number over every other one: it is given last.
CREATE OR REPLACE VIEW revision_elements AS
SELECT df.revision_id, df.feature_id, df.project_id,
       COALESCE(a.converted_to, df.feature_type) AS feature_type,
       CASE WHEN df.feature_type = 'cabinet' THEN df.code
            ELSE COALESCE(n.code, a.changes ->> 'code', df.code) END AS code,
       df.layer, df.block_name, df.source_kind, df.source_handle, df.geom, df.length_m,
       CASE WHEN COALESCE(a.data_version, 0) = 0 AND n.code IS NULL THEN df.attrs
            ELSE built_attrs(df.feature_type, df.attrs,
                             COALESCE(a.changes, '{}'::jsonb)
                               || CASE WHEN n.code IS NULL THEN '{}'::jsonb
                                       ELSE jsonb_build_object('code', n.code) END,
                             a.converted_to)
       END AS attrs,
       df.drawn_area,
       'design'::text AS origin,
       COALESCE(a.cancelled, false) AS cancelled,
       false AS pending_add
FROM design_features df
LEFT JOIN asbuilt_features a ON a.project_id = df.project_id AND a.feature_id = df.feature_id
LEFT JOIN LATERAL (
  SELECT built_number(df.feature_id) AS code
  WHERE df.feature_type IN ('box', 'ring')) n ON true
UNION ALL
SELECT r.id, e.feature_id, e.project_id,
       COALESCE(a.converted_to, e.feature_type),
       COALESCE(n.code, a.changes ->> 'code', e.code, e.label),
       COALESCE(e.layer, ''), NULL::text,
       CASE WHEN e.kind = 'add_route' THEN 'curve' ELSE 'insert' END,
       'asbuilt:' || e.feature_id::text,
       COALESCE(a.geom, e.geom),
       CASE WHEN e.feature_type = 'route'
            THEN round(ST_Length(COALESCE(a.geom, e.geom))::numeric, 3)::numeric(14, 3) END,
       CASE WHEN COALESCE(a.data_version, 0) = 0 AND n.code IS NULL
            THEN COALESCE(e.attrs, '{}'::jsonb)
            ELSE built_attrs(e.feature_type, COALESCE(e.attrs, '{}'::jsonb),
                             COALESCE(a.changes, '{}'::jsonb)
                               || CASE WHEN n.code IS NULL THEN '{}'::jsonb
                                       ELSE jsonb_build_object('code', n.code) END,
                             a.converted_to)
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
LEFT JOIN LATERAL (
  SELECT built_number(e.feature_id) AS code
  WHERE e.feature_type IN ('box', 'ring')) n ON true
WHERE e.kind IN ('add_route', 'add_symbol') AND e.status <> 'rejected';

-- ---------- 3. the drawing files ----------

-- `model`: what the worker draws on the original file (DrawingExportModel of @ftth/shared), built by
-- the API when the export is asked for, or frozen when the certificate version is made. A failed
-- certificate drawing is asked for again as a new row with the same model.
ALTER TABLE asbuilt_exports
  ADD COLUMN model jsonb CHECK (model IS NULL OR jsonb_typeof(model) = 'object'),
  ADD COLUMN certificate_id uuid,
  ADD COLUMN certificate_version integer,
  ADD CONSTRAINT asbuilt_exports_certificate_fkey
    FOREIGN KEY (certificate_id, certificate_version)
    REFERENCES client_certificate_versions (certificate_id, version),
  ADD CONSTRAINT asbuilt_exports_certificate CHECK (
    (certificate_id IS NULL) = (certificate_version IS NULL)
    AND (certificate_id IS NULL OR model IS NOT NULL));

-- One open export per project, as before, for the As-Built button; a certificate has one open per
-- drawing.
DROP INDEX asbuilt_exports_one_open_idx;
CREATE UNIQUE INDEX asbuilt_exports_one_open_idx ON asbuilt_exports (project_id)
  WHERE status IN ('queued', 'processing') AND certificate_id IS NULL;
CREATE UNIQUE INDEX asbuilt_exports_certificate_open_idx
  ON asbuilt_exports (certificate_id, certificate_version, revision_id)
  WHERE status IN ('queued', 'processing') AND certificate_id IS NOT NULL;
CREATE INDEX asbuilt_exports_certificate_idx
  ON asbuilt_exports (certificate_id, certificate_version, revision_id, requested_at DESC)
  WHERE certificate_id IS NOT NULL;

-- What was asked for never changes; the worker only moves the row to its result.
CREATE FUNCTION asbuilt_exports_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.project_id, NEW.revision_id, NEW.requested_by, NEW.requested_at, NEW.model,
      NEW.certificate_id, NEW.certificate_version)
     IS DISTINCT FROM
     (OLD.id, OLD.project_id, OLD.revision_id, OLD.requested_by, OLD.requested_at, OLD.model,
      OLD.certificate_id, OLD.certificate_version) THEN
    RAISE EXCEPTION 'asbuilt_exports: what was asked for is fixed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status IN ('done', 'failed') THEN
    RAISE EXCEPTION 'asbuilt_exports: a finished export is final' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER asbuilt_exports_guard BEFORE UPDATE ON asbuilt_exports
  FOR EACH ROW EXECUTE FUNCTION asbuilt_exports_guard();
