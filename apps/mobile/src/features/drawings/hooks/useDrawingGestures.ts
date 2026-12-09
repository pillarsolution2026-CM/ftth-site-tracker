import { useMemo, useRef } from 'react';
import { PanResponder, type GestureResponderEvent, type PanResponderInstance } from 'react-native';
import {
  panBy,
  zoomAt,
  type ScaleLimits,
  type Size,
  type ViewTransform,
} from '../model/drawing-viewer';

interface Touch {
  pageX: number;
  pageY: number;
}

const spread = (a: Touch, b: Touch) => Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);

/**
 * «عارض الرسومات» (ADR-077): one finger moves the drawing, two fingers pinch-zoom around their
 * midpoint, as the CAD screen. React Native's PanResponder only, so no new native module.
 */
export function useDrawingGestures(input: {
  tf: ViewTransform | null;
  size: Size | null;
  /** Where the canvas starts on the page (pinch midpoints are page points). */
  origin: { x: number; y: number };
  limits: ScaleLimits | null;
  onChange: (next: ViewTransform) => void;
}): PanResponderInstance {
  const state = useRef<{ last: Touch | null; pinch: number | null }>({ last: null, pinch: null });
  const latest = useRef(input);
  latest.current = input;

  return useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event: GestureResponderEvent) => {
          const [touch] = event.nativeEvent.touches;
          state.current = { last: touch ?? null, pinch: null };
        },
        onPanResponderMove: (event: GestureResponderEvent) => {
          const { tf, size, origin, limits, onChange } = latest.current;
          if (!tf || !size || !limits) return;
          // Moves can come faster than renders: build each step on the last one sent.
          const emit = (next: ViewTransform) => {
            latest.current = { ...latest.current, tf: next };
            onChange(next);
          };
          const [a, b] = event.nativeEvent.touches;
          if (a && b) {
            const distanceNow = spread(a, b);
            if (state.current.pinch) {
              const midX = (a.pageX + b.pageX) / 2 - origin.x;
              const midY = (a.pageY + b.pageY) / 2 - origin.y;
              emit(zoomAt(tf, size, midX, midY, distanceNow / state.current.pinch, limits));
            }
            state.current = { last: null, pinch: distanceNow };
            return;
          }
          if (a) {
            const last = state.current.last;
            if (last) emit(panBy(tf, a.pageX - last.pageX, a.pageY - last.pageY));
            state.current = { last: a, pinch: null };
          }
        },
        onPanResponderRelease: () => {
          state.current = { last: null, pinch: null };
        },
        onPanResponderTerminate: () => {
          state.current = { last: null, pinch: null };
        },
      }),
    [],
  );
}
