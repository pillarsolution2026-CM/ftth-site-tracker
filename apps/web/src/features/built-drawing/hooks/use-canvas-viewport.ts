'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  boundsOf,
  fitBounds,
  pan,
  pickAt,
  zoomAt,
  type Bounds,
  type MapFeature,
  type Viewport,
} from '@/features/recording/model/map-model';

const DEFAULT_SIZE = { width: 640, height: 480 };
/** Pixels the pointer may move and still count as a click (a drag is not a pick). */
const CLICK_SLOP_PX = 6;
const KEY_PAN_PX = 60;
const ZOOM_STEP = 1.5;
/** An element picked from a list is shown with about this much of its surroundings. */
const FOCUS_SPAN_M = 60;

/**
 * Pan, zoom and pick over the As-Built canvas. The latest view lives in a ref and reaches the
 * screen at most once per animation frame, so a drag or a wheel burst never redraws more often.
 */
export function useCanvasViewport(
  features: readonly MapFeature[],
  fitTo: Bounds | null,
  onPick: (id: string | null) => void,
) {
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(DEFAULT_SIZE);
  const [view, setView] = useState<Viewport | null>(null);
  const latest = useRef<Viewport | null>(null);
  const frame = useRef<number | null>(null);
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

  const fitted = useMemo<Viewport>(
    () =>
      fitTo
        ? fitBounds(fitTo, size.width, size.height)
        : { centerX: 0, centerY: 0, metresPerPixel: 1, widthPx: size.width, heightPx: size.height },
    [fitTo, size],
  );
  const fittedRef = useRef(fitted);
  fittedRef.current = fitted;

  // At most one state change per animation frame.
  const commit = useCallback(() => {
    if (frame.current !== null) return;
    if (typeof requestAnimationFrame === 'undefined') {
      setView(latest.current);
      return;
    }
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      setView(latest.current);
    });
  }, []);
  useEffect(
    () => () => {
      if (frame.current !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(frame.current);
      }
    },
    [],
  );

  const update = useCallback(
    (next: (current: Viewport) => Viewport | null) => {
      latest.current = next(latest.current ?? fittedRef.current);
      commit();
    },
    [commit],
  );

  // Another drawing starts fitted.
  useEffect(() => {
    latest.current = null;
    setView(null);
  }, [fitTo]);

  const viewport: Viewport = view
    ? { ...view, widthPx: size.width, heightPx: size.height }
    : fitted;

  const zoomBy = useCallback(
    (factor: number, fx = size.width / 2, fy = size.height / 2) =>
      update((current) =>
        zoomAt({ ...current, widthPx: size.width, heightPx: size.height }, factor, fx, fy),
      ),
    [update, size],
  );

  // The wheel zooms the drawing, not the page: a listener that may cancel the scroll.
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

  /** A pick from a list: the drawing zooms to the element, in its middle. */
  const zoomTo = useCallback(
    (id: string) => {
      const feature = features.find((candidate) => candidate.id === id);
      const bounds = feature ? boundsOf([feature]) : null;
      if (!bounds) return;
      latest.current = fitBounds(bounds, size.width, size.height, 24, FOCUS_SPAN_M);
      commit();
    },
    [features, size, commit],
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
      if (moved.current > CLICK_SLOP_PX) update((current) => pan(current, dx, dy));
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
      onPick(pickAt(features, viewport, at.x, at.y)?.id ?? null);
    },
    onKeyDown: (event: React.KeyboardEvent) => {
      const step: Record<string, [number, number]> = {
        ArrowLeft: [KEY_PAN_PX, 0],
        ArrowRight: [-KEY_PAN_PX, 0],
        ArrowUp: [0, KEY_PAN_PX],
        ArrowDown: [0, -KEY_PAN_PX],
      };
      const move = step[event.key];
      if (move) update((current) => pan(current, move[0], move[1]));
      else if (event.key === '+' || event.key === '=') zoomBy(ZOOM_STEP);
      else if (event.key === '-') zoomBy(1 / ZOOM_STEP);
      else if (event.key === '0') {
        latest.current = null;
        commit();
      } else return;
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
    fit: () => {
      latest.current = null;
      commit();
    },
    zoomTo,
  };
}
