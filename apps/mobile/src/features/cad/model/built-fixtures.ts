import {
  buildDrawingScene,
  buildDrawingState,
  type AsBuiltFeatureState,
  type DrawingElement,
  type DrawingStateSource,
  type RecordedWork,
} from '@ftth/shared';

/** A small As-Built drawing for the site map's tests: executed, waiting, moved and cancelled. */
export const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ROUTE = uid(1);
export const BOX = uid(2);
export const CANCELLED = uid(3);
export const MOVED = uid(4);
export const REVISION = uid(9);

export const element = (more: Partial<DrawingElement>): DrawingElement => ({
  id: ROUTE,
  type: 'route',
  origin: 'design',
  pendingAdd: false,
  removed: false,
  code: null,
  layer: 'NET',
  geometry: {
    type: 'LineString',
    coordinates: [
      [0, 0],
      [400, 0],
    ],
  },
  area: null,
  lengthM: '400',
  status: 'new',
  kind: null,
  cabinet: null,
  ways: 7,
  ductSize: null,
  writtenLengthM: null,
  spares: null,
  cableCores: null,
  cableLengthM: null,
  handles: [],
  textHandles: [],
  ...more,
});

export const work = (
  featureId: string,
  main: string,
  sub: string | null,
  quantity: string,
  more: Partial<RecordedWork> = {},
): RecordedWork => ({
  key: `${featureId}-${main}:1`,
  featureId,
  workOrderItemId: uid(50),
  status: 'approved',
  unsent: false,
  workType: 'civil',
  group: { main, sub },
  description: main,
  unit: 'م.ط',
  quantity,
  dimensions: null,
  part: { kind: 'whole' },
  scope: null,
  materials: [],
  ...more,
});

const approved = (
  featureId: string,
  featureType: AsBuiltFeatureState['featureType'],
  more: Partial<AsBuiltFeatureState>,
): AsBuiltFeatureState => ({
  featureId,
  featureType,
  added: false,
  geometry: { type: 'Point', coordinates: [0, 0] },
  lengthM: null,
  label: null,
  geometryVersion: 0,
  labelVersion: 0,
  dataVersion: 1,
  cancelled: false,
  convertedTo: null,
  changes: null,
  layer: null,
  cabinet: null,
  ...more,
});

const FIRST_300: RecordedWork['part'] = { kind: 'between', from: [0, 0], to: [300, 0] };

export function drawing(): DrawingStateSource {
  return {
    serverTime: '2026-12-26T10:00:00.000Z',
    drawing: { drawingId: uid(7), siteId: null, siteName: null, kind: 'general', ordinal: 1 },
    revision: { id: REVISION, revNo: 1 },
    crsEpsg: 32636,
    elements: [
      element({ handles: ['H-ROUTE'] }),
      element({
        id: BOX,
        type: 'box',
        code: '1-4/1',
        geometry: { type: 'Point', coordinates: [100, 0] },
        handles: ['H-BOX'],
      }),
      element({
        id: CANCELLED,
        type: 'box',
        code: '1-4/2',
        geometry: { type: 'Point', coordinates: [200, 0] },
        handles: ['H-CANCELLED'],
      }),
      element({
        id: MOVED,
        type: 'hhi',
        code: 'HH1',
        geometry: { type: 'Point', coordinates: [50, 50] },
        handles: ['H-MOVED'],
      }),
    ],
    approved: [
      approved(CANCELLED, 'box', { cancelled: true }),
      approved(MOVED, 'hhi', {
        geometry: { type: 'Point', coordinates: [60, 50] },
        geometryVersion: 1,
      }),
    ],
    pending: [],
    // A route with 300 m laid and dug (accepted); the box waits for review.
    work: [
      work(ROUTE, 'بنادل', '7 انبوبة', '300', { part: FIRST_300 }),
      work(ROUTE, 'حفر', 'ثانوي ت عاديه', '1', {
        dimensions: { lengthM: '300', widthM: '0.35', depthM: '0.7' },
        unit: 'م3',
        part: FIRST_300,
      }),
      work(BOX, 'BOX', null, '1', {
        workType: 'installation',
        status: 'pending',
        unit: 'عدد',
        part: null,
      }),
    ],
    splitItems: [],
    ticks: [],
    numbers: [],
    layers: [],
  };
}

export function builtDrawing() {
  const source = drawing();
  const state = buildDrawingState(source);
  return { source, state, scene: buildDrawingScene(source, state) };
}
