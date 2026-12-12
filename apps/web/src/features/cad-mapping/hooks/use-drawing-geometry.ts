'use client';

import { useEffect, useMemo, useRef } from 'react';
import {
  useDrawingView,
  useDrawingViewState,
  useRequestDrawingView,
} from '@/features/design-revisions/api/queries';
import type { DrawingView } from '@ftth/shared';
import { drawingGeometry, type DrawingGeometry } from '../model/drawing-geometry';

/** loading → (preparing while the worker renders the view) → ready, or unavailable. */
export type DrawingGeometryStatus = 'loading' | 'preparing' | 'ready' | 'unavailable';

export interface DrawingGeometryState {
  status: DrawingGeometryStatus;
  geometry: DrawingGeometry | null;
  /** The view file itself: «اختار من الرسمة» draws it as AutoCAD shows it. */
  view?: DrawingView | null;
}

/**
 * The whole drawing for the mapping screen, from the drawing view file (ADR-039). A file whose view
 * was never rendered is queued once when the user may write, then polled until it is ready.
 */
export function useDrawingGeometry(
  projectId: string,
  cadFileId: string,
  enabled: boolean,
  canRequest: boolean,
): DrawingGeometryState {
  const state = useDrawingViewState(projectId, cadFileId, enabled);
  const request = useRequestDrawingView(projectId, cadFileId);
  const status = state.data?.status;
  const asked = useRef(false);
  const mutate = request.mutate;
  useEffect(() => {
    if (!enabled || !canRequest || status !== 'none' || asked.current) return;
    asked.current = true;
    mutate();
  }, [enabled, canRequest, status, mutate]);

  const view = useDrawingView(projectId, cadFileId, enabled && status === 'ready');
  const geometry = useMemo(() => (view.data ? drawingGeometry(view.data) : null), [view.data]);

  if (geometry) return { status: 'ready', geometry, view: view.data ?? null };
  if (
    !enabled ||
    state.isError ||
    view.isError ||
    request.isError ||
    status === 'failed' ||
    (status === 'none' && !canRequest)
  ) {
    return { status: 'unavailable', geometry: null };
  }
  if (status === 'queued' || status === 'none') return { status: 'preparing', geometry: null };
  return { status: 'loading', geometry: null };
}
