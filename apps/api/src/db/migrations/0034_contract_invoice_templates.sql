-- 0034 Phase 5 part 5-A (ADR-063): the client's own empty invoice template (Excel), uploaded per
-- contract, and the template each frozen certificate version is written on.
--
-- Append-only: a new upload is a new row; the contract's current template is its latest row
-- (highest seq). `found` holds where each label was found ({label, sheet, cell}), `missing` the
-- labels that were not (empty = usable).

CREATE TABLE contract_invoice_templates (
  id           uuid PRIMARY KEY,
  seq          bigint      GENERATED ALWAYS AS IDENTITY UNIQUE,
  contract_id  uuid        NOT NULL REFERENCES contracts (id) ON DELETE RESTRICT,
  storage_key  text        NOT NULL UNIQUE,
  file_name    text        NOT NULL CHECK (btrim(file_name) <> '' AND length(file_name) <= 255),
  size_bytes   bigint      NOT NULL CHECK (size_bytes > 0),
  sha256       char(64)    NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  found        jsonb       NOT NULL CHECK (jsonb_typeof(found) = 'array'),
  missing      text[]      NOT NULL,
  uploaded_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  uploaded_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contract_invoice_templates_contract_idx ON contract_invoice_templates (contract_id, seq);

CREATE TRIGGER contract_invoice_templates_append_only
  BEFORE UPDATE OR DELETE ON contract_invoice_templates
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contract_invoice_templates_no_truncate BEFORE TRUNCATE ON contract_invoice_templates
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();

-- Set when the version is frozen (issue / revision) to the contract's current usable template;
-- null for versions issued before this part (and when the contract had none): the invoice is then
-- written on the contract's current template.
ALTER TABLE client_certificate_versions
  ADD COLUMN invoice_template_id uuid REFERENCES contract_invoice_templates (id) ON DELETE RESTRICT;
