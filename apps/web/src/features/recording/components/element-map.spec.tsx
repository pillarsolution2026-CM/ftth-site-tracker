import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DRAWING_VIEW_VERSION, type DrawingView } from '@ftth/shared';
import { renderScreen } from '@/test-utils/render';
import { CABINET, ROUTE, fakeServices, makeBundle, USER } from '../testing/fixtures';
import type { DrawingBackground } from '../model/drawing-background';
import { mapFeatures } from '../model/map-model';
import { ElementMap } from './element-map';
import { RecordingScreen } from './recording-screen';

const features = mapFeatures(makeBundle().features, []);
const background: DrawingBackground = {
  originX: 500_050,
  originY: 3_300_050,
  chunks: [
    {
      color: '#ffff00',
      paths: [new Float64Array([-50, -50, 50, -50])],
      bounds: { minX: -50, minY: -50, maxX: 50, maxY: -50 },
    },
  ],
  texts: [],
};
const drawn = (id: string) => document.querySelector(`[data-feature="${id}"]`);

describe('the element map, as the CAD screen draws it (owner 2026-12-20)', () => {
  it('lays the drawing on black and draws over it only the selection', () => {
    renderScreen(
      <ElementMap
        features={features}
        selectedId={CABINET}
        onPick={vi.fn()}
        background={background}
      />,
    );
    const map = document.querySelector('[data-element-map]') as HTMLElement;
    expect(map.dataset.drawing).toBe('true');
    expect(map.style.backgroundColor).toBe('rgb(0, 0, 0)');
    expect(screen.getByTestId('element-map-drawing')).toBeInTheDocument();
    // The route is in the drawing already; the picked cabinet gets a ring around its symbol.
    expect(drawn(ROUTE)).toBeNull();
    expect(drawn(CABINET)?.querySelector('circle')).not.toBeNull();
  });

  it('draws every element itself, on the same black, while the drawing is missing', () => {
    renderScreen(<ElementMap features={features} selectedId={null} onPick={vi.fn()} />);
    const map = document.querySelector('[data-element-map]') as HTMLElement;
    expect(map.dataset.drawing).toBeUndefined();
    expect(map.style.backgroundColor).toBe('rgb(0, 0, 0)');
    expect(screen.queryByTestId('element-map-drawing')).toBeNull();
    expect(drawn(ROUTE)).not.toBeNull();
    expect(drawn(CABINET)).not.toBeNull();
  });
});

describe('the recording screen reads the drawing of the picked revision', () => {
  const MARK = '5f8fad5b-d9cb-469f-a165-70867728950c';
  const base = makeBundle();
  const bundle = makeBundle({
    features: [
      ...base.features.map((f) => (f.id === CABINET ? { ...f, sourceHandle: 'C1' } : f)),
      {
        id: MARK,
        type: 'box',
        code: 'B-1',
        layer: 'boxes',
        geometry: { type: 'Point', coordinates: [500000, 3300000] },
        lengthM: null,
        sourceHandle: 'B1',
      },
    ],
  });
  const square = (x: number, y: number) => [x - 1, y - 1, x + 1, y - 1, x + 1, y + 1, x - 1, y - 1];
  const view = {
    version: DRAWING_VIEW_VERSION,
    cadFileId: '00000000-0000-4000-8000-000000000001',
    extents: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
    layers: [{ name: 'L', color: '#ff0000', visible: true }],
    entities: [
      { handle: 'C1', layer: 0, color: null, kind: 'INSERT', paths: [square(50, 50)], texts: [] },
      { handle: 'B1', layer: 0, color: null, kind: 'INSERT', paths: [square(0, 0)], texts: [] },
    ],
    truncated: false,
  } as DrawingView;

  it('shows it under the map once the view arrives', async () => {
    const fake = fakeServices({ bundle, view });
    renderScreen(
      <RecordingScreen
        projectId="0f8fad5b-d9cb-469f-a165-70867728950e"
        services={fake.services}
        identity={{ userId: USER, displayName: 'Supervisor one' }}
      />,
    );
    expect(await screen.findByTestId('element-map-drawing')).toBeInTheDocument();
  });

  it('keeps the map without it when the view is not rendered (404)', async () => {
    const fake = fakeServices({ bundle });
    renderScreen(
      <RecordingScreen
        projectId="0f8fad5b-d9cb-469f-a165-70867728950e"
        services={fake.services}
        identity={{ userId: USER, displayName: 'Supervisor one' }}
      />,
    );
    await screen.findByTestId('element-map-svg');
    expect(screen.queryByTestId('element-map-drawing')).toBeNull();
  });
});
