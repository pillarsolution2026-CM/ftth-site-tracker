'use client';

import { useEffect, useMemo, useRef } from 'react';
import { placeDrawingLabels, type DrawingScene, type DrawingState } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/form-controls';
import { useI18n } from '@/shared/i18n/locale-provider';
import { MAP_BG } from '@/features/recording/model/drawing-background';
import { toScreen, type Bounds, type MapFeature } from '@/features/recording/model/map-model';
import { useCanvasViewport } from '../hooks/use-canvas-viewport';
import type { BuiltLayers } from '../model/built-layers';
import {
  blockSize,
  isEmptyBlock,
  labelBlock,
  labelPriority,
  LABEL_MAX_METRES_PER_PIXEL,
  type ChipKind,
  type LabelBlock,
} from '../model/label-content';
import { paintFrame } from '../model/paint';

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

const CHIP_CLASS: Record<ChipKind, string> = {
  complete: 'border-transparent bg-[#0f7a4f] text-white',
  civil: 'border-[#0f7a4f] bg-[#cdeedd] text-[#0b4d32]',
  open: 'border-[#d99a00] bg-[#3a2b00] text-[#ffd666]',
  waiting: 'border-dashed border-[#ffb300] bg-black text-[#ffd666]',
  cancelled: 'border-dashed border-[#9aa0a6] bg-black text-[#d0d4d8]',
  cancelWaiting: 'border-dashed border-[#ffb300] bg-black text-[#ffd666]',
  removed: 'border-dashed border-[#9aa0a6] bg-black text-[#d0d4d8]',
};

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
  const { t, dir } = useI18n();
  const view = useCanvasViewport(features, fitTo, onPick);
  const { viewport: vp, zoomTo } = view;
  const canvas = useRef<HTMLCanvasElement>(null);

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

  // One frame at most per change of the view: the view itself reaches here once per frame.
  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    const width = Math.round(vp.widthPx * dpr);
    const height = Math.round(vp.heightPx * dpr);
    if (node.width !== width) node.width = width;
    if (node.height !== height) node.height = height;
    paintFrame(ctx, layers, scene, vp, { showOriginal, selectedId, selected, dpr });
  }, [layers, scene, vp, showOriginal, selectedId, selected]);

  // Each text block with where its element is; a block with nothing to say is left out.
  const entries = useMemo(
    () =>
      scene.labels
        .map((label, index) => ({
          index,
          at: label.at,
          block: labelBlock(label, state.elements.get(label.elementId)),
        }))
        .filter((entry) => !isEmptyBlock(entry.block)),
    [scene, state],
  );

  const placed = useMemo(() => {
    if (!showTexts || vp.metresPerPixel > LABEL_MAX_METRES_PER_PIXEL) return [];
    const near: {
      label: (typeof entries)[number];
      x: number;
      y: number;
      width: number;
      height: number;
      priority: number;
    }[] = [];
    for (const entry of entries) {
      const { sx, sy } = toScreen(vp, entry.at[0], entry.at[1]);
      // Off screen: no room is spent on it.
      if (sx < 0 || sy < 0 || sx > vp.widthPx || sy > vp.heightPx) continue;
      near.push({
        label: entry,
        x: sx,
        y: sy,
        ...blockSize(entry.block, (key) => t(key).length * 7),
        priority: entry.block.elementId === selectedId ? Infinity : labelPriority(entry.block),
      });
    }
    return placeDrawingLabels(near, { widthPx: vp.widthPx, heightPx: vp.heightPx });
  }, [entries, vp, showTexts, selectedId, t]);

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
        <canvas
          ref={canvas}
          className="absolute inset-0 block"
          style={{ width: vp.widthPx, height: vp.heightPx }}
          aria-hidden="true"
          data-testid="built-canvas-surface"
        />
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {placed.map(({ label: entry, left, top, width }) => (
            <LabelView
              key={entry.index}
              block={entry.block}
              left={left}
              top={top}
              width={width}
              selected={entry.block.elementId === selectedId}
              pageDir={dir}
            />
          ))}
        </div>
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

function LabelView({
  block,
  left,
  top,
  width,
  selected,
  pageDir,
}: {
  block: LabelBlock;
  left: number;
  top: number;
  width: number;
  selected: boolean;
  pageDir: 'rtl' | 'ltr';
}) {
  const { t } = useI18n();
  return (
    <div
      data-label={block.elementId}
      data-selected={selected ? 'true' : undefined}
      className={`absolute rounded bg-black/75 px-1 text-[13px] leading-[17px] text-white ${selected ? 'outline-2 outline-[#00e5ff]' : ''}`}
      style={{ left, top, width, direction: 'ltr' }}
    >
      {block.title !== null ? <div className="font-bold">{block.title}</div> : null}
      {block.above.map((line, i) => (
        <div key={`a${i}`} className="font-bold">
          {line}
        </div>
      ))}
      {block.below.map((line, i) => (
        <div key={`b${i}`} className="font-bold">
          {line}
        </div>
      ))}
      {block.plan.map((line, i) => (
        <div key={`p${i}`} className="text-[#aab0b6]">
          {line}
        </div>
      ))}
      {block.items.map((item) => (
        <div key={item.key}>
          {item.waiting ? '⏳ ' : ''}
          {item.text}
        </div>
      ))}
      <div className="flex flex-col items-start gap-0.5">
        {block.chips.map((chip) => (
          <span
            key={chip.kind}
            dir={pageDir}
            className={`inline-block rounded-md border px-1.5 text-[12px] font-semibold ${CHIP_CLASS[chip.kind]}`}
          >
            {chip.icon} {t(chip.key)}
          </span>
        ))}
      </div>
    </div>
  );
}
