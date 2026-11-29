-- 0035 Phase 5 part 5-A (ADR-063, owner 2026-11-29): the علاوة % differs by place, so it is a
-- field of the work order (PM / admin; NULL = no allowance line). Each frozen certificate version
-- keeps the % it was issued / revised with; versions frozen before this migration have NULL (their
-- totals JSON was computed without an allowance).

ALTER TABLE work_orders
  ADD COLUMN allowance_percent numeric(7, 4),
  ADD CONSTRAINT work_orders_allowance_percent_range
    CHECK (allowance_percent IS NULL OR allowance_percent BETWEEN 0 AND 100);

ALTER TABLE client_certificate_versions
  ADD COLUMN allowance_percent numeric(7, 4),
  ADD CONSTRAINT client_certificate_versions_allowance_percent_range
    CHECK (allowance_percent IS NULL OR allowance_percent BETWEEN 0 AND 100);
