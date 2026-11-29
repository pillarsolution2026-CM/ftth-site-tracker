-- 0033 Phase 5 part 4 (ADR-063): the contract's VAT %, the work order's governorate and the client
-- certificate (مستخلص العميل).
--
-- A certificate is a header row (client_certificates) plus, once issued, frozen versions: each
-- version holds its lines (one per work-order item, price and exact total) and the execution lines
-- it took (sources). Frozen rows never change; only the client approval columns of a line are set,
-- once. A draft has no frozen rows: its lines are computed live from the approved quantities.
-- "In force" = the latest version of an issued (or client-approved) certificate.

ALTER TABLE contracts
  ADD COLUMN vat_percent numeric(7, 4),
  ADD CONSTRAINT contracts_vat_percent_range CHECK (vat_percent IS NULL OR vat_percent BETWEEN 0 AND 100);

ALTER TABLE work_orders
  ADD COLUMN governorate text,
  ADD CONSTRAINT work_orders_governorate_length CHECK (
    governorate IS NULL OR (char_length(governorate) BETWEEN 1 AND 200 AND btrim(governorate) <> ''));

-- Gap-free numbering per contract: the row is locked (UPDATE … RETURNING) inside the issue
-- transaction, so a failed issue gives its number back and two issues never take the same one.
CREATE TABLE client_certificate_counters (
  contract_id  uuid    PRIMARY KEY REFERENCES contracts (id) ON DELETE RESTRICT,
  last_number  integer NOT NULL CHECK (last_number >= 0)
);

CREATE TABLE client_certificates (
  id                   uuid PRIMARY KEY,
  project_id           uuid        NOT NULL REFERENCES projects (id),
  work_order_id        uuid        NOT NULL,
  contract_id          uuid        NOT NULL REFERENCES contracts (id) ON DELETE RESTRICT,
  status               text        NOT NULL DEFAULT 'draft'
                         CHECK (status IN ('draft', 'issued', 'client_approved')),
  number               integer     CHECK (number >= 1),
  -- Draft: counts the scope edits (1, 2, …). Issued: the latest frozen version (1 at issue).
  version              integer     NOT NULL CHECK (version >= 1),
  -- The scope of the draft, or of the latest frozen version.
  scope                jsonb       NOT NULL CHECK (jsonb_typeof(scope) = 'object'),
  currency             char(3)     NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  created_by           uuid        NOT NULL REFERENCES users (id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  issued_at            timestamptz,
  client_approved_on   date,
  client_approval_note text        CHECK (length(client_approval_note) <= 2000),
  client_approved_by   uuid        REFERENCES users (id),
  client_approved_at   timestamptz,
  CONSTRAINT client_certificates_order_fkey
    FOREIGN KEY (project_id, work_order_id) REFERENCES work_orders (project_id, id),
  CONSTRAINT client_certificates_project_id_id_key UNIQUE (project_id, id),
  CONSTRAINT client_certificates_contract_number_key UNIQUE (contract_id, number),
  CONSTRAINT client_certificates_number_iff_issued CHECK ((status = 'draft') = (number IS NULL)),
  CONSTRAINT client_certificates_issued_at_iff_issued CHECK ((status = 'draft') = (issued_at IS NULL)),
  CONSTRAINT client_certificates_approval_iff_final CHECK (
    (status = 'client_approved') = (client_approved_on IS NOT NULL)
    AND (client_approved_on IS NULL) = (client_approved_at IS NULL))
);
CREATE INDEX client_certificates_order_idx ON client_certificates (project_id, work_order_id, status);
CREATE TRIGGER client_certificates_set_updated_at
  BEFORE UPDATE ON client_certificates FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Never cancelled: an issued certificate is never removed, never goes back to draft, keeps its
-- number and issue time; a client-approved one is final.
CREATE FUNCTION client_certificates_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'an issued client certificate is never removed' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.work_order_id IS DISTINCT FROM OLD.work_order_id
     OR NEW.contract_id IS DISTINCT FROM OLD.contract_id
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'client certificate identity is immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'client_approved' THEN
    RAISE EXCEPTION 'a client-approved certificate is final' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'issued' AND (NEW.status = 'draft'
      OR NEW.number IS DISTINCT FROM OLD.number
      OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
      OR NEW.version < OLD.version) THEN
    RAISE EXCEPTION 'an issued client certificate keeps its number and versions' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER client_certificates_guard
  BEFORE UPDATE OR DELETE ON client_certificates FOR EACH ROW EXECUTE FUNCTION client_certificates_guard();

CREATE TABLE client_certificate_versions (
  certificate_id  uuid         NOT NULL,
  project_id      uuid         NOT NULL,
  version         integer      NOT NULL CHECK (version >= 1),
  number          integer      NOT NULL CHECK (number >= 1),
  scope           jsonb        NOT NULL CHECK (jsonb_typeof(scope) = 'object'),
  issue_date      date         NOT NULL,
  -- null for the issue itself (version 1); required for every later version.
  reason          text         CHECK (length(reason) <= 2000),
  vat_percent     numeric(7, 4) NOT NULL CHECK (vat_percent BETWEEN 0 AND 100),
  currency        char(3)      NOT NULL,
  -- certificateTotals of the shared package, exact decimal strings.
  totals          jsonb        NOT NULL CHECK (jsonb_typeof(totals) = 'object'),
  created_by      uuid         NOT NULL REFERENCES users (id),
  created_at      timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (certificate_id, version),
  CONSTRAINT client_certificate_versions_certificate_fkey
    FOREIGN KEY (project_id, certificate_id) REFERENCES client_certificates (project_id, id),
  CONSTRAINT client_certificate_versions_reason CHECK ((version = 1) = (reason IS NULL))
);

CREATE TABLE client_certificate_lines (
  certificate_id      uuid            NOT NULL,
  project_id          uuid            NOT NULL,
  version             integer         NOT NULL,
  work_order_item_id  uuid            NOT NULL,
  position            integer         NOT NULL CHECK (position >= 1),
  code                text            NOT NULL,
  description         text            NOT NULL,
  unit                text            NOT NULL,
  work_type           text            NOT NULL CHECK (work_type IN ('civil', 'installation', 'planning')),
  quantity            numeric(18, 4)  NOT NULL CHECK (quantity > 0),
  added_back_cut      numeric(18, 4)  NOT NULL CHECK (added_back_cut >= 0),
  unit_price          numeric(20, 6)  NOT NULL CHECK (unit_price >= 0),
  -- Exact product (4 + 6 decimals), never rounded.
  line_total          numeric(38, 10) NOT NULL,
  -- Set once with the client approval; quantity − client_quantity is the client's cut.
  client_quantity     numeric(18, 4),
  PRIMARY KEY (certificate_id, version, work_order_item_id),
  CONSTRAINT client_certificate_lines_version_fkey
    FOREIGN KEY (certificate_id, version) REFERENCES client_certificate_versions (certificate_id, version),
  CONSTRAINT client_certificate_lines_item_fkey
    FOREIGN KEY (project_id, work_order_item_id) REFERENCES work_order_items (project_id, id),
  CONSTRAINT client_certificate_lines_position_key UNIQUE (certificate_id, version, position),
  CONSTRAINT client_certificate_lines_total CHECK (line_total = quantity * unit_price),
  CONSTRAINT client_certificate_lines_added_back CHECK (added_back_cut <= quantity),
  CONSTRAINT client_certificate_lines_client_quantity CHECK (
    client_quantity IS NULL OR (client_quantity >= 0 AND client_quantity <= quantity))
);
CREATE INDEX client_certificate_lines_item_idx ON client_certificate_lines (project_id, work_order_item_id);

-- The execution lines a version took and how much of each (allocation up to the work order).
CREATE TABLE client_certificate_sources (
  certificate_id      uuid           NOT NULL,
  project_id          uuid           NOT NULL,
  version             integer        NOT NULL,
  update_id           uuid           NOT NULL,
  line_no             integer        NOT NULL,
  work_order_item_id  uuid           NOT NULL,
  quantity            numeric(18, 4) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (certificate_id, version, update_id, line_no),
  CONSTRAINT client_certificate_sources_line_fkey
    FOREIGN KEY (certificate_id, version, work_order_item_id)
    REFERENCES client_certificate_lines (certificate_id, version, work_order_item_id),
  CONSTRAINT client_certificate_sources_update_line_fkey
    FOREIGN KEY (update_id, line_no) REFERENCES execution_update_lines (update_id, line_no)
);
CREATE INDEX client_certificate_sources_update_line_idx ON client_certificate_sources (update_id, line_no);

-- Frozen rows are append-only. A line takes its client quantity once and nothing else changes.
CREATE FUNCTION client_certificate_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.client_quantity IS NOT NULL OR NEW.client_quantity IS NULL
     OR (to_jsonb(NEW) - 'client_quantity') IS DISTINCT FROM (to_jsonb(OLD) - 'client_quantity') THEN
    RAISE EXCEPTION 'client_certificate_lines is append-only (% rejected)', TG_OP
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER client_certificate_lines_append_only BEFORE UPDATE OR DELETE ON client_certificate_lines
  FOR EACH ROW EXECUTE FUNCTION client_certificate_lines_guard();
CREATE TRIGGER client_certificate_lines_no_truncate BEFORE TRUNCATE ON client_certificate_lines
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER client_certificate_versions_append_only BEFORE UPDATE OR DELETE ON client_certificate_versions
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER client_certificate_versions_no_truncate BEFORE TRUNCATE ON client_certificate_versions
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER client_certificate_sources_append_only BEFORE UPDATE OR DELETE ON client_certificate_sources
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER client_certificate_sources_no_truncate BEFORE TRUNCATE ON client_certificate_sources
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();

-- What is in force: the lines and sources of the latest version of every issued certificate.
CREATE VIEW client_certificate_lines_in_force AS
SELECT l.*
FROM client_certificate_lines l
JOIN client_certificates c ON c.id = l.certificate_id AND c.version = l.version
WHERE c.status <> 'draft';

CREATE VIEW client_certificate_sources_in_force AS
SELECT s.*
FROM client_certificate_sources s
JOIN client_certificates c ON c.id = s.certificate_id AND c.version = s.version
WHERE c.status <> 'draft';
