-- 0037 Phase 5 part 6 (ADR-063): the contractor certificate (مستخلص المقاول).
--
-- Same shape as the client certificate (0033): a header row and, once issued, frozen versions. A
-- version holds its lines (one per work-order item and price), the detail by place and supervisor
-- and the execution lines it took (sources). Frozen rows never change and a version is sealed once
-- the header points at it. "In force" = the latest version of an issued certificate. A draft has
-- no frozen rows: its lines are computed live from the approved quantities.

-- Gap-free numbering per contractor of a contract: the row is locked (UPDATE … RETURNING) inside
-- the issue transaction, so a failed issue gives its number back.
CREATE TABLE contractor_certificate_counters (
  contract_id    uuid    NOT NULL REFERENCES contracts (id) ON DELETE RESTRICT,
  contractor_id  uuid    NOT NULL REFERENCES contractors (id) ON DELETE RESTRICT,
  last_number    integer NOT NULL CHECK (last_number >= 0),
  PRIMARY KEY (contract_id, contractor_id)
);

CREATE TABLE contractor_certificates (
  id             uuid PRIMARY KEY,
  project_id     uuid        NOT NULL REFERENCES projects (id) ON DELETE RESTRICT,
  work_order_id  uuid        NOT NULL,
  contract_id    uuid        NOT NULL REFERENCES contracts (id) ON DELETE RESTRICT,
  contractor_id  uuid        NOT NULL REFERENCES contractors (id) ON DELETE RESTRICT,
  status         text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued')),
  number         integer     CHECK (number >= 1),
  -- Draft: counts the scope edits (1, 2, …). Issued: the latest frozen version (1 at issue).
  version        integer     NOT NULL CHECK (version >= 1),
  scope          jsonb       NOT NULL CHECK (jsonb_typeof(scope) = 'object'),
  currency       char(3)     NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  created_by     uuid        NOT NULL REFERENCES users (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  issued_at      timestamptz,
  CONSTRAINT contractor_certificates_order_fkey FOREIGN KEY (project_id, work_order_id)
    REFERENCES work_orders (project_id, id) ON DELETE RESTRICT,
  -- A contractor with a certificate (even a draft) stays registered on the work order.
  CONSTRAINT contractor_certificates_registration_fkey FOREIGN KEY (work_order_id, contractor_id)
    REFERENCES contractor_registrations (work_order_id, contractor_id) ON DELETE RESTRICT,
  CONSTRAINT contractor_certificates_project_id_id_key UNIQUE (project_id, id),
  CONSTRAINT contractor_certificates_number_key UNIQUE (contract_id, contractor_id, number),
  CONSTRAINT contractor_certificates_number_iff_issued CHECK ((status = 'draft') = (number IS NULL)),
  CONSTRAINT contractor_certificates_issued_at_iff_issued CHECK ((status = 'draft') = (issued_at IS NULL))
);
CREATE INDEX contractor_certificates_project_idx ON contractor_certificates (project_id, contractor_id, status);
CREATE INDEX contractor_certificates_contractor_idx ON contractor_certificates (contractor_id, status);
CREATE TRIGGER contractor_certificates_set_updated_at
  BEFORE UPDATE ON contractor_certificates FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE contractor_certificate_versions (
  certificate_id  uuid            NOT NULL,
  project_id      uuid            NOT NULL,
  version         integer         NOT NULL CHECK (version >= 1),
  number          integer         NOT NULL CHECK (number >= 1),
  scope           jsonb           NOT NULL CHECK (jsonb_typeof(scope) = 'object'),
  -- The printed header (contract, contractor, work order, sites, cabinets, supervisors).
  header          jsonb           NOT NULL CHECK (jsonb_typeof(header) = 'object'),
  issue_date      date            NOT NULL,
  -- null for the issue itself (version 1); required for every later version.
  reason          text            CHECK (length(reason) <= 2000),
  currency        char(3)         NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  total           numeric(38, 10) NOT NULL CHECK (total >= 0),
  created_by      uuid            NOT NULL REFERENCES users (id),
  created_at      timestamptz     NOT NULL DEFAULT now(),
  PRIMARY KEY (certificate_id, version),
  CONSTRAINT contractor_certificate_versions_certificate_fkey FOREIGN KEY (project_id, certificate_id)
    REFERENCES contractor_certificates (project_id, id) ON DELETE RESTRICT,
  CONSTRAINT contractor_certificate_versions_reason CHECK ((version = 1) = (reason IS NULL))
);

CREATE TABLE contractor_certificate_lines (
  certificate_id      uuid            NOT NULL,
  project_id          uuid            NOT NULL,
  version             integer         NOT NULL,
  position            integer         NOT NULL CHECK (position >= 1),
  work_order_item_id  uuid            NOT NULL,
  code                text            NOT NULL,
  description         text            NOT NULL,
  unit                text            NOT NULL,
  work_type           text            NOT NULL CHECK (work_type IN ('civil', 'installation', 'planning')),
  quantity            numeric(18, 4)  NOT NULL CHECK (quantity > 0),
  unit_price          numeric(20, 6)  NOT NULL CHECK (unit_price >= 0),
  -- Exact product (4 + 6 decimals), never rounded.
  line_total          numeric(38, 10) NOT NULL,
  PRIMARY KEY (certificate_id, version, position),
  CONSTRAINT contractor_certificate_lines_version_fkey FOREIGN KEY (certificate_id, version)
    REFERENCES contractor_certificate_versions (certificate_id, version) ON DELETE RESTRICT,
  CONSTRAINT contractor_certificate_lines_item_fkey FOREIGN KEY (project_id, work_order_item_id)
    REFERENCES work_order_items (project_id, id) ON DELETE RESTRICT,
  CONSTRAINT contractor_certificate_lines_item_price_key
    UNIQUE (certificate_id, version, work_order_item_id, unit_price),
  CONSTRAINT contractor_certificate_lines_total CHECK (line_total = quantity * unit_price)
);
CREATE INDEX contractor_certificate_lines_item_idx
  ON contractor_certificate_lines (project_id, work_order_item_id);

-- Where the work is and who recorded it; code, description, unit and type are those of the line.
CREATE TABLE contractor_certificate_details (
  certificate_id      uuid            NOT NULL,
  project_id          uuid            NOT NULL,
  version             integer         NOT NULL,
  position            integer         NOT NULL CHECK (position >= 1),
  place               text            NOT NULL CHECK (place IN ('cabinet', 'main', 'planning')),
  site_id             uuid            NOT NULL,
  site_name           text            NOT NULL,
  cabinet_name        text,
  work_order_item_id  uuid            NOT NULL,
  unit_price          numeric(20, 6)  NOT NULL,
  supervisor_id       uuid            NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  supervisor_name     text            NOT NULL,
  quantity            numeric(18, 4)  NOT NULL CHECK (quantity > 0),
  line_total          numeric(38, 10) NOT NULL,
  PRIMARY KEY (certificate_id, version, position),
  CONSTRAINT contractor_certificate_details_line_fkey
    FOREIGN KEY (certificate_id, version, work_order_item_id, unit_price)
    REFERENCES contractor_certificate_lines (certificate_id, version, work_order_item_id, unit_price)
    ON DELETE RESTRICT,
  CONSTRAINT contractor_certificate_details_site_fkey FOREIGN KEY (project_id, site_id)
    REFERENCES work_order_sites (project_id, id) ON DELETE RESTRICT,
  CONSTRAINT contractor_certificate_details_cabinet CHECK ((place = 'cabinet') = (cabinet_name IS NOT NULL)),
  CONSTRAINT contractor_certificate_details_total CHECK (line_total = quantity * unit_price)
);

-- The execution lines a version took, how much of each and the price they were taken at.
CREATE TABLE contractor_certificate_sources (
  certificate_id      uuid           NOT NULL,
  project_id          uuid           NOT NULL,
  version             integer        NOT NULL,
  update_id           uuid           NOT NULL,
  line_no             integer        NOT NULL,
  work_order_item_id  uuid           NOT NULL,
  quantity            numeric(18, 4) NOT NULL CHECK (quantity > 0),
  unit_price          numeric(20, 6) NOT NULL,
  PRIMARY KEY (certificate_id, version, update_id, line_no),
  CONSTRAINT contractor_certificate_sources_line_fkey
    FOREIGN KEY (certificate_id, version, work_order_item_id, unit_price)
    REFERENCES contractor_certificate_lines (certificate_id, version, work_order_item_id, unit_price)
    ON DELETE RESTRICT,
  CONSTRAINT contractor_certificate_sources_update_line_fkey FOREIGN KEY (update_id, line_no)
    REFERENCES execution_update_lines (update_id, line_no) ON DELETE RESTRICT
);
CREATE INDEX contractor_certificate_sources_update_line_idx
  ON contractor_certificate_sources (update_id, line_no);

-- The PDF of a version: made once, then served as stored (one row per version).
CREATE TABLE contractor_certificate_pdfs (
  certificate_id  uuid        NOT NULL,
  version         integer     NOT NULL,
  storage_key     text        NOT NULL UNIQUE,
  size_bytes      bigint      NOT NULL CHECK (size_bytes > 0),
  sha256          char(64)    NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (certificate_id, version),
  CONSTRAINT contractor_certificate_pdfs_version_fkey FOREIGN KEY (certificate_id, version)
    REFERENCES contractor_certificate_versions (certificate_id, version) ON DELETE RESTRICT
);

-- What is in force: the sources of the latest version of every issued certificate.
CREATE VIEW contractor_certificate_sources_in_force AS
SELECT s.*
FROM contractor_certificate_sources s
JOIN contractor_certificates c ON c.id = s.certificate_id AND c.version = s.version
WHERE c.status = 'issued';

-- Rows of a version are written before the header points at it; after that the version is sealed.
CREATE FUNCTION contractor_certificate_version_open() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  head contractor_certificates%ROWTYPE;
BEGIN
  SELECT * INTO head FROM contractor_certificates WHERE id = NEW.certificate_id;
  IF (head.status = 'draft' AND NEW.version <> 1)
     OR (head.status = 'issued' AND NEW.version <> head.version + 1) THEN
    RAISE EXCEPTION 'version % of contractor certificate % is sealed', NEW.version, NEW.certificate_id
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contractor_certificate_versions_open BEFORE INSERT ON contractor_certificate_versions
  FOR EACH ROW EXECUTE FUNCTION contractor_certificate_version_open();
CREATE TRIGGER contractor_certificate_lines_open BEFORE INSERT ON contractor_certificate_lines
  FOR EACH ROW EXECUTE FUNCTION contractor_certificate_version_open();
CREATE TRIGGER contractor_certificate_details_open BEFORE INSERT ON contractor_certificate_details
  FOR EACH ROW EXECUTE FUNCTION contractor_certificate_version_open();
CREATE TRIGGER contractor_certificate_sources_open BEFORE INSERT ON contractor_certificate_sources
  FOR EACH ROW EXECUTE FUNCTION contractor_certificate_version_open();

-- A source is work of the certificate's own contractor, on its work order and item.
CREATE FUNCTION contractor_certificate_sources_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM execution_update_lines l
    JOIN contractor_lines cl ON cl.project_id = l.project_id AND cl.id = l.contractor_line_id
    JOIN contractor_registrations r ON r.project_id = cl.project_id AND r.id = cl.registration_id
    JOIN contractor_certificates c ON c.project_id = r.project_id
     AND c.work_order_id = r.work_order_id AND c.contractor_id = r.contractor_id
    WHERE l.update_id = NEW.update_id AND l.line_no = NEW.line_no AND l.role = 'work'
      AND l.work_order_item_id = NEW.work_order_item_id AND c.id = NEW.certificate_id) THEN
    RAISE EXCEPTION 'the execution line is not work of the certificate''s contractor'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contractor_certificate_sources_check BEFORE INSERT ON contractor_certificate_sources
  FOR EACH ROW EXECUTE FUNCTION contractor_certificate_sources_check();

-- Never cancelled: an issued certificate is never removed, never goes back to draft, keeps its
-- number and issue time. Putting a version in force checks, once, that it adds up (sources =
-- lines = detail, lines = total) and that no execution line is taken beyond its accepted quantity.
-- The API computes both under the project lock (shared with the line review); this is the backstop.
CREATE FUNCTION contractor_certificates_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'a contractor certificate starts as a draft' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'an issued contractor certificate is never removed' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.work_order_id IS DISTINCT FROM OLD.work_order_id
     OR NEW.contract_id IS DISTINCT FROM OLD.contract_id
     OR NEW.contractor_id IS DISTINCT FROM OLD.contractor_id
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'contractor certificate identity is immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'issued' AND (NEW.status = 'draft'
      OR NEW.number IS DISTINCT FROM OLD.number
      OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
      OR NEW.version NOT IN (OLD.version, OLD.version + 1)
      OR (NEW.version = OLD.version AND NEW.scope IS DISTINCT FROM OLD.scope)) THEN
    RAISE EXCEPTION 'an issued contractor certificate keeps its number and versions'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'issued' AND (OLD.status = 'draft' OR NEW.version <> OLD.version) THEN
    IF OLD.status = 'draft' AND NEW.version <> 1 THEN
      RAISE EXCEPTION 'a contractor certificate is issued as version 1' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM contractor_certificate_versions v
      WHERE v.certificate_id = NEW.id AND v.version = NEW.version AND v.number = NEW.number
        AND v.total = (SELECT sum(l.line_total) FROM contractor_certificate_lines l
                       WHERE l.certificate_id = v.certificate_id AND l.version = v.version)) THEN
      RAISE EXCEPTION 'the frozen version does not add up to its lines' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1 FROM contractor_certificate_lines l
      WHERE l.certificate_id = NEW.id AND l.version = NEW.version
        AND (l.quantity IS DISTINCT FROM (
               SELECT sum(s.quantity) FROM contractor_certificate_sources s
               WHERE s.certificate_id = l.certificate_id AND s.version = l.version
                 AND s.work_order_item_id = l.work_order_item_id AND s.unit_price = l.unit_price)
          OR l.quantity IS DISTINCT FROM (
               SELECT sum(d.quantity) FROM contractor_certificate_details d
               WHERE d.certificate_id = l.certificate_id AND d.version = l.version
                 AND d.work_order_item_id = l.work_order_item_id AND d.unit_price = l.unit_price))) THEN
      RAISE EXCEPTION 'the frozen lines do not add up to their sources and detail'
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM contractor_certificate_sources s
      JOIN execution_line_state ls ON ls.update_id = s.update_id AND ls.line_no = s.line_no
      WHERE s.certificate_id = NEW.id AND s.version = NEW.version
        AND (ls.status <> 'approved'
          OR s.quantity + COALESCE((
               SELECT sum(o.quantity) FROM contractor_certificate_sources_in_force o
               WHERE o.update_id = s.update_id AND o.line_no = s.line_no
                 AND o.certificate_id <> NEW.id), 0) > ls.quantity)) THEN
      RAISE EXCEPTION 'an execution line is taken beyond its accepted quantity'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contractor_certificates_guard
  BEFORE INSERT OR UPDATE OR DELETE ON contractor_certificates
  FOR EACH ROW EXECUTE FUNCTION contractor_certificates_guard();
CREATE TRIGGER contractor_certificates_no_truncate BEFORE TRUNCATE ON contractor_certificates
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();

-- Frozen rows are append-only.
CREATE TRIGGER contractor_certificate_versions_append_only
  BEFORE UPDATE OR DELETE ON contractor_certificate_versions
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_versions_no_truncate
  BEFORE TRUNCATE ON contractor_certificate_versions
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_lines_append_only
  BEFORE UPDATE OR DELETE ON contractor_certificate_lines
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_lines_no_truncate
  BEFORE TRUNCATE ON contractor_certificate_lines
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_details_append_only
  BEFORE UPDATE OR DELETE ON contractor_certificate_details
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_details_no_truncate
  BEFORE TRUNCATE ON contractor_certificate_details
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_sources_append_only
  BEFORE UPDATE OR DELETE ON contractor_certificate_sources
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_sources_no_truncate
  BEFORE TRUNCATE ON contractor_certificate_sources
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_pdfs_append_only
  BEFORE UPDATE OR DELETE ON contractor_certificate_pdfs
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_pdfs_no_truncate
  BEFORE TRUNCATE ON contractor_certificate_pdfs
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
