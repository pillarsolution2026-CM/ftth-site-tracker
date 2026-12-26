import { useEffect, useRef, useState } from 'react';
import type { HandleLook } from '@ftth/shared';
import type { CadMode } from '@ftth/ui-tokens';
import type { DrawingScene } from '../../drawings/model/drawing-viewer';
import { buildPlacedFrame, frameIsStale, type PlacedFrame } from '../model/background';
import type { Viewport } from '../model/viewport';

/** While the drawing moves, a stale frame is rebuilt at most this often. */
export const REBUILD_EVERY_MS = 150;
/** Once it stops, the frame is rebuilt for the exact zoom (sharp lines) after this pause. */
export const SETTLE_MS = 250;

const sameScale = (a: Viewport, b: Viewport) =>
  a.metresPerPixel === b.metresPerPixel && a.widthPx === b.widthPx && a.heightPx === b.heightPx;

/**
 * The background frame for the current camera, rebuilt sparingly: a pan inside the frame's
 * window only moves it (the canvas applies `frameTransform`), a zoom or a pan out of the window
 * rebuilds it at most every REBUILD_EVERY_MS, and a last rebuild follows when the finger stops.
 * So the thousands of drawing shapes are never rebuilt on every pan frame.
 */
export function useBackgroundFrame(
  scene: DrawingScene | null,
  viewport: Viewport | null,
  mode: CadMode,
  /** ADR-097: how the As-Built drawing shows each entity; absent = the plain drawing. */
  looks?: ReadonlyMap<string, HandleLook>,
): PlacedFrame | null {
  const [placed, setPlaced] = useState<PlacedFrame | null>(null);
  const builtFor = useRef<{
    scene: DrawingScene;
    mode: CadMode;
    looks: ReadonlyMap<string, HandleLook> | undefined;
  } | null>(null);
  const lastBuild = useRef(0);
  const latest = useRef({ scene, viewport, mode, looks });
  latest.current = { scene, viewport, mode, looks };

  useEffect(() => {
    if (!scene || !viewport) {
      builtFor.current = null;
      setPlaced(null);
      return;
    }
    const build = () => {
      const now = latest.current;
      if (!now.scene || !now.viewport) return;
      builtFor.current = { scene: now.scene, mode: now.mode, looks: now.looks };
      lastBuild.current = Date.now();
      setPlaced(buildPlacedFrame(now.scene, now.viewport, now.mode, now.looks));
    };
    const held = builtFor.current;
    if (!placed || !held || held.scene !== scene || held.mode !== mode || held.looks !== looks) {
      build();
      return;
    }
    if (frameIsStale(placed.at, viewport)) {
      const wait = REBUILD_EVERY_MS - (Date.now() - lastBuild.current);
      if (wait <= 0) {
        build();
        return;
      }
      const timer = setTimeout(build, wait);
      return () => clearTimeout(timer);
    }
    if (sameScale(placed.at, viewport)) return;
    const timer = setTimeout(build, SETTLE_MS);
    return () => clearTimeout(timer);
    // `placed` is read to decide, not to trigger: a new frame needs no new decision.
  }, [scene, viewport, mode, looks]);

  return placed;
}
