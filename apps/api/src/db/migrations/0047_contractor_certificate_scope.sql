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

ALTER TABLE contractor_certificate_details
  ADD COLUMN scope_key text NOT NULL DEFAULT '' CHECK (length(scope_key) <= 200);

ALTER TABLE contractor_certificate_details DROP CONSTRAINT contractor_certificate_details_line_fkey;
ALTER TABLE contractor_certificate_lines DROP CONSTRAINT contractor_certificate_lines_item_price_key;
ALTER TABLE contractor_certificate_lines
  ADD CONSTRAINT contractor_certificate_lines_item_price_key
    UNIQUE (certificate_id, version, work_order_item_id, scope_key, unit_price);
ALTER TABLE contractor_certificate_details
  ADD CONSTRAINT contractor_certificate_details_line_fkey
    FOREIGN KEY (certificate_id, version, work_order_item_id, scope_key, unit_price)
    REFERENCES contractor_certificate_lines (certificate_id, version, work_order_item_id, scope_key, unit_price)
    ON DELETE RESTRICT;
