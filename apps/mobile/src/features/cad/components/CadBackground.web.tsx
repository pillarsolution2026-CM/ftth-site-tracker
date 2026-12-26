import { memo, useEffect, useMemo, useRef } from 'react';
import { FRAME_MARGIN, frameTransform } from '../model/background';
import { useBackgroundFrame } from '../hooks/useBackgroundFrame';
import type { CadBackgroundProps } from './cad-background-types';

/**
 * The drawing under the features on the iPhone web app (ADR-072): the same frame on the browser's
 * own canvas. The paths are parsed once per frame; a pan only repaints them with a new transform.
 */
export const CadBackground = memo(function CadBackground({
  scene,
  viewport,
  mode,
  looks,
}: CadBackgroundProps) {
  const placed = useBackgroundFrame(scene, viewport, mode, looks);
  const ref = useRef<HTMLCanvasElement | null>(null);
  const paths = useMemo(
    () =>
      placed && typeof Path2D !== 'undefined'
        ? placed.frame.strokes.map((stroke) => ({
            color: stroke.color,
            alpha: stroke.alpha ?? 1,
            path: new Path2D(stroke.d),
          }))
        : [],
    [placed],
  );

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !placed) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(viewport.widthPx * FRAME_MARGIN * dpr));
    const height = Math.max(1, Math.round(viewport.heightPx * FRAME_MARGIN * dpr));
    const ox = (viewport.widthPx * (FRAME_MARGIN - 1)) / 2;
    const oy = (viewport.heightPx * (FRAME_MARGIN - 1)) / 2;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const { k, tx, ty } = frameTransform(placed.at, viewport);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (tx + ox), dpr * (ty + oy));
    ctx.lineWidth = 1 / k;
    ctx.lineJoin = 'round';
    for (const { color, alpha, path } of paths) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.stroke(path);
    }
    ctx.globalAlpha = 1;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    for (const text of placed.frame.texts) {
      ctx.save();
      ctx.translate(text.x, text.y);
      if (text.rotation !== 0) ctx.rotate((-text.rotation * Math.PI) / 180);
      ctx.font = `${text.size}px sans-serif`;
      ctx.globalAlpha = text.alpha ?? 1;
      ctx.fillStyle = text.color;
      ctx.fillText(text.text, 0, 0);
      ctx.restore();
    }
  }, [paths, placed, viewport]);

  if (!placed) return null;
  return (
    <canvas
      ref={ref}
      data-testid="cad-background"
      style={{
        // Past the screen on every side, so a live pan shows drawing, not an empty edge.
        position: 'absolute',
        left: (-viewport.widthPx * (FRAME_MARGIN - 1)) / 2,
        top: (-viewport.heightPx * (FRAME_MARGIN - 1)) / 2,
        width: viewport.widthPx * FRAME_MARGIN,
        height: viewport.heightPx * FRAME_MARGIN,
        pointerEvents: 'none',
      }}
    />
  );
});
