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

  // The outbox is read again after every save; the ops it holds are the same most of the time.
  const ops = useMemo(
    () => (source === null ? [] : ownOpsOf(entries, source.serverTime)),
    [entries, source],
  );
  const stable = useRef(ops);
  const key = opsKey(ops);
  const keyRef = useRef(key);
  if (keyRef.current !== key) {
    keyRef.current = key;
    stable.current = ops;
  }
  const own = stable.current;

  const catalog = bundle?.catalog;
  const materials = bundle?.materials;
  return useMemo(() => {
    if (source === null) return null;
    const state = builtStateOf(
      source,
      own,
      { catalog: catalog ?? [], materials },
      locale === 'ar' ? 'م' : 'm',
    );
    return { source, state };
  }, [source, own, catalog, materials, locale]);
}
