import { renderHook } from '@testing-library/react-native';
import * as shared from '@ftth/shared';
import type { BuiltState } from '../../sync/hooks/useBuiltState';
import { builtDrawing } from '../model/built-fixtures';
import { useBuiltScene } from './useBuiltScene';

jest.mock('@ftth/shared', () => {
  const actual = jest.requireActual('@ftth/shared');
  return { ...actual, buildDrawingScene: jest.fn(actual.buildDrawingScene) };
});

describe('the scene is built once per state, never on a pan (ADR-097)', () => {
  const made = builtDrawing();
  const built: BuiltState = { source: made.source, own: made.source, state: made.state };
  const spy = shared.buildDrawingScene as jest.Mock;

  beforeEach(() => spy.mockClear());

  it('does not rebuild when the camera moves: every pan frame is another viewport, same state', async () => {
    const { result, rerender } = await renderHook(
      ({ viewport }: { viewport: { centerX: number } }) => {
        void viewport;
        return useBuiltScene(built, true);
      },
      { initialProps: { viewport: { centerX: 0 } } },
    );
    const first = result.current;
    expect(first).not.toBeNull();
    for (let frame = 1; frame <= 60; frame += 1) {
      await rerender({ viewport: { centerX: frame * 3 } });
    }
    expect(result.current).toBe(first);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('rebuilds when the state changes, and is null while the phone has no state', async () => {
    const { result, rerender } = await renderHook(
      ({ value }: { value: BuiltState | null }) => useBuiltScene(value, true),
      { initialProps: { value: null as BuiltState | null } },
    );
    expect(result.current).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    await rerender({ value: built });
    expect(spy).toHaveBeenCalledTimes(1);
    await rerender({ value: { ...built } });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('draws every element itself when the drawing is not shown underneath', async () => {
    const { result } = await renderHook(() => useBuiltScene(built, false));
    const drawn = new Set(
      [...(result.current?.lines ?? []), ...(result.current?.symbols ?? [])].map(
        (shape) => shape.elementId,
      ),
    );
    expect(made.source.elements.filter((element) => !drawn.has(element.id))).toEqual([]);
  });
});
