import { useMemo } from 'react';
import { buildDrawingScene, type DrawingScene } from '@ftth/shared';
import type { BuiltState } from '../../sync/hooks/useBuiltState';

/**
 * The shapes of the As-Built drawing (ADR-097) for the site map, or null while the phone has no
 * state of the drawing (then the map draws as before). Built once per state: a pan or a zoom
 * changes the camera only, never this, and `useBuiltState` keeps the same object until the work or
 * the state really changes.
 */
export function useBuiltScene(built: BuiltState | null): DrawingScene | null {
  return useMemo(
    () => (built === null ? null : buildDrawingScene(built.own, built.state)),
    [built],
  );
}
