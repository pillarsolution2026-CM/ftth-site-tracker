import { memo, useEffect, useRef } from 'react';
import { CANVAS_BG, markerStyle, type DrawingCanvasProps } from './drawing-canvas-types';

/**
 * «عارض الرسومات» on the iPhone web app (ADR-072, ADR-077): the same frame drawn on the
 * browser's own canvas, as the web viewer does, which stays fast on large drawings.
 */
export const DrawingCanvas = memo(function DrawingCanvas({
  frame,
  size,
  focused,
}: DrawingCanvasProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(size.width * dpr));
    const height = Math.max(1, Math.round(size.height * dpr));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = CANVAS_BG;
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.lineWidth = 1;
    ctx.lineJoin = 'round';
    for (const stroke of frame.strokes) {
      ctx.strokeStyle = stroke.color;
      ctx.stroke(new Path2D(stroke.d));
    }
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    for (const text of frame.texts) {
      ctx.save();
      ctx.translate(text.x, text.y);
      if (text.rotation !== 0) ctx.rotate((-text.rotation * Math.PI) / 180);
      ctx.font = `${text.size}px sans-serif`;
      ctx.fillStyle = text.color;
      ctx.fillText(text.text, 0, 0);
      ctx.restore();
    }
    for (const marker of frame.markers) {
      const style = markerStyle(marker.blocking, marker.index === focused);
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, style.radius, 0, Math.PI * 2);
      ctx.strokeStyle = style.color;
      ctx.lineWidth = style.width;
      ctx.stroke();
    }
  }, [frame, size, focused]);

  return (
    <canvas
      ref={ref}
      data-testid="drawing-viewer-canvas"
      style={{ width: size.width, height: size.height, display: 'block', touchAction: 'none' }}
    />
  );
});
