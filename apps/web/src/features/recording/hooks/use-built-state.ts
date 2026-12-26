'use client';

import { useMemo } from 'react';
import { buildDrawingState } from '@ftth/shared';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useDrawingStateQuery, useRefreshState } from '../api/queries';
import type { RecordingApi } from '../api/recording-api';

/**
 * The As-Built drawing of the picked drawing (ADR-097), built once from the server's answer with
 * the same code the phone and the server use. `state` is null while it loads or when it cannot be
 * read: the page then works without the parts that need it.
 */
export function useBuiltState(api: RecordingApi, projectId: string, drawingId: string | null) {
  const { t } = useI18n();
  const query = useDrawingStateQuery(api, projectId, drawingId);
  const refresh = useRefreshState(projectId);
  const metre = t('builtDrawing.metre');
  const source = query.data ?? null;
  const state = useMemo(
    () => (source ? buildDrawingState(source, { metre }) : null),
    [source, metre],
  );
  return { source, state, refresh };
}

export type BuiltState = ReturnType<typeof useBuiltState>;
