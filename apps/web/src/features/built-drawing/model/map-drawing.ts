import {
  buildDrawingScene,
  buildDrawingState,
  withUnsent,
  type DrawingScene,
  type DrawingState,
  type DrawingStateSource,
  type DrawingView,
  type SyncOp,
  type UnsentCatalog,
} from '@ftth/shared';
import { buildBuiltLayers, hasOriginal, type BuiltLayers } from './built-layers';

/** Everything the canvas needs of one drawing as it stands (ADR-097). */
export interface MapDrawing {
  state: DrawingState;
  scene: DrawingScene;
  layers: BuiltLayers;
}

/**
 * The drawing as it stands, for a map other than the drawing tab (the recording screen's): the
 * server's state with the device's own unsent operations laid on it, so what was just recorded
 * shows at once. With nothing unsent the state already built is reused.
 */
export function buildMapDrawing(
  source: DrawingStateSource,
  view: DrawingView | null,
  options: {
    metre: string;
    unsent?: readonly SyncOp[];
    catalog?: UnsentCatalog;
    /** The state of `source` when the caller has built it already. */
    state?: DrawingState | null;
  },
): MapDrawing {
  const ops = options.unsent ?? [];
  const merged =
    ops.length > 0
      ? withUnsent(source, ops, options.catalog ?? { items: [], materials: [] })
      : source;
  const state =
    merged === source && options.state
      ? options.state
      : buildDrawingState(merged, { metre: options.metre });
  const scene = buildDrawingScene(merged, state, { original: hasOriginal(merged, view) });
  return { state, scene, layers: buildBuiltLayers(merged, scene, view) };
}
