import { useMemo, useRef } from 'react';
import type { DrawingState, DrawingStateSource } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { builtStateOf, opsKey, ownOpsOf } from '../model/built-state';
import { useField } from './FieldProvider';

export interface BuiltState {
  /** The downloaded state of the drawing, as kept on the phone. */
  source: DrawingStateSource;
  /** The drawing with the device's own unsent work on it (ADR-097). */
  state: DrawingState;
  /** `source` with that unsent work added: the elements, ticks and edits `state` was built from. */
  own: DrawingStateSource;
}

/**
 * The As-Built drawing of `drawingId` as the phone sees it, offline: the state last downloaded plus
 * the operations still waiting in the outbox and those applied after it was built; refused ones
 * stay out. null while the phone has no state of that drawing (never downloaded, an older server):
 * callers then fall back to the bundle, and recording is never blocked. It is rebuilt only when
 * the state, the catalog or that set of operations changes, never on every render.
 */
export function useBuiltState(drawingId: string | null): BuiltState | null {
  const { drawingState, entries, bundle } = useField();
  const { locale } = useI18n();
  const source =
    drawingId !== null && drawingState?.drawing.drawingId === drawingId ? drawingState : null;

  // The outbox is read again after every save; the ops it holds are the same most of the time, so
  // the list is kept while its operations are the same ones.
  const fresh = useMemo(
    () => (source === null ? [] : ownOpsOf(entries, source.serverTime)),
    [entries, source],
  );
  const kept = useRef(fresh);
  if (opsKey(kept.current) !== opsKey(fresh)) kept.current = fresh;
  const ops = kept.current;

  const catalog = bundle?.catalog;
  const materials = bundle?.materials;
  return useMemo(() => {
    if (source === null) return null;
    const built = builtStateOf(
      source,
      ops,
      { catalog: catalog ?? [], materials },
      locale === 'ar' ? 'م' : 'm',
    );
    return { source, ...built };
  }, [source, ops, catalog, materials, locale]);
}
