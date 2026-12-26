import type { ItemGroup } from '../../contracts/item-groups.js';
import type { ElementStage } from '../../execution/element-state.schemas.js';
import type { LinePart } from '../../execution/line-part.schemas.js';
import type { AsBuiltEdit, AsBuiltFeatureState, AsBuiltGeometry } from '../asbuilt.schemas.js';
import type { DrawingElement, DrawingStateSource, RecordedWork } from '../drawing-state.schemas.js';

/**
 * One cabinet of a Secondary as the owner explained it on his drawing (2026-12-26), with trial
 * coordinates: bundle A (7 way) leaves the cabinet; bundle B (7 way) shares its first 60 m and is
 * drawn from the split on; boxes 1 and 2 on B, box 3 on A.
 */
export const at = (x: number, y: number): AsBuiltGeometry => ({
  type: 'Point',
  coordinates: [x, y],
});
export const line = (...points: [number, number][]): AsBuiltGeometry => ({
  type: 'LineString',
  coordinates: points,
});

let next = 0;
const ids = new Map<string, string>();
/** Stable ids: the same name is the same element in every test. */
export const id = (name: string): string => {
  const known = ids.get(name);
  if (known !== undefined) return known;
  next += 1;
  const made = `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`;
  ids.set(name, made);
  return made;
};

export function element(name: string, more: Partial<DrawingElement>): DrawingElement {
  return {
    id: id(name),
    type: 'route',
    origin: 'design',
    pendingAdd: false,
    removed: false,
    code: null,
    layer: '0',
    geometry: line([0, 0], [1, 0]),
    area: null,
    lengthM: null,
    status: 'new',
    kind: null,
    cabinet: '1-4',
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

export const box = (name: string, number: string, x: number, y: number): DrawingElement =>
  element(name, { type: 'box', code: `1-4/${number}`, geometry: at(x, y), cableLengthM: '495' });

const route = (
  name: string,
  ways: number,
  writtenLengthM: string,
  geometry: AsBuiltGeometry,
  start?: DrawingElement['start'],
): DrawingElement =>
  element(name, { ways, writtenLengthM, geometry, ...(start === undefined ? {} : { start }) });

export function secondary(): DrawingStateSource {
  return source('secondary', [
    element('cab', { type: 'cabinet', code: '1-4', cabinet: null, geometry: at(-2, 0) }),
    route('A', 7, '210', line([0, 0], [200, 0])),
    // Drawn back to the split, as most bundles of the trial drawing are.
    route('B', 7, '165', line([60, 100], [60, 0])),
    route('s1', 1, '30', line([60, 100], [90, 100]), 'bundle_end'),
    route('s2', 1, '20', line([60, 40], [80, 40]), 'mark'),
    route('s3', 1, '10', line([200, 0], [200, 10]), 'bundle_end'),
    box('b1', '1', 91, 100),
    box('b2', '2', 81, 40),
    box('b3', '3', 200, 11),
  ]);
}

export function source(
  kind: 'general' | 'secondary',
  elements: DrawingElement[],
): DrawingStateSource {
  return {
    serverTime: '2026-12-26T10:00:00.000Z',
    drawing: { drawingId: id('drawing'), siteId: null, siteName: null, kind, ordinal: 1 },
    revision: { id: id('revision'), revNo: 1 },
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

export const WHOLE: LinePart = { kind: 'whole' };
export const between = (from: [number, number], to: [number, number]): LinePart => ({
  kind: 'between',
  from,
  to,
});

const GROUPS = {
  dig: { main: 'حفر', sub: 'ثانوي ت عاديه' },
  micro: { main: 'حفر', sub: 'ميكرو ترنش' },
  hdd: { main: 'تخطيات', sub: 'HDD' },
  seven: { main: 'بنادل', sub: '7 انبوبة' },
  twelve: { main: 'بنادل', sub: '12 انبوبة' },
  single: { main: 'بنادل', sub: 'ماسورة مفردة' },
  connector: { main: 'كونيكتور', sub: null },
  caps: { main: 'طبات', sub: null },
  concrete: { main: 'طبقة خرسانية', sub: 'عادية' },
  blow: { main: 'أعمال الدفع الهوائي', sub: 'لحد 12 فرعة' },
  fibre: { main: 'كابلات ألياف ضوئية', sub: 'سحب كابل جديد' },
  box: { main: 'BOX', sub: null },
  base: { main: 'قاعدة كابينة', sub: 'قاعدة جديدة' },
  body: { main: 'كابينه', sub: null },
  odf: { main: 'ODF', sub: null },
  splitter: { main: 'مقسم اشارة', sub: 'شامل لحام' },
  room: { main: 'غرف', sub: 'غرف خرسانية جديدة' },
  splice: { main: 'لحام في الغرف', sub: null },
} satisfies Record<string, ItemGroup>;
export type Work = keyof typeof GROUPS;

const INSTALLATIONS: readonly Work[] = [
  'blow',
  'fibre',
  'box',
  'body',
  'odf',
  'splitter',
  'splice',
];
const IN_METRES: readonly Work[] = ['micro', 'hdd', 'seven', 'twelve', 'single', 'blow', 'fibre'];

/** A recorded line: 0.35 × 0.70 digging, metres for a length, a count for the rest. */
export function record(
  target: DrawingStateSource,
  name: string,
  work: Work,
  quantity: string,
  part: LinePart | null = null,
  more: Partial<RecordedWork> = {},
): RecordedWork {
  const isDig = work === 'dig';
  const made: RecordedWork = {
    key: `${target.work.length + 1}:1`,
    featureId: id(name),
    workOrderItemId: id(`item-${work}`),
    status: 'approved',
    unsent: false,
    workType: INSTALLATIONS.includes(work) ? 'installation' : 'civil',
    group: GROUPS[work],
    description: work,
    unit: isDig ? 'م3' : IN_METRES.includes(work) ? 'م.ط' : 'عدد',
    quantity: isDig ? '1' : quantity,
    dimensions: isDig ? { lengthM: quantity, widthM: '0.35', depthM: '0.7' } : null,
    part,
    scope: null,
    materials:
      work === 'blow'
        ? [{ name: 'ABF 4C', unit: 'م', quantity, kind: 'abf', specs: { cores: '4' } }]
        : [],
    ...more,
  };
  target.work.push(made);
  return made;
}

export function tick(
  target: DrawingStateSource,
  name: string,
  stage: ElementStage,
  more: { finished?: boolean; sharedDig?: boolean } = {},
): void {
  target.ticks.push({
    featureId: id(name),
    stage,
    finished: more.finished ?? true,
    sharedDig: more.sharedDig ?? false,
    byName: 'مشرف',
    at: '2026-12-26T09:00:00.000Z',
  });
}

export function edit(
  target: DrawingStateSource,
  name: string,
  kind: AsBuiltEdit['kind'],
  more: Partial<AsBuiltEdit> = {},
): AsBuiltEdit {
  const base = target.elements.find((candidate) => candidate.id === id(name));
  const made: AsBuiltEdit = {
    id: id(`edit-${name}-${kind}`),
    clientOpId: id(`op-${name}-${kind}`),
    featureId: id(name),
    kind,
    featureType: base?.type ?? 'route',
    designRevisionId: target.revision.id,
    baseVersion: 0,
    geometry: null,
    label: null,
    lengthM: null,
    note: null,
    userId: id('user'),
    userName: 'مشرف',
    deviceId: id('device'),
    capturedAt: '2026-12-26T09:00:00.000Z',
    receivedAt: '2026-12-26T09:00:00.000Z',
    flags: [],
    status: 'pending',
    reviewReason: null,
    reviewedBy: null,
    reviewedAt: null,
    approvedVersion: null,
    convertTo: null,
    changes: null,
    layer: null,
    cabinet: null,
    ...more,
  };
  target.pending.push(made);
  return made;
}

export function approve(
  target: DrawingStateSource,
  name: string,
  more: Partial<AsBuiltFeatureState>,
): void {
  const base = target.elements.find((candidate) => candidate.id === id(name)) as DrawingElement;
  target.approved.push({
    featureId: base.id,
    featureType: base.type,
    added: base.origin === 'added',
    geometry: base.geometry,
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
}

/** Everything civil of the whole cabinet, laid and dug whole. */
export function allCivil(target: DrawingStateSource): void {
  record(target, 'A', 'seven', '210', WHOLE);
  record(target, 'B', 'seven', '165', WHOLE);
  record(target, 'B', 'dig', '165', WHOLE);
  record(target, 'A', 'dig', '150', between([60, 0], [200, 0]));
  for (const [single, length] of [
    ['s1', '31'],
    ['s2', '22'],
    ['s3', '11'],
  ] as const) {
    record(target, single, 'single', length, WHOLE);
    record(target, single, 'dig', length, WHOLE);
    record(target, single, 'connector', '1', WHOLE);
  }
  // Seven ways: A has one box (6 spares), B two (5 spares); two caps each.
  record(target, 'A', 'caps', '12', WHOLE);
  record(target, 'B', 'caps', '10', WHOLE);
  record(target, 'cab', 'base', '1');
}

export function allInstallations(target: DrawingStateSource): void {
  for (const [name, length] of [
    ['b1', '495'],
    ['b2', '300'],
    ['b3', '215'],
  ] as const) {
    record(target, name, 'blow', length);
    record(target, name, 'box', '1');
  }
  record(target, 'cab', 'body', '1');
  record(target, 'cab', 'odf', '1');
  record(target, 'cab', 'splitter', '3');
  tick(target, 'cab', 'installation');
}
