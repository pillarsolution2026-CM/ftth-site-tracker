-- 0040 Phase 5 part 7-C (ADR-065): the materials a client certificate version took, frozen with it.

CREATE TABLE client_certificate_materials (
  certificate_id uuid NOT NULL,
  project_id     uuid NOT NULL,
  version        integer NOT NULL,
  position       integer NOT NULL CHECK (position >= 1),
  material_id    uuid NOT NULL,
  -- The approved version of the line whose quantity was taken.
  material_version_no integer NOT NULL,
  name_key       text NOT NULL,
  name           text NOT NULL,
  unit           text NOT NULL,
  kind           text NOT NULL,
  quantity       numeric(18, 4) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (certificate_id, version, material_id),
  UNIQUE (certificate_id, version, position),
  CONSTRAINT client_certificate_materials_version_fkey
    FOREIGN KEY (certificate_id, version)
    REFERENCES client_certificate_versions (certificate_id, version),
  CONSTRAINT client_certificate_materials_project_fkey
    FOREIGN KEY (project_id, certificate_id) REFERENCES client_certificates (project_id, id),
  CONSTRAINT client_certificate_materials_line_fkey
    FOREIGN KEY (material_id, material_version_no)
    REFERENCES update_material_versions (material_id, version_no)
);
CREATE INDEX client_certificate_materials_line_idx ON client_certificate_materials (material_id);

CREATE TRIGGER client_certificate_materials_append_only
  BEFORE UPDATE OR DELETE ON client_certificate_materials
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER client_certificate_materials_no_truncate
  BEFORE TRUNCATE ON client_certificate_materials
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();

-- The materials of the latest version of every issued certificate.
CREATE VIEW client_certificate_materials_in_force AS
SELECT m.*
FROM client_certificate_materials m
JOIN client_certificates c ON c.id = m.certificate_id AND c.version = m.version
WHERE c.status <> 'draft';
