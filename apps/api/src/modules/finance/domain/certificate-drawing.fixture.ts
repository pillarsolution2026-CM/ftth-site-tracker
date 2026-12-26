import type { DrawingElement, DrawingStateSource, RecordedWork } from '@ftth/shared';

/** Test scene: one Secondary cabinet whose network is there already, with new boxes to install. */
export const CABINET = '1-4';
const uuid = (group: string, n: number): string =>
  `00000000-0000-4000-8000-${group}${String(n).padStart(12 - group.length, '0')}`;
export const boxId = (n: number): string => uuid('b0', n);
export const singleId = (n: number): string => uuid('50', n);
export const BUNDLE_ID = uuid('d0', 1);
export const CABINET_ID = uuid('c0', 1);

function element(id: string, more: Partial<DrawingElement>): DrawingElement {
  return {
    id,
    type: 'route',
    origin: 'design',
    pendingAdd: false,
    removed: false,
    code: null,
    layer: 'L',
    geometry: { type: 'Point', coordinates: [0, 0] },
    area: null,
    lengthM: null,
    status: 'existing',
    kind: null,
    cabinet: CABINET,
    ways: null,
    ductSize: null,
    writtenLengthM: null,
    spares: null,
    cableCores: null,
    cableLengthM: null,
    handles: [],
    textHandles: [],
    ...more,
  };
}

/** Boxes 1…n along a bundle, each on its own single; the boxes are new. */
export function cabinetSource(siteId: string, boxes: number): DrawingStateSource {
  const elements = [
    element(CABINET_ID, {
      type: 'cabinet',
      code: CABINET,
      cabinet: null,
      geometry: { type: 'Point', coordinates: [-1, 0] },
    }),
    element(BUNDLE_ID, {
      ways: 7,
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [100, 0],
        ],
      },
    }),
  ];
  for (let n = 1; n <= boxes; n += 1) {
    const x = n * 2;
    elements.push(
      element(singleId(n), {
        ways: 1,
        start: 'mark',
        geometry: {
          type: 'LineString',
          coordinates: [
            [x, 0],
            [x, 20],
          ],
        },
      }),
      element(boxId(n), {
        type: 'box',
        status: 'new',
        code: `${CABINET}/${n}`,
        geometry: { type: 'Point', coordinates: [x, 21] },
      }),
    );
  }
  return {
    serverTime: '2026-12-26T10:00:00.000Z',
    drawing: { drawingId: uuid('f0', 1), siteId, siteName: null, kind: 'secondary', ordinal: 1 },
    revision: { id: uuid('f1', 1), revNo: 1 },
    crsEpsg: 32636,
    elements,
    approved: [],
    pending: [],
    work: [],
    splitItems: [],
    ticks: [],
    numbers: [],
    layers: [],
  };
}

/** The box and its cable, recorded. */
export function installBox(
  source: DrawingStateSource,
  n: number,
  status: RecordedWork['status'] = 'approved',
): void {
  const line = (
    key: string,
    group: { main: string; sub: string | null },
    quantity: string,
  ): RecordedWork => ({
    key: `${key}-${n}`,
    featureId: boxId(n),
    workOrderItemId: uuid('ee', key.length),
    status,
    unsent: false,
    workType: 'installation',
    group,
    description: key,
    unit: 'x',
    quantity,
    dimensions: null,
    part: null,
    scope: null,
    materials: [],
  });
  source.work.push(
    line('cable', { main: 'أعمال الدفع الهوائي', sub: 'لحد 12 فرعة' }, '100'),
    line('box', { main: 'BOX', sub: null }, '1'),
  );
}
