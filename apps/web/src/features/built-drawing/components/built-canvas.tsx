'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { DrawingScene, DrawingState } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/form-controls';
import { useI18n } from '@/shared/i18n/locale-provider';
import { MAP_BG } from '@/features/recording/model/drawing-background';
import type { Bounds, MapFeature } from '@/features/recording/model/map-model';
import { useCanvasViewport } from '../hooks/use-canvas-viewport';
import type { BuiltLayers } from '../model/built-layers';
import { BuiltSurface } from './built-surface';

interface Props {
  layers: BuiltLayers;
  scene: DrawingScene;
  state: DrawingState;
  /** The elements as they are picked (click or tap). */
  features: readonly MapFeature[];
  fitTo: Bounds | null;
  selectedId: string | null;
  onPick: (id: string | null) => void;
  showTexts: boolean;
  onShowTexts: (value: boolean) => void;
  showOriginal: boolean;
  onShowOriginal: (value: boolean) => void;
  /** A pick from a list: the drawing zooms to it once (the `seq` makes it new). */
  focus: { id: string; seq: number } | null;
}

/**
 * The As-Built drawing on one canvas (read-only): the original by look, the scene's lines, symbols
 * and marks; the texts of the elements as blocks over it. Drag to pan, wheel or pinch to zoom, click
 * or tap an element to select it; arrow keys, + / − and 0 work when it has focus. The panel next to
 * it carries the same facts as text, so the canvas itself is hidden from a screen reader.
 */
export function BuiltCanvas({
  layers,
  scene,
  state,
  features,
  fitTo,
  selectedId,
  onPick,
  showTexts,
  onShowTexts,
  showOriginal,
  onShowOriginal,
  focus,
}: Props) {
  const { t } = useI18n();
  const view = useCanvasViewport(features, fitTo, onPick);
  const { viewport: vp, zoomTo } = view;

  const zoomed = useRef<number | null>(null);
  useEffect(() => {
    if (focus === null || focus.id !== selectedId || zoomed.current === focus.seq) return;
    zoomed.current = focus.seq;
    zoomTo(focus.id);
  }, [focus, selectedId, zoomTo]);

  const selected = useMemo(() => {
    const element = selectedId === null ? undefined : state.elements.get(selectedId);
    if (!element) return null;
    const points =
      element.geometry.type === 'Point'
        ? [element.geometry.coordinates]
        : element.geometry.coordinates;
    return { points, type: element.type };
  }, [selectedId, state]);

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={view.container}
        role="group"
        tabIndex={0}
        aria-label={t('builtDrawing.canvas')}
        className="relative h-[28rem] w-full touch-none overflow-hidden rounded-md border border-(--color-border) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) sm:h-[34rem]"
        style={{ backgroundColor: MAP_BG, direction: 'ltr' }}
        data-testid="built-canvas"
        {...view.handlers}
      >
        <BuiltSurface
          layers={layers}
          scene={scene}
          state={state}
          vp={vp}
          showTexts={showTexts}
          showOriginal={showOriginal}
          selectedId={selectedId}
          selected={selected}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={view.zoomIn} aria-label={t('builtDrawing.zoomIn')}>
          +
        </Button>
        <Button variant="outline" onClick={view.zoomOut} aria-label={t('builtDrawing.zoomOut')}>
          −
        </Button>
        <Button variant="outline" onClick={view.fit}>
          {t('builtDrawing.fit')}
        </Button>
        <Checkbox
          id="built-show-texts"
          label={t('builtDrawing.showTexts')}
          checked={showTexts}
          onChange={(event) => onShowTexts(event.target.checked)}
        />
        <Checkbox
          id="built-show-original"
          label={t('builtDrawing.showOriginal')}
          checked={showOriginal}
          disabled={!layers.hasBackground}
          onChange={(event) => onShowOriginal(event.target.checked)}
        />
      </div>
    </div>
  );
}
