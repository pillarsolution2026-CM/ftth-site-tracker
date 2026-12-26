import {
  buildDrawingState,
  withUnsent,
  type DrawingState,
  type DrawingStateSource,
  type OfflineBundle,
  type OfflineFeature,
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
): { own: DrawingStateSource; state: DrawingState } {
  const own = withUnsent(source, ops, { items: bundle.catalog, materials: bundle.materials ?? [] });
  return { own, state: buildDrawingState(own, { metre }) };
}

/**
 * The features of the site map with the elements the supervisor added that the bundle does not
 * carry yet: his own unsent ones (from `withUnsent`) until the next refresh brings them in the
 * bundle's features. The same array while there is nothing to add.
 */
export function withAddedFeatures(
  features: readonly OfflineFeature[],
  own: DrawingStateSource | null,
): readonly OfflineFeature[] {
  if (own === null) return features;
  const known = new Set(features.map((feature) => feature.id));
  const added = own.elements
    .filter((element) => element.origin === 'added' && !element.removed && !known.has(element.id))
    .map(
      (element): OfflineFeature => ({
        id: element.id,
        type: element.type,
        code: element.code,
        layer: element.layer,
        geometry: element.geometry,
        lengthM: element.lengthM,
      }),
    );
  return added.length === 0 ? features : [...features, ...added];
}
