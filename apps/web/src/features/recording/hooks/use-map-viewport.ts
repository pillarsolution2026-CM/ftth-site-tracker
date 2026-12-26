'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Point } from '@ftth/geo';
import {
  boundsOf,
  centerOn,
  fitBounds,
  pan,
  pickAt,
  toScreen,
  toWorld,
  zoomAt,
  type MapFeature,
  type Viewport,
} from '../model/map-model';

const DEFAULT_SIZE = { width: 640, height: 420 };
/** Pixels the pointer may move and still count as a click (a drag is not a pick). */
const CLICK_SLOP_PX = 6;
const KEY_PAN_PX = 60;
const ZOOM_STEP = 1.5;
/** An element picked from the list is shown with about this much of its surroundings. */
const FOCUS_SPAN_M = 60;

/**
 * Pan, zoom and pick over the SVG map; sizes itself from its container. With `onTap` a click
 * gives the world point under it (and the metres one pixel stands for) instead of picking an
 * element: the picker of the executed part (ADR-097) uses it.
 */
export function useMapViewport(
  features: readonly MapFeature[],
  onPick: (feature: MapFeature | null) => void,
  onTap?: (at: Point, metresPerPixel: number) => void,
) {
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(DEFAULT_SIZE);
  const [view, setView] = useState<Viewport | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const pinch = useRef<number | null>(null);

  useEffect(() => {
    const node = container.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box && box.width > 0 && box.height > 0) {
        setSize({ width: Math.round(box.width), height: Math.round(box.height) });
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // A new drawing (other features) starts fitted.
  useEffect(() => setView(null), [features]);

  const fitted = useMemo(() => {
    const bounds = boundsOf(features);
    return bounds
      ? fitBounds(bounds, size.width, size.height)
      : ({
          centerX: 0,
          centerY: 0,
          metresPerPixel: 1,
          widthPx: size.width,
          heightPx: size.height,
        } satisfies Viewport);
  }, [features, size]);
  const viewport: Viewport = view
    ? { ...view, widthPx: size.width, heightPx: size.height }
    : fitted;

  const zoomBy = useCallback(
    (factor: number, fx = size.width / 2, fy = size.height / 2) =>
      setView((current) => zoomAt(current ?? fitted, factor, fx, fy)),
    [fitted, size],
  );

  // The wheel zooms the map, not the page: a listener that may cancel the scroll.
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      zoomBy(
        event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP,
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  /** Brings a picked element into view when the list picked it. */
  const reveal = useCallback(
    (feature: MapFeature) =>
      setView((current) => {
        const vp = current ?? fitted;
        const bounds = boundsOf([feature]);
        if (!bounds) return current;
        const { sx, sy } = toScreen(
          vp,
          (bounds.minX + bounds.maxX) / 2,
          (bounds.minY + bounds.maxY) / 2,
        );
        const inside = sx >= 0 && sx <= vp.widthPx && sy >= 0 && sy <= vp.heightPx;
        return inside ? current : centerOn(vp, feature);
      }),
    [fitted],
  );

  /** User test item 37: a pick from the list zooms the map to the element, in its middle. */
  const zoomTo = useCallback(
    (feature: MapFeature) => {
      const bounds = boundsOf([feature]);
      if (bounds) setView(fitBounds(bounds, size.width, size.height, 24, FOCUS_SPAN_M));
    },
    [size.width, size.height],
  );

  const local = (event: { clientX: number; clientY: number }) => {
    const rect = container.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };

  const handlers = {
    onPointerDown: (event: React.PointerEvent) => {
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.current.size === 1) moved.current = 0;
      pinch.current = null;
    },
    onPointerMove: (event: React.PointerEvent) => {
      const before = pointers.current.get(event.pointerId);
      if (!before) return;
      const now = { x: event.clientX, y: event.clientY };
      pointers.current.set(event.pointerId, now);
      if (pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()];
        if (!a || !b) return;
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
        if (pinch.current !== null && pinch.current > 0) zoomBy(gap / pinch.current, mid.x, mid.y);
        pinch.current = gap;
        moved.current = Infinity;
        return;
      }
      const dx = now.x - before.x;
      const dy = now.y - before.y;
      moved.current += Math.abs(dx) + Math.abs(dy);
      if (moved.current > CLICK_SLOP_PX) setView((current) => pan(current ?? fitted, dx, dy));
    },
    onPointerUp: (event: React.PointerEvent) => {
      pointers.current.delete(event.pointerId);
      pinch.current = null;
    },
    onPointerCancel: (event: React.PointerEvent) => {
      pointers.current.delete(event.pointerId);
      pinch.current = null;
    },
    onClick: (event: React.MouseEvent) => {
      if (moved.current > CLICK_SLOP_PX) return;
      const at = local(event);
      if (onTap) onTap(toWorld(viewport, at.x, at.y), viewport.metresPerPixel);
      else onPick(pickAt(features, viewport, at.x, at.y));
    },
    onKeyDown: (event: React.KeyboardEvent) => {
      const step: Record<string, [number, number]> = {
        ArrowLeft: [KEY_PAN_PX, 0],
        ArrowRight: [-KEY_PAN_PX, 0],
        ArrowUp: [0, KEY_PAN_PX],
        ArrowDown: [0, -KEY_PAN_PX],
      };
      const move = step[event.key];
      if (move) setView((current) => pan(current ?? fitted, move[0], move[1]));
      else if (event.key === '+' || event.key === '=') zoomBy(ZOOM_STEP);
      else if (event.key === '-') zoomBy(1 / ZOOM_STEP);
      else if (event.key === '0') setView(null);
      else return;
      event.preventDefault();
    },
  };

  return {
    container: container as RefObject<HTMLDivElement | null>,
    viewport,
    size,
    handlers,
    zoomIn: () => zoomBy(ZOOM_STEP),
    zoomOut: () => zoomBy(1 / ZOOM_STEP),
    fit: () => setView(null),
    reveal,
    zoomTo,
  };
}
