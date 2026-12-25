-- ADR-093 (user test 2026-12-23, item 15): a contractor certificate row names the scope of the
-- contractor line it pays («لحام البوكس»). A splice row used to read only the item's description
-- («تركيب بوكسيات …»), and two scopes of one item at one price were added into one row.
--
-- Rows are per item, scope and price now. `scope` is the scope as typed on the contractor line
-- (NULL = the whole line); `scope_key` is its comparison key (`scopeKeyOf` in @ftth/shared), ''
-- for the whole line, so the row keys stay NOT NULL and the detail rows keep a strict reference.
-- Rows frozen before this change keep NULL / '' (the whole line): they are not rewritten.

ALTER TABLE contractor_certificate_lines
  ADD COLUMN scope text CHECK (btrim(scope) <> '' AND length(scope) <= 200),
  ADD COLUMN scope_key text NOT NULL DEFAULT '' CHECK (length(scope_key) <= 200),
  ADD CONSTRAINT contractor_certificate_lines_scope_pair CHECK ((scope IS NULL) = (scope_key = ''));

-- The detail rows and the execution lines a version took point at their row by its scope too.
ALTER TABLE contractor_certificate_details
  ADD COLUMN scope_key text NOT NULL DEFAULT '' CHECK (length(scope_key) <= 200);
ALTER TABLE contractor_certificate_sources
  ADD COLUMN scope_key text NOT NULL DEFAULT '' CHECK (length(scope_key) <= 200);

ALTER TABLE contractor_certificate_details DROP CONSTRAINT contractor_certificate_details_line_fkey;
ALTER TABLE contractor_certificate_sources DROP CONSTRAINT contractor_certificate_sources_line_fkey;
ALTER TABLE contractor_certificate_lines DROP CONSTRAINT contractor_certificate_lines_item_price_key;
ALTER TABLE contractor_certificate_lines
  ADD CONSTRAINT contractor_certificate_lines_item_price_key
    UNIQUE (certificate_id, version, work_order_item_id, scope_key, unit_price);
ALTER TABLE contractor_certificate_details
  ADD CONSTRAINT contractor_certificate_details_line_fkey
    FOREIGN KEY (certificate_id, version, work_order_item_id, scope_key, unit_price)
    REFERENCES contractor_certificate_lines (certificate_id, version, work_order_item_id, scope_key, unit_price)
    ON DELETE RESTRICT;
ALTER TABLE contractor_certificate_sources
  ADD CONSTRAINT contractor_certificate_sources_line_fkey
    FOREIGN KEY (certificate_id, version, work_order_item_id, scope_key, unit_price)
    REFERENCES contractor_certificate_lines (certificate_id, version, work_order_item_id, scope_key, unit_price)
    ON DELETE RESTRICT;

-- Issuing checks that each frozen row adds up to its sources and its detail: per scope now, or
-- two scopes of one item at one price would each be compared with the sum of both (0037's body,
-- with the scope key in those two sums only).
CREATE OR REPLACE FUNCTION contractor_certificates_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
                 AND s.work_order_item_id = l.work_order_item_id AND s.scope_key = l.scope_key
                 AND s.unit_price = l.unit_price)
          OR l.quantity IS DISTINCT FROM (
               SELECT sum(d.quantity) FROM contractor_certificate_details d
               WHERE d.certificate_id = l.certificate_id AND d.version = l.version
                 AND d.work_order_item_id = l.work_order_item_id AND d.scope_key = l.scope_key
                 AND d.unit_price = l.unit_price))) THEN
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

