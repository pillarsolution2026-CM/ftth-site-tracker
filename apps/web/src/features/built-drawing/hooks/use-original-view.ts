'use client';

import { useEffect, useRef } from 'react';
import type { DrawingView } from '@ftth/shared';
import {
  useDrawingView,
  useDrawingViewState,
  useRequestDrawingView,
} from '@/features/design-revisions/api/queries';

export interface OriginalView {
  view: DrawingView | null;
  /**
   * `loading`: on its way; `preparing`: the worker is making it, it shows by itself when ready;
   * `unavailable`: the elements are shown alone.
   */
  status: 'loading' | 'preparing' | 'ready' | 'unavailable';
}

/**
 * The original drawing's flattened view (ADR-039; the CAD screens use the same file). Nobody may
 * have opened the drawing before, so its view may never have been made: whoever may ask for it does
 * it here once, and the page follows it. The elements are shown alone meanwhile.
 */
export function useOriginalView(
  projectId: string,
  cadFileId: string | null,
  canRequest: boolean,
): OriginalView {
  const id = cadFileId ?? '';
  const state = useDrawingViewState(projectId, id, cadFileId !== null);
  const request = useRequestDrawingView(projectId, id);
  const status = state.data?.status;
  const asked = useRef<string | null>(null);
  const mutate = request.mutate;
  useEffect(() => {
    if (cadFileId === null || !canRequest || status !== 'none') return;
    if (asked.current === cadFileId) return;
    asked.current = cadFileId;
    mutate();
  }, [cadFileId, canRequest, status, mutate]);

  const file = useDrawingView(projectId, id, status === 'ready');
  if (cadFileId === null) return { view: null, status: 'unavailable' };
  if (file.data) return { view: file.data, status: 'ready' };
  if (state.isError || file.isError || status === 'failed') {
    return { view: null, status: 'unavailable' };
  }
  if (status === 'none') {
    return { view: null, status: canRequest && !request.isError ? 'preparing' : 'unavailable' };
  }
  return { view: null, status: status === 'queued' ? 'preparing' : 'loading' };
}
