'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { ltr } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { useI18n } from '@/shared/i18n/locale-provider';
import {
  fitView,
  nearestSnap,
  toDrawing,
  toScreen,
  zoomAt,
  type DrawingGeometry,
  type PickerView,
  type SnapPoint,
} from '../model/drawing-geometry';

const HEIGHT = 448;
/** OSNAP aperture in screen pixels. */
const APERTURE = 14;
/** A press that moves less than this is a click, more is a pan. */
const CLICK_SLOP = 4;

export interface PickedPoint {
  x: number;
  y: number;
  kind: SnapPoint['kind'] | 'free';
}

/**
 * «اختار من الرسمة»: the CAD drawing itself in drawing units. A click snaps to the nearest line end
 * or block insertion point (AutoCAD OSNAP endpoint / insert); drag pans, the wheel zooms.
 */
export function DrawingPicker({
  geometry,
  picked,
  onPick,
}: {
  geometry: DrawingGeometry;
  picked: PickedPoint | null;
  onPick: (point: PickedPoint) => void;
}) {
  const { t } = useI18n();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [width, setWidth] = useState(0);
  const view = useRef<PickerView | null>(null);
  const hover = useRef<SnapPoint | null>(null);
  const press = useRef<{ sx: number; sy: number; view: PickerView; moved: boolean } | null>(null);
  const frame = useRef<number | null>(null);
  const live = useRef({ geometry, picked });
  live.current = { geometry, picked };

  const draw = useCallback(() => {
    frame.current = null;
    const element = canvas.current;
    const current = view.current;
    const context = element?.getContext('2d');
    if (!element || !current || !context) return;
    const ratio = window.devicePixelRatio || 1;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = '#1f2329';
    context.fillRect(0, 0, element.width, element.height);
    context.strokeStyle = '#c9d1d9';
    context.lineWidth = 1;
    context.beginPath();
    for (const line of live.current.geometry.lines) {
      line.forEach(([x, y], index) => {
        const { sx, sy } = toScreen(current, x, y);
        if (index === 0) context.moveTo(sx, sy);
        else context.lineTo(sx, sy);
      });
    }
    context.stroke();
    const snap = hover.current;
    if (snap) {
      const { sx, sy } = toScreen(current, snap.x, snap.y);
      context.strokeStyle = '#22c55e';
      context.lineWidth = 2;
      context.strokeRect(sx - 6, sy - 6, 12, 12);
      if (snap.kind === 'insert') {
        context.beginPath();
        context.moveTo(sx - 6, sy);
        context.lineTo(sx + 6, sy);
        context.moveTo(sx, sy - 6);
        context.lineTo(sx, sy + 6);
        context.stroke();
      }
    }
    const chosen = live.current.picked;
    if (chosen) {
      const { sx, sy } = toScreen(current, chosen.x, chosen.y);
      context.strokeStyle = '#ef4444';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(sx - 9, sy - 9);
      context.lineTo(sx + 9, sy + 9);
      context.moveTo(sx + 9, sy - 9);
      context.lineTo(sx - 9, sy + 9);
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
    view.current = fitView(live.current.geometry.extents, width, HEIGHT);
    redraw();
  }, [width, redraw]);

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
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.round(width * ratio);
    element.height = Math.round(HEIGHT * ratio);
    if (!view.current) view.current = fitView(geometry.extents, width, HEIGHT);
    redraw();
  }, [width, geometry, redraw]);

  useEffect(redraw, [picked, redraw]);

  // The wheel needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!view.current) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.25 : 1 / 1.25;
      view.current = zoomAt(
        view.current,
        event.clientX - box.left,
        event.clientY - box.top,
        factor,
      );
      redraw();
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [redraw]);

  const local = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { sx: event.clientX - box.left, sy: event.clientY - box.top };
  };
  const snapAt = (sx: number, sy: number) => {
    const current = view.current;
    if (!current) return null;
    return nearestSnap(geometry.snaps, toDrawing(current, sx, sy), APERTURE / current.scale);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">{t('mapping.placement.pick.hint')}</p>
      <div className="w-full overflow-hidden rounded-md border border-(--color-border)" dir="ltr">
        <canvas
          ref={canvas}
          role="img"
          aria-label={t('mapping.placement.pick.title')}
          className="block cursor-crosshair touch-none"
          style={{ width: width > 0 ? `${width}px` : '100%', height: `${HEIGHT}px` }}
          onPointerDown={(event) => {
            if (!view.current) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            const { sx, sy } = local(event);
            press.current = { sx, sy, view: view.current, moved: false };
          }}
          onPointerMove={(event) => {
            const { sx, sy } = local(event);
            const down = press.current;
            if (down) {
              const dx = sx - down.sx;
              const dy = sy - down.sy;
              if (down.moved || Math.hypot(dx, dy) > CLICK_SLOP) {
                down.moved = true;
                view.current = {
                  ...down.view,
                  left: down.view.left - dx / down.view.scale,
                  top: down.view.top + dy / down.view.scale,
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
            if (!down || down.moved || !view.current) return;
            const { sx, sy } = local(event);
            const snap = snapAt(sx, sy);
            const at = snap ?? toDrawing(view.current, sx, sy);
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
