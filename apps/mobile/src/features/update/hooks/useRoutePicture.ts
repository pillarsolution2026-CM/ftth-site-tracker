import { useMemo } from 'react';
import {
  executedStretches,
  type LinePart,
  type OfflineFeature,
  type ProjectXY,
} from '@ftth/shared';
import type { Polyline } from '@ftth/geo';
import { buildScene, type DrawingScene } from '../../drawings/model/drawing-viewer';
import { useField } from '../../sync/hooks/FieldProvider';
import { useBuiltState } from '../../sync/hooks/useBuiltState';
import { lineOfFeature, shownPartOf, type ShownPart } from '../model/part-picker';

export interface RoutePicture {
  /** The route as drawn: the stored state's way, else the route's own line of the bundle. */
  line: Polyline | null;
  /** The drawing under the route, as the site map draws it. */
  scene: DrawingScene | null;
  /** Stretches already executed on the route for one work-order line. */
  stretchesOf(workOrderItemIds: readonly string[]): readonly (readonly ProjectXY[])[];
  shownOf(part: LinePart | null): ShownPart | null;
}

/** What the part picker draws for one route (ADR-097); works without the stored state. */
export function useRoutePicture(feature: Pick<OfflineFeature, 'id' | 'geometry'>): RoutePicture {
  const { bundle, background } = useField();
  const built = useBuiltState(bundle?.revision?.drawingId ?? null);
  const state = built?.state ?? null;
  const scene = useMemo(() => (background ? buildScene(background.view) : null), [background]);
  const line = useMemo(
    () =>
      lineOfFeature(
        state,
        feature.id,
        feature.geometry.type === 'LineString' ? feature.geometry.coordinates : null,
      ),
    [state, feature.id, feature.geometry],
  );
  return useMemo(
    () => ({
      line,
      scene,
      stretchesOf: (itemIds) =>
        state === null ? [] : itemIds.flatMap((id) => executedStretches(state, feature.id, id)),
      shownOf: (part) => (line === null ? null : shownPartOf(state, feature.id, line, part)),
    }),
    [line, scene, state, feature.id],
  );
}
