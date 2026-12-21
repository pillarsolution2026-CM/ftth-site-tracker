import { useEffect, useMemo, useRef } from 'react';
import { PanResponder, type GestureResponderEvent, type PanResponderInstance } from 'react-native';
import { isTap, pan, zoomAt, type Viewport } from '../model/viewport';

interface Touch {
  pageX: number;
  pageY: number;
}

interface GestureState {
  last: Touch | null;
  pinch: number | null;
  /** Where the finger went down, in the drawing's own pixels; null once it became a drag. */
  tapAt: { x: number; y: number; pageX: number; pageY: number } | null;
}

const spread = (a: Touch, b: Touch) => Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);

const idle = (): GestureState => ({ last: null, pinch: null, tapAt: null });

const nextFrame: (cb: () => void) => unknown =
  typeof requestAnimationFrame === 'function'
    ? (cb) => requestAnimationFrame(cb)
    : (cb) => setTimeout(cb, 16);
const cancelFrame = (handle: unknown) => {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle as number);
  else clearTimeout(handle as ReturnType<typeof setTimeout>);
};

export interface ViewportGestureOptions {
  /** A touch that lifted without moving past the slop, at its point in the drawing's pixels. */
  onTap?: (x: number, y: number) => void;
  /**
   * Called on every move with the viewport under the finger. When given, the drawing is not
   * re-rendered while the finger moves: the screen shows the drawn picture moved by a cheap
   * transform, and `onChange` runs once when the finger lifts.
   */
  onLive?: (next: Viewport) => void;
}

/**
 * One finger pans, two fingers pinch-zoom around their midpoint; no rotation (plan). A touch
 * that lifts without moving past the slop is a tap (selection by tapping; no crosshair). Nothing
 * heavy runs per move: without `onLive`, moves are coalesced to one viewport update per frame;
 * with it, the drawing is redrawn once at the end. Built on React Native's PanResponder.
 */
export function useViewportGestures(
  viewport: Viewport | null,
  onChange: (next: Viewport) => void,
  /** Where the drawing area sits in the window (`measureInWindow`), so page touches map to it. */
  origin: { x: number; y: number },
  { onTap, onLive }: ViewportGestureOptions = {},
): PanResponderInstance {
  const state = useRef<GestureState>(idle());
  const latest = useRef({ viewport, onChange, origin, onTap, onLive });
  /** A viewport emitted by a move but not yet handed to React (waiting for the next frame). */
  const pending = useRef<{ viewport: Viewport; frame: unknown } | null>(null);
  // A render between a move and its frame (a sync badge, say) must not rewind the drag.
  latest.current = {
    viewport: pending.current?.viewport ?? viewport,
    onChange,
    origin,
    onTap,
    onLive,
  };

  useEffect(
    () => () => {
      if (pending.current?.frame) cancelFrame(pending.current.frame);
      pending.current = null;
    },
    [],
  );

  return useMemo(() => {
    const flush = () => {
      const queued = pending.current;
      if (!queued) return;
      if (queued.frame !== null) cancelFrame(queued.frame);
      pending.current = null;
      latest.current.onChange(queued.viewport);
    };
    // Moves can arrive faster than renders (a slow phone, a browser): build each step on the
    // last one emitted, not on the last one drawn, so no distance is lost.
    const emit = (next: Viewport) => {
      latest.current.viewport = next;
      const live = latest.current.onLive;
      if (pending.current) {
        pending.current.viewport = next;
        live?.(next);
        return;
      }
      if (live) {
        // Held until the finger lifts; the frame is never scheduled.
        pending.current = { viewport: next, frame: null };
        live(next);
        return;
      }
      const queued: { viewport: Viewport; frame: unknown } = { viewport: next, frame: null };
      pending.current = queued;
      queued.frame = nextFrame(() => {
        if (pending.current === queued) {
          pending.current = null;
          latest.current.onChange(queued.viewport);
        }
      });
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event: GestureResponderEvent) => {
        const [touch] = event.nativeEvent.touches;
        const o = latest.current.origin;
        state.current = {
          last: touch ?? null,
          pinch: null,
          // Page position minus where the drawing sits in the window (measured by the screen):
          // `locationX` is relative to whatever was touched (a path, the picture inside the
          // moving view), so it is not used.
          tapAt: touch
            ? {
                x: touch.pageX - o.x,
                y: touch.pageY - o.y,
                pageX: touch.pageX,
                pageY: touch.pageY,
              }
            : null,
        };
      },
      onPanResponderMove: (event: GestureResponderEvent) => {
        const { viewport: vp, origin: o } = latest.current;
        if (!vp) return;
        const [a, b] = event.nativeEvent.touches;
        const tapAt = state.current.tapAt;
        if (a && b) {
          const distanceNow = spread(a, b);
          if (state.current.pinch) {
            const midX = (a.pageX + b.pageX) / 2 - o.x;
            const midY = (a.pageY + b.pageY) / 2 - o.y;
            emit(zoomAt(vp, distanceNow / state.current.pinch, midX, midY));
          }
          state.current = { last: null, pinch: distanceNow, tapAt: null };
          return;
        }
        if (a) {
          const last = state.current.last;
          if (last) emit(pan(vp, a.pageX - last.pageX, a.pageY - last.pageY));
          const stillTap =
            tapAt && isTap({ x: tapAt.pageX, y: tapAt.pageY }, { x: a.pageX, y: a.pageY })
              ? tapAt
              : null;
          state.current = { last: a, pinch: null, tapAt: stillTap };
        }
      },
      onPanResponderRelease: () => {
        const tapAt = state.current.tapAt;
        state.current = idle();
        flush();
        if (tapAt) latest.current.onTap?.(tapAt.x, tapAt.y);
      },
      onPanResponderTerminate: () => {
        state.current = idle();
        flush();
      },
    });
  }, []);
}
