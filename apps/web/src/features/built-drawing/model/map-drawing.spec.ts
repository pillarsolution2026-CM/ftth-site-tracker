import { describe, expect, it } from 'vitest';
import type { SyncOp, UnsentCatalog } from '@ftth/shared';
import { id, secondary } from '../testing/drawing-fixtures';
import { buildMapDrawing } from './map-drawing';

const catalog: UnsentCatalog = {
  items: [
    {
      id: id('item-seven'),
      description: 'باندل 7',
      unit: 'م.ط',
      group: { main: 'بنادل', sub: '7 انبوبة' },
      contractors: [],
    },
  ],
  materials: [],
};

const unsent = (): SyncOp => ({
  kind: 'execution_update.record',
  clientOpId: id('op-A'),
  capturedAt: '2026-12-26T11:00:00.000Z',
  payload: {
    featureId: id('A'),
    drawingId: null,
    designRevisionId: id('revision'),
    workType: 'civil',
    lines: [
      {
        workOrderItemId: id('item-seven'),
        quantity: '40',
        role: 'work',
        performer: { kind: 'self' },
        dimensions: null,
        part: { kind: 'between', from: [0, 0], to: [40, 0] },
      },
    ],
    label: null,
    note: null,
    gps: null,
    photos: [],
    acknowledgedWarnings: [],
    workDate: null,
  },
});

describe('the drawing as it stands for the recording map', () => {
  it('shows nothing executed before anything is recorded', () => {
    const drawing = buildMapDrawing(secondary(), null, { metre: 'm' });
    expect(drawing.scene.lines.filter((line) => line.role === 'strong')).toEqual([]);
    expect(drawing.layers.hasBackground).toBe(false);
    // Without the original drawing the scene draws the design itself, faint.
    const routes = secondary().elements.filter((element) => element.type === 'route');
    expect(drawing.scene.lines.map((line) => line.role)).toEqual(routes.map(() => 'design'));
  });

  it('shows the device’s own unsent recording at once, waiting for review', () => {
    const drawing = buildMapDrawing(secondary(), null, {
      metre: 'm',
      unsent: [unsent()],
      catalog,
    });
    const strong = drawing.scene.lines.filter(
      (line) => line.elementId === id('A') && line.role === 'strong',
    );
    expect(strong).toHaveLength(1);
    expect(strong[0]?.waiting).toBe(true);
    expect(drawing.layers.lines.some((chunk) => chunk.role === 'strong' && chunk.waiting)).toBe(
      true,
    );
  });

  it('reuses the state already built when nothing is unsent', () => {
    const first = buildMapDrawing(secondary(), null, { metre: 'm' });
    const second = buildMapDrawing(secondary(), null, { metre: 'm', state: first.state });
    expect(second.state).toBe(first.state);
  });
});
