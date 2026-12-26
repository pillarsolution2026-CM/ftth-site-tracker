'use client';

import { useEffect, useMemo, useRef } from 'react';
import { placeDrawingLabels, type DrawingScene, type DrawingState } from '@ftth/shared';
import { useI18n } from '@/shared/i18n/locale-provider';
import { toScreen, type Viewport } from '@/features/recording/model/map-model';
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
import { paintFrame, type PaintOptions } from '../model/paint';

export interface BuiltSurfaceProps {
  layers: BuiltLayers;
  scene: DrawingScene;
  state: DrawingState;
  vp: Viewport;
  showTexts: boolean;
  showOriginal: boolean;
  selectedId: string | null;
  /** The selected element's own shape, ringed on the canvas; null: the caller marks it itself. */
  selected?: PaintOptions['selected'];
  canvasTestId?: string;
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
 * The As-Built drawing itself: the original by look, the scene's lines, symbols and marks on a
 * canvas, and the texts of the elements as blocks over it. It has no interaction of its own: the
 * screen that owns the viewport (the drawing tab, the recording map) handles pan, zoom and picking.
 */
export function BuiltSurface({
  layers,
  scene,
  state,
  vp,
  showTexts,
  showOriginal,
  selectedId,
  selected = null,
  canvasTestId = 'built-canvas-surface',
}: BuiltSurfaceProps) {
  const { t, dir } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);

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
    <>
      <canvas
        ref={canvas}
        className="absolute inset-0 block"
        style={{ width: vp.widthPx, height: vp.heightPx }}
        aria-hidden="true"
        data-testid={canvasTestId}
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
    </>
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
