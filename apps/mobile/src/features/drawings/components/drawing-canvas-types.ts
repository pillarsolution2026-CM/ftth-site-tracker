import type { Frame, Size } from '../model/drawing-viewer';

/** The model space background, black as AutoCAD and the web viewer (ADR-051). */
export const CANVAS_BG = '#000000';
/** Rings of the problem places: errors, warnings and the one in focus. */
export const MARKER_ERROR_COLOR = '#ff5252';
export const MARKER_WARNING_COLOR = '#ffb300';
export const MARKER_FOCUS_COLOR = '#4fc3f7';
export const MARKER_RADIUS_PX = 10;

export interface DrawingCanvasProps {
  frame: Frame;
  size: Size;
  /** Index of the problem place in focus (a bigger ring in another colour), or null. */
  focused: number | null;
}

export function markerStyle(blocking: boolean, focused: boolean) {
  return {
    color: focused ? MARKER_FOCUS_COLOR : blocking ? MARKER_ERROR_COLOR : MARKER_WARNING_COLOR,
    radius: focused ? MARKER_RADIUS_PX + 4 : MARKER_RADIUS_PX,
    width: focused ? 4 : 2.5,
  };
}
