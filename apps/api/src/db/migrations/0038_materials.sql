-- 0038 Phase 5 part 7-A (ADR-065): materials lists (المهمات).
--
-- Every table is append-only (UPDATE, DELETE and TRUNCATE are rejected). The latest row decides:
--  * material_choices: the admin's choice of kind / specs / works main group for a material name
--    (by name_key = materialNameKey). version counts per name_key from 1. kind, specs and
--    main_group all NULL = back to the system rule.
--  * material_base_changes: additions to / removals from the system's base list (by name_key).
--  * contract_material_sheets: a contract's own materials sheet; a `removed` row sends the
--    contract back to the base list. Its rows are in contract_material_rows.
--
-- A contract holding a sheet cannot be deleted (RESTRICT), as with invoice templates (0034).

CREATE TABLE material_choices (
  seq        bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name_key   text        NOT NULL CHECK (btrim(name_key) <> '' AND length(name_key) <= 600),
  name       text        NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 300),
  version    integer     NOT NULL CHECK (version >= 1),
  kind       text        CHECK (kind ~ '^[a-z_]{1,40}$'),
  specs      jsonb       CHECK (jsonb_typeof(specs) = 'object'),
  main_group text        CHECK (main_group IS NULL OR (btrim(main_group) <> '' AND length(main_group) <= 80)),
  chosen_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  chosen_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (name_key, version),
  CHECK (
    (kind IS NULL AND specs IS NULL AND main_group IS NULL)
    OR (kind IS NOT NULL AND specs IS NOT NULL)
  )
);

CREATE TABLE material_base_changes (
  seq        bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name_key   text        NOT NULL CHECK (btrim(name_key) <> '' AND length(name_key) <= 600),
  name       text        NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 300),
  unit       text        NOT NULL CHECK (btrim(unit) <> '' AND length(unit) <= 40),
  active     boolean     NOT NULL,
  changed_by uuid        REFERENCES users (id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX material_base_changes_key_idx ON material_base_changes (name_key, seq);

CREATE TABLE contract_material_sheets (
  id          uuid PRIMARY KEY,
  seq         bigint      GENERATED ALWAYS AS IDENTITY UNIQUE,
  contract_id uuid        NOT NULL REFERENCES contracts (id) ON DELETE RESTRICT,
  removed     boolean     NOT NULL,
  storage_key text        UNIQUE,
  file_name   text        CHECK (btrim(file_name) <> '' AND length(file_name) <= 255),
  size_bytes  bigint      CHECK (size_bytes > 0),
  sha256      char(64)    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  row_count   integer     CHECK (row_count > 0),
  uploaded_by uuid        REFERENCES users (id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  -- The file and its facts are there exactly when the row is an upload.
  CHECK (
    (removed AND storage_key IS NULL AND file_name IS NULL AND size_bytes IS NULL
       AND sha256 IS NULL AND row_count IS NULL)
    OR (NOT removed AND storage_key IS NOT NULL AND file_name IS NOT NULL
       AND size_bytes IS NOT NULL AND sha256 IS NOT NULL AND row_count IS NOT NULL)
  )
);
CREATE INDEX contract_material_sheets_contract_idx ON contract_material_sheets (contract_id, seq);

CREATE TABLE contract_material_rows (
  sheet_id uuid    NOT NULL REFERENCES contract_material_sheets (id) ON DELETE RESTRICT,
  position integer NOT NULL CHECK (position >= 1),
  name_key text    NOT NULL CHECK (btrim(name_key) <> '' AND length(name_key) <= 600),
  name     text    NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 300),
  unit     text    NOT NULL CHECK (btrim(unit) <> '' AND length(unit) <= 40),
  PRIMARY KEY (sheet_id, position),
  UNIQUE (sheet_id, name_key)
);

CREATE TRIGGER material_choices_append_only BEFORE UPDATE OR DELETE ON material_choices
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER material_base_changes_append_only BEFORE UPDATE OR DELETE ON material_base_changes
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contract_material_sheets_append_only BEFORE UPDATE OR DELETE ON contract_material_sheets
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contract_material_rows_append_only BEFORE UPDATE OR DELETE ON contract_material_rows
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();

CREATE TRIGGER material_choices_no_truncate BEFORE TRUNCATE ON material_choices
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER material_base_changes_no_truncate BEFORE TRUNCATE ON material_base_changes
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contract_material_sheets_no_truncate BEFORE TRUNCATE ON contract_material_sheets
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contract_material_rows_no_truncate BEFORE TRUNCATE ON contract_material_rows
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
