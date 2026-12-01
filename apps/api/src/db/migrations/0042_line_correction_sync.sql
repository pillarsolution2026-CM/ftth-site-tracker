-- 0042 ADR-070 (mobile M2): the phone corrects a returned line offline.
--
-- A correction travels through the sync path (`sync_operations`, same idempotency) as the new op
-- kind `execution_line.correct`.

ALTER TABLE sync_operations DROP CONSTRAINT sync_operations_kind_check;
ALTER TABLE sync_operations ADD CONSTRAINT sync_operations_kind_check
  CHECK (kind IN ('execution_update.record', 'asbuilt_edit.record', 'placement_point.propose',
                  'execution_line.correct'));

-- From now on every decision and correction bumps the update's `sync_seq` (the API updates the row
-- even when the update's own status stays the same). Updates that already hold a returned line
-- are bumped once here, so phones pull their line states without waiting for the next decision.
-- The guard of 0006 allows this (only `sync_seq` changes) and takes the new number.
UPDATE execution_updates u
SET status = u.status
WHERE EXISTS (SELECT 1 FROM execution_line_state s
              WHERE s.update_id = u.id AND s.status = 'returned');
