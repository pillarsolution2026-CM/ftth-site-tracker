-- 0032 Phase 5 part 2 (ADR-063): QC review PER LINE of the work recorded on the phones.
-- Every decision and every quantity correction is a new immutable row; the line's current state is
-- derived from them (view execution_line_state). execution_update_lines itself never changes.
-- execution_updates.status stays what the phone reads: the API sets it from the line states after
-- each decision / correction (the update guard allows status and review fields to change, and bumps
-- sync_seq so the phone pulls the change).

CREATE TABLE execution_line_decisions (
  project_id   uuid        NOT NULL,
  update_id    uuid        NOT NULL,
  line_no      integer     NOT NULL CHECK (line_no >= 1),
  decision_no  integer     NOT NULL CHECK (decision_no >= 1),
  decision     text        NOT NULL CHECK (decision IN ('approve', 'reject', 'return')),
  reason       text        CHECK (length(reason) <= 2000),
  decided_by   uuid        NOT NULL REFERENCES users (id),
  decided_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (update_id, line_no, decision_no),
  CONSTRAINT execution_line_decisions_line_fkey
    FOREIGN KEY (update_id, line_no) REFERENCES execution_update_lines (update_id, line_no),
  CONSTRAINT execution_line_decisions_update_fkey
    FOREIGN KEY (project_id, update_id) REFERENCES execution_updates (project_id, id),
  CONSTRAINT execution_line_decisions_reason CHECK (decision = 'approve' OR reason IS NOT NULL)
);
CREATE INDEX execution_line_decisions_project_idx ON execution_line_decisions (project_id, update_id);

-- The supervisor's answer to a returned line. `decision_no` = the decision it answers (the return);
-- a correction whose decision_no is >= the latest decision's number makes the line pending again.
CREATE TABLE execution_line_corrections (
  project_id       uuid           NOT NULL,
  update_id        uuid           NOT NULL,
  line_no          integer        NOT NULL CHECK (line_no >= 1),
  correction_no    integer        NOT NULL CHECK (correction_no >= 1),
  decision_no      integer        NOT NULL CHECK (decision_no >= 1),
  quantity_before  numeric(18, 4) NOT NULL,
  quantity_after   numeric(18, 4) NOT NULL CHECK (quantity_after > 0),
  length_m         numeric(18, 4) CHECK (length_m > 0),
  width_m          numeric(18, 4) CHECK (width_m > 0),
  depth_m          numeric(18, 4) CHECK (depth_m > 0),
  note             text           CHECK (length(note) <= 2000),
  corrected_by     uuid           NOT NULL REFERENCES users (id),
  corrected_at     timestamptz    NOT NULL DEFAULT now(),
  PRIMARY KEY (update_id, line_no, correction_no),
  CONSTRAINT execution_line_corrections_line_fkey
    FOREIGN KEY (update_id, line_no) REFERENCES execution_update_lines (update_id, line_no),
  CONSTRAINT execution_line_corrections_update_fkey
    FOREIGN KEY (project_id, update_id) REFERENCES execution_updates (project_id, id),
  CONSTRAINT execution_line_corrections_dims CHECK (
    (length_m IS NULL) = (width_m IS NULL) AND (length_m IS NULL) = (depth_m IS NULL))
);
CREATE INDEX execution_line_corrections_project_idx ON execution_line_corrections (project_id, update_id);

CREATE TRIGGER execution_line_decisions_append_only BEFORE UPDATE OR DELETE ON execution_line_decisions
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER execution_line_decisions_no_truncate BEFORE TRUNCATE ON execution_line_decisions
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER execution_line_corrections_append_only BEFORE UPDATE OR DELETE ON execution_line_corrections
  FOR EACH ROW EXECUTE FUNCTION execution_reject_mutation();
CREATE TRIGGER execution_line_corrections_no_truncate BEFORE TRUNCATE ON execution_line_corrections
  FOR EACH STATEMENT EXECUTE FUNCTION execution_reject_mutation();

-- Trial data: an update already approved / rejected as a whole becomes that decision on each of its
-- lines, so the history is complete and the code has no "legacy update" case.
INSERT INTO execution_line_decisions
  (project_id, update_id, line_no, decision_no, decision, reason, decided_by, decided_at)
SELECT l.project_id, l.update_id, l.line_no, 1,
       CASE u.status WHEN 'approved' THEN 'approve' ELSE 'reject' END,
       CASE u.status WHEN 'rejected' THEN COALESCE(u.review_reason, '-') END,
       COALESCE(u.reviewed_by, u.user_id), COALESCE(u.reviewed_at, u.received_at)
FROM execution_update_lines l
JOIN execution_updates u ON u.project_id = l.project_id AND u.id = l.update_id
WHERE u.status IN ('approved', 'rejected');

-- One row per line: its status, the quantity in force (last correction, else the recorded one) and
-- the counters of the reviewer's optimistic check.
CREATE VIEW execution_line_state AS
SELECT l.project_id, l.update_id, l.line_no, l.role, l.work_order_item_id, l.contractor_line_id,
       COALESCE(c.quantity_after, l.quantity) AS quantity,
       l.quantity AS recorded_quantity,
       COALESCE(d.decision_no, 0) AS decision_count,
       COALESCE(c.correction_no, 0) AS correction_count,
       CASE
         WHEN d.decision IS NULL THEN 'pending'
         WHEN d.decision = 'approve' THEN 'approved'
         WHEN d.decision = 'reject' THEN 'rejected'
         WHEN c.decision_no >= d.decision_no THEN 'pending'
         ELSE 'returned'
       END AS status
FROM execution_update_lines l
LEFT JOIN LATERAL (
  SELECT x.decision, x.decision_no FROM execution_line_decisions x
  WHERE x.update_id = l.update_id AND x.line_no = l.line_no
  ORDER BY x.decision_no DESC LIMIT 1) d ON true
LEFT JOIN LATERAL (
  SELECT y.quantity_after, y.correction_no, y.decision_no FROM execution_line_corrections y
  WHERE y.update_id = l.update_id AND y.line_no = l.line_no
  ORDER BY y.correction_no DESC LIMIT 1) c ON true;

-- The two contractor-cap backstops of 0027 count recorded work per LINE now: a rejected line frees
-- its quantity, and a corrected line counts at the quantity in force (ADR-063; same rule as the API).
CREATE OR REPLACE FUNCTION execution_update_lines_contractor_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  line_item  uuid;
  line_qty   numeric;
  recorded   numeric;
BEGIN
  IF NEW.contractor_line_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT work_order_item_id, quantity INTO line_item, line_qty
    FROM contractor_lines
    WHERE project_id = NEW.project_id AND id = NEW.contractor_line_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW;  -- the foreign key reports it
  END IF;
  IF line_item IS DISTINCT FROM NEW.work_order_item_id THEN
    RAISE EXCEPTION 'the contractor line belongs to another work-order line'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(sum(s.quantity), 0) INTO recorded
    FROM execution_line_state s
    WHERE s.contractor_line_id = NEW.contractor_line_id AND s.status <> 'rejected';
  IF recorded + NEW.quantity > line_qty THEN
    RAISE EXCEPTION 'contractor quantity exceeded (contractor line %, quantity %, recorded %, requested %)',
      NEW.contractor_line_id, line_qty, recorded, NEW.quantity USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION contractor_lines_check_recorded() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  recorded numeric;
BEGIN
  IF NEW.quantity >= OLD.quantity THEN
    RETURN NEW;
  END IF;
  SELECT COALESCE(sum(s.quantity), 0) INTO recorded
    FROM execution_line_state s
    WHERE s.contractor_line_id = NEW.id AND s.status <> 'rejected';
  IF NEW.quantity < recorded THEN
    RAISE EXCEPTION 'contractor quantity below the recorded work (contractor line %, recorded %, requested %)',
      NEW.id, recorded, NEW.quantity USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
