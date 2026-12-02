-- 0042 ADR-069: the database side of the Phase 5 security fixes (contractor cap on a line that
-- counts again, invoiced floor of a work-order line, frozen header and templates of a client
-- version, the seals of 0037 for the client certificate, counters, the actor of a contractor PDF).

-- ---------------------------------------------------------------------------------------------
-- 1. A rejected line that counts again (approved or returned) stays inside its contractor line.
-- Deferred, so the order of the decisions of one request does not matter; only such decisions are
-- checked, so lines that were above before this migration can still be reviewed.
CREATE FUNCTION execution_line_decisions_contractor_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous   text;
  held_line  uuid;
  line_qty   numeric;
  recorded   numeric;
BEGIN
  SELECT x.decision INTO previous FROM execution_line_decisions x
    WHERE x.update_id = NEW.update_id AND x.line_no = NEW.line_no
      AND x.decision_no < NEW.decision_no
    ORDER BY x.decision_no DESC LIMIT 1;
  IF previous IS DISTINCT FROM 'reject' THEN
    RETURN NULL;
  END IF;
  SELECT l.contractor_line_id INTO held_line FROM execution_update_lines l
    WHERE l.update_id = NEW.update_id AND l.line_no = NEW.line_no;
  IF held_line IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT quantity INTO line_qty FROM contractor_lines WHERE id = held_line FOR UPDATE;
  SELECT COALESCE(sum(s.quantity), 0) INTO recorded FROM execution_line_state s
    WHERE s.contractor_line_id = held_line AND s.status <> 'rejected';
  IF recorded > line_qty THEN
    RAISE EXCEPTION 'contractor quantity exceeded (contractor line %, quantity %, recorded %)',
      held_line, line_qty, recorded USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER execution_line_decisions_contractor_check
  AFTER INSERT ON execution_line_decisions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.decision <> 'reject')
  EXECUTE FUNCTION execution_line_decisions_contractor_check();

-- ---------------------------------------------------------------------------------------------
-- 4. A work-order line is never lowered below what the client certificates in force hold of it.
CREATE FUNCTION work_order_items_check_invoiced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  invoiced numeric;
BEGIN
  IF NEW.quantity >= OLD.quantity THEN
    RETURN NEW;
  END IF;
  SELECT COALESCE(sum(COALESCE(f.client_quantity, f.quantity)), 0) INTO invoiced
    FROM client_certificate_lines_in_force f
    WHERE f.project_id = NEW.project_id AND f.work_order_item_id = NEW.id;
  IF NEW.quantity < invoiced THEN
    RAISE EXCEPTION 'work-order quantity below the invoiced quantity (invoiced %, requested %)',
      invoiced, NEW.quantity USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER work_order_items_invoiced_check
  BEFORE UPDATE OF quantity ON work_order_items
  FOR EACH ROW EXECUTE FUNCTION work_order_items_check_invoiced();

-- ---------------------------------------------------------------------------------------------
-- 5. The printed header of a version and its Word templates (the invoice template is in 0034).
-- A template column is null when the contract had no usable one at the issue / revision.
ALTER TABLE client_certificate_versions
  ADD COLUMN header jsonb CHECK (jsonb_typeof(header) = 'object'),
  ADD COLUMN warranty_template_id
    uuid REFERENCES contract_document_templates (id) ON DELETE RESTRICT,
  ADD COLUMN sector_letter_template_id
    uuid REFERENCES contract_document_templates (id) ON DELETE RESTRICT,
  ADD COLUMN handover_template_id
    uuid REFERENCES contract_document_templates (id) ON DELETE RESTRICT;

-- Versions issued before this migration (trial data) take the live facts, once.
ALTER TABLE client_certificate_versions DISABLE TRIGGER client_certificate_versions_append_only;
UPDATE client_certificate_versions v
SET header = jsonb_build_object(
      'contractNumber', k.number,
      'contractName', k.name,
      'workOrderNumber', o.number,
      'central', o.central,
      'governorate', o.governorate,
      'sites', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) ORDER BY s.position, s.id)
        FROM work_order_sites s
        WHERE s.project_id = o.project_id AND s.work_order_id = o.id
          AND s.id IN (SELECT x::uuid FROM jsonb_array_elements_text(v.scope -> 'siteIds') x)
      ), '[]'))
FROM client_certificates c
JOIN work_orders o ON o.project_id = c.project_id AND o.id = c.work_order_id
JOIN contracts k ON k.id = c.contract_id
WHERE c.id = v.certificate_id;
ALTER TABLE client_certificate_versions ENABLE TRIGGER client_certificate_versions_append_only;
ALTER TABLE client_certificate_versions ALTER COLUMN header SET NOT NULL;

-- ---------------------------------------------------------------------------------------------
-- 9. Who made the stored PDF of a contractor version (null: made before this migration).
ALTER TABLE contractor_certificate_pdfs
  ADD COLUMN created_by uuid REFERENCES users (id);

-- ---------------------------------------------------------------------------------------------
-- 10. The seals of 0037 for the client certificate. Rows of a version are written before the
-- header points at it; after that the version is sealed.
CREATE FUNCTION client_certificate_version_open() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  head client_certificates%ROWTYPE;
BEGIN
  SELECT * INTO head FROM client_certificates WHERE id = NEW.certificate_id;
  IF (head.status = 'draft' AND NEW.version <> 1)
     OR (head.status = 'issued' AND NEW.version <> head.version + 1)
     OR head.status = 'client_approved' THEN
    RAISE EXCEPTION 'version % of client certificate % is sealed', NEW.version, NEW.certificate_id
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER client_certificate_versions_open BEFORE INSERT ON client_certificate_versions
  FOR EACH ROW EXECUTE FUNCTION client_certificate_version_open();
CREATE TRIGGER client_certificate_lines_open BEFORE INSERT ON client_certificate_lines
  FOR EACH ROW EXECUTE FUNCTION client_certificate_version_open();
CREATE TRIGGER client_certificate_sources_open BEFORE INSERT ON client_certificate_sources
  FOR EACH ROW EXECUTE FUNCTION client_certificate_version_open();
CREATE TRIGGER client_certificate_materials_open BEFORE INSERT ON client_certificate_materials
  FOR EACH ROW EXECUTE FUNCTION client_certificate_version_open();

-- The client quantity is set once, on the version in force of an issued certificate only (the
-- approval writes the lines first, then the header).
CREATE OR REPLACE FUNCTION client_certificate_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.client_quantity IS NOT NULL OR NEW.client_quantity IS NULL
     OR (to_jsonb(NEW) - 'client_quantity') IS DISTINCT FROM (to_jsonb(OLD) - 'client_quantity')
     OR NOT EXISTS (SELECT 1 FROM client_certificates c
                    WHERE c.id = OLD.certificate_id AND c.status = 'issued'
                      AND c.version = OLD.version) THEN
    RAISE EXCEPTION 'client_certificate_lines is append-only (% rejected)', TG_OP
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- Never cancelled (0033), and putting a version in force checks, once, that it adds up: lines =
-- works total, sources = lines less the cut added back, no execution line taken beyond its
-- accepted quantity, no item beyond its work-order quantity, no more cut added back than is open.
-- The API computes all of it under the project lock; this is the backstop.
CREATE OR REPLACE FUNCTION client_certificates_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'a client certificate starts as a draft' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'an issued client certificate is never removed' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.project_id IS DISTINCT FROM OLD.project_id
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
      OR NEW.version NOT IN (OLD.version, OLD.version + 1)
      OR (NEW.version = OLD.version AND NEW.scope IS DISTINCT FROM OLD.scope)) THEN
    RAISE EXCEPTION 'an issued client certificate keeps its number and versions' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'client_approved' THEN
    IF OLD.status <> 'issued' OR NEW.version <> OLD.version THEN
      RAISE EXCEPTION 'the client approves the issued version' USING ERRCODE = 'restrict_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM client_certificate_lines l
               WHERE l.certificate_id = NEW.id AND l.version = NEW.version
                 AND l.client_quantity IS NULL) THEN
      RAISE EXCEPTION 'a client approval needs the client quantity of every line'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.status = 'issued' AND (OLD.status = 'draft' OR NEW.version <> OLD.version) THEN
    IF OLD.status = 'draft' AND NEW.version <> 1 THEN
      RAISE EXCEPTION 'a client certificate is issued as version 1' USING ERRCODE = 'restrict_violation';
    END IF;
    -- Nobody lowers these lines until the version is in force (or refused).
    PERFORM 1 FROM work_order_items i
      WHERE i.id IN (SELECT l.work_order_item_id FROM client_certificate_lines l
                     WHERE l.certificate_id = NEW.id AND l.version = NEW.version)
      ORDER BY i.id FOR SHARE;
    IF NOT EXISTS (
      SELECT 1 FROM client_certificate_versions v
      WHERE v.certificate_id = NEW.id AND v.version = NEW.version AND v.number = NEW.number
        AND v.scope = NEW.scope
        AND (v.totals ->> 'worksTotal')::numeric = (
              SELECT sum(l.line_total) FROM client_certificate_lines l
              WHERE l.certificate_id = v.certificate_id AND l.version = v.version)) THEN
      RAISE EXCEPTION 'the frozen version does not add up to its lines' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1 FROM client_certificate_lines l
      WHERE l.certificate_id = NEW.id AND l.version = NEW.version
        AND (l.client_quantity IS NOT NULL
          OR l.quantity - l.added_back_cut IS DISTINCT FROM COALESCE((
               SELECT sum(s.quantity) FROM client_certificate_sources s
               WHERE s.certificate_id = l.certificate_id AND s.version = l.version
                 AND s.work_order_item_id = l.work_order_item_id), 0))) THEN
      RAISE EXCEPTION 'the frozen lines do not add up to their sources' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM client_certificate_sources s
      LEFT JOIN execution_line_state ls
        ON ls.update_id = s.update_id AND ls.line_no = s.line_no
       AND ls.project_id = NEW.project_id AND ls.role = 'work'
       AND ls.work_order_item_id = s.work_order_item_id AND ls.status = 'approved'
      WHERE s.certificate_id = NEW.id AND s.version = NEW.version
        AND (ls.update_id IS NULL
          OR s.quantity + COALESCE((
               SELECT sum(o.quantity) FROM client_certificate_sources_in_force o
               WHERE o.update_id = s.update_id AND o.line_no = s.line_no
                 AND o.certificate_id <> NEW.id), 0) > ls.quantity)) THEN
      RAISE EXCEPTION 'an execution line is taken beyond its accepted quantity'
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM client_certificate_lines l
      JOIN work_order_items i ON i.project_id = l.project_id AND i.id = l.work_order_item_id
      LEFT JOIN LATERAL (
        SELECT sum(COALESCE(f.client_quantity, f.quantity)) AS invoiced
        FROM client_certificate_lines_in_force f
        WHERE f.work_order_item_id = l.work_order_item_id AND f.certificate_id <> NEW.id) o ON true
      WHERE l.certificate_id = NEW.id AND l.version = NEW.version
        AND (i.work_order_id <> NEW.work_order_id
          OR l.quantity + COALESCE(o.invoiced, 0) > i.quantity)) THEN
      RAISE EXCEPTION 'an item is invoiced beyond its work-order quantity'
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM client_certificate_lines l
      LEFT JOIN LATERAL (
        SELECT sum(f.quantity - COALESCE(f.client_quantity, f.quantity) - f.added_back_cut) AS open
        FROM client_certificate_lines_in_force f
        WHERE f.work_order_item_id = l.work_order_item_id AND f.certificate_id <> NEW.id) o ON true
      WHERE l.certificate_id = NEW.id AND l.version = NEW.version
        AND l.added_back_cut > 0 AND l.added_back_cut > COALESCE(o.open, 0)) THEN
      RAISE EXCEPTION 'more client cut is added back than is open' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER client_certificates_guard ON client_certificates;
CREATE TRIGGER client_certificates_guard
  BEFORE INSERT OR UPDATE OR DELETE ON client_certificates
  FOR EACH ROW EXECUTE FUNCTION client_certificates_guard();
CREATE TRIGGER client_certificates_no_truncate BEFORE TRUNCATE ON client_certificates
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();

-- Gap-free numbers: a counter starts at 0 and only moves forward by one.
CREATE FUNCTION certificate_counters_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.last_number = 0 THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.last_number = OLD.last_number + 1
     AND (to_jsonb(NEW) - 'last_number') = (to_jsonb(OLD) - 'last_number') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'a certificate counter only moves forward by one (% rejected)', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER client_certificate_counters_guard
  BEFORE INSERT OR UPDATE OR DELETE ON client_certificate_counters
  FOR EACH ROW EXECUTE FUNCTION certificate_counters_guard();
CREATE TRIGGER client_certificate_counters_no_truncate
  BEFORE TRUNCATE ON client_certificate_counters
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER contractor_certificate_counters_guard
  BEFORE INSERT OR UPDATE OR DELETE ON contractor_certificate_counters
  FOR EACH ROW EXECUTE FUNCTION certificate_counters_guard();
CREATE TRIGGER contractor_certificate_counters_no_truncate
  BEFORE TRUNCATE ON contractor_certificate_counters
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
