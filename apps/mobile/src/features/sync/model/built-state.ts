import {
  buildDrawingState,
  withUnsent,
  type DrawingState,
  type DrawingStateSource,
  type OfflineBundle,
  type SyncOp,
} from '@ftth/shared';
import type { OutboxEntry } from '@ftth/sync';
import { bundleLacks } from '../../update/model/update-wizard';

/**
 * The device's own work the downloaded state does not hold (ADR-097): the operations still waiting
 * in the outbox, and those the server applied after the state was built (so nothing disappears
 * between sending and the next refresh). Refused ones are left out. Oldest first: the order they
 * were saved in, as `withUnsent` expects. `entries` come newest first from the store.
 */
export function ownOpsOf(entries: readonly OutboxEntry[], stateServerTime: string): SyncOp[] {
  return entries
    .filter((entry) => bundleLacks(entry, stateServerTime))
    .map((entry) => entry.op)
    .reverse();
}

/** A stable key of the ops: building the state again only when they really changed. */
export const opsKey = (ops: readonly SyncOp[]): string => ops.map((op) => op.clientOpId).join(',');

/** The drawing as the phone knows it: the downloaded state with its own unsent work on it. */
export function builtStateOf(
  source: DrawingStateSource,
  ops: readonly SyncOp[],
  bundle: Pick<OfflineBundle, 'catalog' | 'materials'>,
  metre: string,
): DrawingState {
  return buildDrawingState(
    withUnsent(source, ops, { items: bundle.catalog, materials: bundle.materials ?? [] }),
    { metre },
  );
}
