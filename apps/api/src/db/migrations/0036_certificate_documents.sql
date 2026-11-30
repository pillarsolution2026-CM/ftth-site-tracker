-- 0036 Phase 5 part 5-C (ADR-064): the Word templates of the certificate documents (warranty
-- certificate, letter to the sector head, initial handover certificate), uploaded per contract, and
-- the edited Words and frozen PDFs of each issued certificate version.
--
-- Both tables are append-only: a new upload / a new PDF is a new row; the current one is the
-- latest row (highest seq). `found` / `missing` of a template hold the label keys found in it and
-- the required labels of its type that were not (empty = usable).

CREATE TABLE contract_document_templates (
  id           uuid PRIMARY KEY,
  seq          bigint      GENERATED ALWAYS AS IDENTITY UNIQUE,
  contract_id  uuid        NOT NULL REFERENCES contracts (id) ON DELETE RESTRICT,
  type         text        NOT NULL CHECK (type IN ('warranty', 'sectorLetter', 'handover')),
  storage_key  text        NOT NULL UNIQUE,
  file_name    text        NOT NULL CHECK (btrim(file_name) <> '' AND length(file_name) <= 255),
  size_bytes   bigint      NOT NULL CHECK (size_bytes > 0),
  sha256       char(64)    NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  found        text[]      NOT NULL,
  missing      text[]      NOT NULL,
  uploaded_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  uploaded_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contract_document_templates_contract_idx
  ON contract_document_templates (contract_id, type, seq);

CREATE TRIGGER contract_document_templates_append_only
  BEFORE UPDATE OR DELETE ON contract_document_templates
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contract_document_templates_no_truncate
  BEFORE TRUNCATE ON contract_document_templates
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();

-- kind 'edited': a Word uploaded back by the user. kind 'pdf': a frozen PDF; `from_edited` tells
-- whether it was made from an edited Word, `template_id` the template the system's Word was
-- filled from (null when the PDF came from an edited Word and none was needed).
CREATE TABLE certificate_document_files (
  id              uuid PRIMARY KEY,
  seq             bigint      GENERATED ALWAYS AS IDENTITY UNIQUE,
  certificate_id  uuid        NOT NULL,
  version         integer     NOT NULL CHECK (version >= 1),
  type            text        NOT NULL CHECK (type IN ('warranty', 'sectorLetter', 'handover')),
  kind            text        NOT NULL CHECK (kind IN ('edited', 'pdf')),
  storage_key     text        NOT NULL UNIQUE,
  file_name       text        NOT NULL CHECK (btrim(file_name) <> '' AND length(file_name) <= 255),
  size_bytes      bigint      NOT NULL CHECK (size_bytes > 0),
  sha256          char(64)    NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  from_edited     boolean,
  template_id     uuid        REFERENCES contract_document_templates (id) ON DELETE RESTRICT,
  created_by      uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT certificate_document_files_version_fkey
    FOREIGN KEY (certificate_id, version) REFERENCES client_certificate_versions (certificate_id, version),
  CONSTRAINT certificate_document_files_from_edited_iff_pdf
    CHECK ((kind = 'pdf') = (from_edited IS NOT NULL))
);
CREATE INDEX certificate_document_files_lookup_idx
  ON certificate_document_files (certificate_id, version, type, kind, seq);

CREATE TRIGGER certificate_document_files_append_only
  BEFORE UPDATE OR DELETE ON certificate_document_files
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER certificate_document_files_no_truncate
  BEFORE TRUNCATE ON certificate_document_files
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
