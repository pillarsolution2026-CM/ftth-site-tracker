import type {
  CorrectLineOp,
  ExecutionUpdate,
  ProposePlacementPointOp,
  RecordUpdateOp,
  SetElementStateOp,
} from '@ftth/shared';
import type { OutboxEntry } from '@ftth/sync';

export type PendingRow =
  | { type: 'update'; entry: OutboxEntry; op: RecordUpdateOp }
  | { type: 'gps_point'; entry: OutboxEntry; op: ProposePlacementPointOp }
  /** ADR-071: a correction of a returned line, saved on this phone. */
  | { type: 'correction'; entry: OutboxEntry; op: CorrectLineOp }
  /** ADR-097: «خلص» of an element, or taking it back. */
  | { type: 'tick'; entry: OutboxEntry; op: SetElementStateOp };

/**
 * Operations the «في الانتظار» list shows: execution updates and GPS point proposals. As-Built
 * edits have their own list. The switch is exhaustive, so a new op kind must be handled here.
 */
export function pendingRows(entries: readonly OutboxEntry[]): PendingRow[] {
  return entries.flatMap((entry): PendingRow[] => {
    const op = entry.op;
    switch (op.kind) {
      case 'execution_update.record':
        return [{ type: 'update', entry, op }];
      case 'placement_point.propose':
        return [{ type: 'gps_point', entry, op }];
      case 'execution_line.correct':
        return [{ type: 'correction', entry, op }];
      case 'element_state.set':
        return [{ type: 'tick', entry, op }];
      case 'asbuilt_edit.record':
        return [];
      default: {
        const unhandled: never = op;
        return unhandled;
      }
    }
  });
}

/** Remote execution-update review is looked up only for updates. */
export function reviewFor(
  row: PendingRow,
  remote: ReadonlyMap<string, ExecutionUpdate>,
): ExecutionUpdate | undefined {
  return row.type === 'update' ? remote.get(row.entry.clientOpId) : undefined;
}
