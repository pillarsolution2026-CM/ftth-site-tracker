import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { DrawingView } from '@ftth/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/test-utils/render';
import { mappingView } from '../model/mapping-fixtures';
import { fitTransform, toScreen } from '@/features/design-revisions/model/view-transform';
import { drawingGeometry } from '../model/drawing-geometry';
import { initialPlacementState, solveState } from '../model/placement-form';
import { PlacementPanel, type PlacementPanelProps } from './placement-panel';

vi.mock('../model/kml', () => ({
  readKmlBytes: () => ({
    ok: true,
    placemarks: [
      { id: 'p0', name: 'CAB 1-7', lat: 30.1, lon: 31.2 },
      { id: 'p1', name: 'Pole 9', lat: 30.2, lon: 31.3 },
    ],
  }),
}));

const WIDTH = 600;
const HEIGHT = 448;

const view: DrawingView = {
  version: 1,
  cadFileId: '2f8fad5b-d9cb-469f-a165-70867728950e',
  extents: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
  layers: [{ name: 'ROUTE', color: '#ffffff', visible: true }],
  entities: [
    { handle: 'L1', layer: 0, color: null, kind: 'LINE', paths: [[0, 0, 60, 40]], texts: [] },
    {
      handle: 'B1',
      layer: 0,
      color: null,
      kind: 'INSERT',
      paths: [],
      texts: [{ x: 10, y: 12, height: 1, rotation: 0, text: '1-7' }],
      insert: { x: 10, y: 10, rotation: 0, scaleX: 1, scaleY: 1, name: 'CAB-22U' },
    },
  ],
  truncated: false,
};
const geometry = drawingGeometry(view);

function props(overrides: Partial<PlacementPanelProps> = {}): PlacementPanelProps {
  const state = initialPlacementState(mappingView());
  return {
    // No mapping saved yet: no items, the rules are not needed for these two ways.
    drawing: { mappingVersion: null, items: [], lines: [], truncated: false },
    state,
    solved: solveState(state, 32636, 1),
    suggestedRedBelt: false,
    disabled: false,
    onSourceCrsChange: vi.fn(),
    onAddPoints: vi.fn(),
    onUpdatePoint: vi.fn(),
    onRemovePoint: vi.fn(),
    onFitScaleChange: vi.fn(),
    geometry: { status: 'ready', geometry, view },
    ...overrides,
  };
}

const choose = (label: string) =>
  fireEvent.change(screen.getByLabelText('Drawing item'), {
    target: {
      value: Array.from(screen.getByLabelText<HTMLSelectElement>('Drawing item').options).find(
        (option) => option.text === label,
      )?.value,
    },
  });

describe('PlacementPanel «اختار من الرسمة»', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('opens the drawing and fills X / Y from the snapped point, then adds it', async () => {
    const onAddPoints = vi.fn();
    renderScreen(<PlacementPanel {...props({ onAddPoints })} />);
    choose('Pick on the drawing (click the point)');
    const canvas = await screen.findByRole('img', { name: 'Drawing' });
    // Click 5 px away from the block's insertion point: it snaps onto it.
    const size = { width: WIDTH, height: HEIGHT };
    const { x: sx, y: sy } = toScreen(fitTransform(view.extents, size), size, 10, 10);
    fireEvent.pointerDown(canvas, { clientX: sx + 3, clientY: sy + 4, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: sx + 3, clientY: sy + 4, pointerId: 1 });
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>('Drawing X').value).toBe('10.000'),
    );
    expect(screen.getByLabelText<HTMLInputElement>('Drawing Y').value).toBe('10.000');
    expect(screen.getByRole('status')).toHaveTextContent('Insertion point');
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '30.1' } });
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '31.2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add point' }));
    expect(onAddPoints).toHaveBeenCalledWith([
      expect.objectContaining({ drawing: { x: 10, y: 10 }, lat: 30.1, lon: 31.2, source: 'typed' }),
    ]);
  });

  it('says the drawing is being prepared until it is ready', () => {
    renderScreen(
      <PlacementPanel {...props({ geometry: { status: 'preparing', geometry: null } })} />,
    );
    choose('Pick on the drawing (click the point)');
    expect(screen.getByRole('status')).toHaveTextContent('Preparing the drawing');
  });
});

describe('PlacementPanel «ربط من ملف KMZ»', () => {
  it('pairs a file point with a drawing block by name, several times', async () => {
    const onAddPoints = vi.fn();
    renderScreen(<PlacementPanel {...props({ onAddPoints })} />);
    choose('Pair from a KMZ file');
    expect(screen.queryByRole('img', { name: 'Drawing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add point' })).toBeNull();
    const file = new File(['<kml/>'], 'site.kmz');
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(1) });
    fireEvent.change(screen.getAllByLabelText('KML or KMZ file')[0] as HTMLElement, {
      target: { files: [file] },
    });
    const placemarks = await screen.findByRole('listbox', { name: 'File points' });
    fireEvent.change(placemarks, { target: { value: 'p0' } });
    fireEvent.change(screen.getByRole('listbox', { name: 'Drawing items (by name)' }), {
      target: { value: 'B1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pair the points' }));
    expect(onAddPoints).toHaveBeenCalledWith([
      {
        drawing: { x: 10, y: 10 },
        handle: 'B1',
        label: '1-7 ↔ CAB 1-7',
        lat: 30.1,
        lon: 31.2,
        source: 'kml',
        excluded: false,
      },
    ]);
    // The paired file point leaves the list; the other one can be paired next.
    expect(screen.queryByRole('option', { name: 'CAB 1-7' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Pole 9' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/1.? points paired/);
  });
});
