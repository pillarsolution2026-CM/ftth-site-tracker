'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { DrawingView } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { useI18n } from '@/shared/i18n/locale-provider';
import {
  drawBase,
  PathCache,
  type DrawModel,
} from '@/features/design-revisions/model/drawing-draw';
import { EMPTY_PREVIEW } from '@/features/design-revisions/model/drawing-preview';
import { buildScene } from '@/features/design-revisions/model/drawing-scene';
import {
  fitTransform,
  toScreen,
  toWorld,
  type ViewTransform,
} from '@/features/design-revisions/model/view-transform';
import { nearestSnap, type SnapPoint } from '../model/drawing-geometry';

const HEIGHT = 448;
/** OSNAP aperture in screen pixels. */
const APERTURE = 14;
/** A press that moves less than this is a click, more is a pan. */
const CLICK_SLOP = 4;
const WHEEL_STEP = 1.25;

export interface PickerMark {
  label: string;
  x: number;
  y: number;
}
const NO_MARKS: readonly PickerMark[] = [];

/** A problem place to show: zoomed on, ringed, with an arrow toward its far point. */
export interface PickerFocus {
  x: number;
  y: number;
  farX: number;
  farY: number;
  /** Half the width of the zoomed area, drawing units. */
  radius: number;
}

export interface PickedPoint {
  x: number;
  y: number;
  kind: SnapPoint['kind'] | 'free';
}

/**
 * «اختار من الرسمة»: the CAD drawing as AutoCAD shows it (the drawing viewer's own renderer:
 * colours, texts, blocks, hatches, linetypes, arcs, on black). A click snaps to the nearest line end
 * or block insertion point (OSNAP endpoint / insert); drag pans, the wheel zooms.
 */
export function DrawingPicker({
  view,
  snaps,
  picked,
  onPick,
  marks = NO_MARKS,
  focus = null,
  hint,
}: {
  view: DrawingView;
  snaps: readonly SnapPoint[];
  picked: PickedPoint | null;
  onPick: (point: PickedPoint) => void;
  /** Points already paired (P1, P2…): drawn with their number on the drawing. */
  marks?: readonly PickerMark[];
  /** Zoom on this place and point at its far end (the «قبل الحفظ» warning). */
  focus?: PickerFocus | null;
  /** Replaces the picking hint above the drawing. */
  hint?: string;
}) {
  const { t } = useI18n();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [width, setWidth] = useState(0);
  const transform = useRef<ViewTransform | null>(null);
  const hover = useRef<SnapPoint | null>(null);
  const press = useRef<{ sx: number; sy: number; tf: ViewTransform; moved: boolean } | null>(null);
  const frame = useRef<number | null>(null);
  const { model, cache } = useMemo(() => {
    const scene = buildScene(view);
    const drawModel: DrawModel = {
      scene,
      preview: EMPTY_PREVIEW,
      layerShown: (index) => view.layers[index]?.visible ?? true,
      markers: [],
      highlighted: new Set(),
      selected: null,
    };
    return { model: drawModel, cache: new PathCache(scene) };
  }, [view]);
  const live = useRef({ model, cache, picked, width, marks, focus });
  live.current = { model, cache, picked, width, marks, focus };

  const draw = useCallback(() => {
    frame.current = null;
    const element = canvas.current;
    const tf = transform.current;
    const context = element?.getContext('2d');
    const { width: w, model: m, cache: c, picked: chosen, marks: pins, focus: spot } = live.current;
    if (!element || !tf || !context || w <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    const vp = { width: w, height: HEIGHT, dpr };
    drawBase(context, m, c, tf, vp);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.font = 'bold 12px sans-serif';
    context.textBaseline = 'middle';
    for (const mark of pins) {
      const p = toScreen(tf, vp, mark.x, mark.y);
      context.fillStyle = '#facc15';
      context.beginPath();
      context.arc(p.x, p.y, 4, 0, Math.PI * 2);
      context.fill();
      const label = mark.label;
      const boxWidth = context.measureText(label).width + 8;
      context.fillStyle = 'rgba(0,0,0,0.75)';
      context.fillRect(p.x + 6, p.y - 18, boxWidth, 16);
      context.fillStyle = '#facc15';
      context.fillText(label, p.x + 10, p.y - 10);
    }
    if (spot)
      drawFocus(context, toScreen(tf, vp, spot.x, spot.y), toScreen(tf, vp, spot.farX, spot.farY));
    const snap = hover.current;
    if (snap) {
      const p = toScreen(tf, vp, snap.x, snap.y);
      context.strokeStyle = '#22c55e';
      context.lineWidth = 2;
      context.setLineDash([]);
      context.strokeRect(p.x - 6, p.y - 6, 12, 12);
      if (snap.kind === 'insert') {
        context.beginPath();
        context.moveTo(p.x - 6, p.y);
        context.lineTo(p.x + 6, p.y);
        context.moveTo(p.x, p.y - 6);
        context.lineTo(p.x, p.y + 6);
        context.stroke();
      }
    }
    if (chosen) {
      const p = toScreen(tf, vp, chosen.x, chosen.y);
      context.strokeStyle = '#ef4444';
      context.lineWidth = 2;
      context.setLineDash([]);
      context.beginPath();
      context.moveTo(p.x - 9, p.y - 9);
      context.lineTo(p.x + 9, p.y + 9);
      context.moveTo(p.x + 9, p.y - 9);
      context.lineTo(p.x - 9, p.y + 9);
      context.stroke();
    }
  }, []);

  const redraw = useCallback(() => {
    if (frame.current === null && typeof requestAnimationFrame === 'function') {
      frame.current = requestAnimationFrame(draw);
    }
  }, [draw]);

  const fit = useCallback(() => {
    if (width <= 0) return;
    transform.current = fitTransform(focusBounds(focus) ?? view.extents, { width, height: HEIGHT });
    redraw();
  }, [width, view, focus, redraw]);

  // A new problem place: zoom on it.
  useEffect(() => {
    if (!focus || width <= 0) return;
    transform.current = fitTransform(focusBounds(focus) ?? view.extents, { width, height: HEIGHT });
    redraw();
  }, [focus, width, view, redraw]);

  // Follow the container's width; the canvas keeps a sharp backing store on HiDPI screens.
  useEffect(() => {
    const element = canvas.current?.parentElement;
    if (!element) return;
    setWidth(element.clientWidth);
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element || width <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    element.width = Math.round(width * dpr);
    element.height = Math.round(HEIGHT * dpr);
    if (!transform.current)
      transform.current = fitTransform(view.extents, { width, height: HEIGHT });
    redraw();
  }, [width, view, redraw]);

  useEffect(redraw, [picked, model, marks, redraw]);

  // The wheel needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      const tf = transform.current;
      const w = live.current.width;
      if (!tf || w <= 0) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const size = { width: w, height: HEIGHT };
      const sx = event.clientX - box.left;
      const sy = event.clientY - box.top;
      const anchor = toWorld(tf, size, sx, sy);
      const scale = tf.scale * (event.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP);
      // Keep the drawing point under the cursor in place.
      transform.current = {
        scale,
        cx: anchor.x - (sx - w / 2) / scale,
        cy: anchor.y - (HEIGHT / 2 - sy) / scale,
      };
      redraw();
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [redraw]);

  const local = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { sx: event.clientX - box.left, sy: event.clientY - box.top };
  };
  const size = { width, height: HEIGHT };
  const snapAt = (sx: number, sy: number) => {
    const tf = transform.current;
    if (!tf) return null;
    return nearestSnap(snaps, toWorld(tf, size, sx, sy), APERTURE / tf.scale);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">{hint ?? t('mapping.placement.pick.hint')}</p>
      <div className="w-full overflow-hidden rounded-md border border-(--color-border)" dir="ltr">
        <canvas
          ref={canvas}
          role="img"
          aria-label={t('mapping.placement.pick.title')}
          className="block cursor-crosshair touch-none bg-black"
          style={{ width: width > 0 ? `${width}px` : '100%', height: `${HEIGHT}px` }}
          onPointerDown={(event) => {
            if (!transform.current) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            const { sx, sy } = local(event);
            press.current = { sx, sy, tf: transform.current, moved: false };
          }}
          onPointerMove={(event) => {
            const { sx, sy } = local(event);
            const down = press.current;
            if (down) {
              const dx = sx - down.sx;
              const dy = sy - down.sy;
              if (down.moved || Math.hypot(dx, dy) > CLICK_SLOP) {
                down.moved = true;
                transform.current = {
                  ...down.tf,
                  cx: down.tf.cx - dx / down.tf.scale,
                  cy: down.tf.cy + dy / down.tf.scale,
                };
                redraw();
              }
              return;
            }
            const snap = snapAt(sx, sy);
            if (snap !== hover.current) {
              hover.current = snap;
              redraw();
            }
          }}
          onPointerUp={(event) => {
            const down = press.current;
            press.current = null;
            const tf = transform.current;
            if (!down || down.moved || !tf) return;
            const { sx, sy } = local(event);
            const snap = snapAt(sx, sy);
            const at = snap ?? toWorld(tf, size, sx, sy);
            onPick({ x: at.x, y: at.y, kind: snap?.kind ?? 'free' });
          }}
          onPointerLeave={() => {
            if (hover.current) {
              hover.current = null;
              redraw();
            }
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={fit}>
          {t('mapping.placement.pick.fit')}
        </Button>
        {picked ? (
          <p className="text-sm" role="status">
            {t('mapping.placement.pick.picked', {
              x: ltr(picked.x.toFixed(3)),
              y: ltr(picked.y.toFixed(3)),
            })}{' '}
            ({t(`mapping.placement.pick.${picked.kind}`)})
          </p>
        ) : null}
      </div>
    </div>
  );
}

function focusBounds(focus: PickerFocus | null) {
  if (!focus) return null;
  const r = focus.radius;
  return { minX: focus.x - r, minY: focus.y - r, maxX: focus.x + r, maxY: focus.y + r };
}

/** A red ring on the place and an arrow from it toward the far point, clipped to the canvas. */
function drawFocus(
  context: CanvasRenderingContext2D,
  at: { x: number; y: number },
  far: { x: number; y: number },
): void {
  context.strokeStyle = '#ef4444';
  context.fillStyle = '#ef4444';
  context.lineWidth = 3;
  context.setLineDash([]);
  context.beginPath();
  context.arc(at.x, at.y, 22, 0, Math.PI * 2);
  context.stroke();
  const dx = far.x - at.x;
  const dy = far.y - at.y;
  const length = Math.hypot(dx, dy);
  if (length < 30) return;
  const ux = dx / length;
  const uy = dy / length;
  const reach = Math.min(length, 140);
  const start = { x: at.x + ux * 26, y: at.y + uy * 26 };
  const tip = { x: at.x + ux * reach, y: at.y + uy * reach };
  context.beginPath();
  context.moveTo(start.x, start.y);
  context.lineTo(tip.x, tip.y);
  context.stroke();
  context.beginPath();
  context.moveTo(tip.x, tip.y);
  context.lineTo(tip.x - ux * 12 - uy * 7, tip.y - uy * 12 + ux * 7);
  context.lineTo(tip.x - ux * 12 + uy * 7, tip.y - uy * 12 - ux * 7);
  context.closePath();
  context.fill();
}
