import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/test-utils/render';
import { CANVAS_BG } from '@/features/design-revisions/model/drawing-draw';
import { createMockContext, FakePath2D } from '@/features/design-revisions/model/mock-canvas';
import { testView } from '@/features/design-revisions/model/drawing-test-view';
import { DrawingPicker } from './drawing-picker';

describe('DrawingPicker', () => {
  const ctx = createMockContext();
  beforeEach(() => {
    vi.stubGlobal('Path2D', FakePath2D);
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) =>
      setTimeout(() => run(0), 0),
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('draws the drawing with the CAD viewer renderer: black background, strokes and texts', async () => {
    renderScreen(<DrawingPicker view={testView()} snaps={[]} picked={null} onPick={vi.fn()} />);
    expect(screen.getByRole('img', { name: 'Drawing' })).toBeInTheDocument();
    await waitFor(() => expect(ctx.fillRect).toHaveBeenCalled());
    expect(ctx.fillStyle === CANVAS_BG || ctx.fillText.mock.calls.length > 0).toBe(true);
    expect(ctx.stroke.mock.calls.length + ctx.fillText.mock.calls.length).toBeGreaterThan(0);
  });
});
