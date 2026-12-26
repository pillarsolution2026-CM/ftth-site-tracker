import {
  missingSpans,
  polylineLength,
  unionSpans,
  type LineSpan,
  type NetworkPaths,
} from '@ftth/geo';
import type { FeatureType, ItemStatus } from '../design/feature-types.js';
import type { ElementStage } from '../execution/element-state.schemas.js';
import type { AsBuiltConvertType, AsBuiltDataKind, AsBuiltGeometry } from './asbuilt.schemas.js';
import type { DrawingStateSource } from './drawing-state.schemas.js';
import {
  lineOf,
  pathsOf,
  resolveElements,
  type DrawingMode,
  type ResolvedElement,
} from './drawing-resolve.js';
import {
  stagesOf,
  type ElementStages,
  type NetworkStages,
  type StageStep,
  type StageSteps,
} from './drawing-stages.js';
import {
  asBuiltText,
  asPlanText,
  cableText,
  coresOf,
  digText,
  laidText,
  lengthText,
  routeText,
  singleText,
  sumLengths,
} from './drawing-texts.js';
import { DrawingWork, type PlacedWork } from './drawing-work.js';

/**
 * The As-Built drawing (ADR-097): the design, faded, filled by the recorded work. Pure and shared:
 * the web, the phone (offline, with its own unsent work) and the server draw and judge with this
 * same code. Every rule of what is finished is in `drawing-stages.ts`, every text in
 * `drawing-texts.ts`.
 */

/** A step as the screen shows it: open, done but waiting for review, or done and accepted. */
export type StepLook = 'open' | 'waiting' | 'done';
export interface ShownStep {
  readonly step: StageStep;
  readonly elementId: string;
  readonly look: StepLook;
  readonly left: string | null;
}
export interface ShownStage {
  readonly steps: readonly ShownStep[];
  /** Everything is recorded (what the owner calls «خلص»). */
  readonly finished: boolean;
  /** Finished with accepted work only, and nothing of it waiting: a certificate may take it. */
  readonly accepted: boolean;
}

/** A stretch of a route, metres on its own line. */
export interface ShownSpan extends LineSpan {
  /** «بانتظار المراجعة». */
  readonly waiting: boolean;
}

/** Texts of an element: over the line, under it, and the As-Plan under those. */
export interface TextBlock {
  /** Where on the route; null on a point element (beside its symbol). */
  readonly atM: number | null;
  readonly above: readonly string[];
  readonly below: readonly string[];
  readonly plan: readonly string[];
}

/** A recorded line that has no shape of its own on the drawing: written beside the element. */
export interface ShownItem {
  readonly key: string;
  readonly main: string;
  readonly sub: string | null;
  readonly materials: readonly string[];
  readonly quantity: string;
  readonly unit: string;
  readonly waiting: boolean;
  /** Its place on a route; null elsewhere. */
  readonly atM: number | null;
}

export interface ElementDrawing {
  readonly id: string;
  readonly type: FeatureType;
  readonly added: boolean;
  readonly code: string | null;
  /** As-Plan values, only when they differ from the ones in force. */
  readonly planCode: string | null;
  readonly kind: string | null;
  readonly planKind: string | null;
  readonly status: ItemStatus;
  readonly planStatus: ItemStatus | null;
  readonly geometry: AsBuiltGeometry;
  /** The place the design had it in, when it moved. */
  readonly planGeometry: AsBuiltGeometry | null;
  readonly cabinetKey: string | null;
  readonly cancelled: 'no' | 'waiting' | 'yes';
  readonly removed: boolean;
  /** Something of it (work or a change) waits for review. */
  readonly waiting: boolean;
  /** Something of it was not sent yet (the phone only). */
  readonly unsent: boolean;
  /** A point element: its symbol is installed (strong colour). A route: some of it is. */
  readonly strong: boolean;
  /** A route: the stretches installed; empty on a point element. */
  readonly strongSpans: readonly ShownSpan[];
  /** A route: dug or crossed, but nothing laid there yet: its two ends are marked. */
  readonly dugSpans: readonly ShownSpan[];
  readonly texts: readonly TextBlock[];
  readonly items: readonly ShownItem[];
  readonly builtM: string | null;
  readonly planM: string | null;
  /** A marked point is off the route as it is now. */
  readonly offRoute: boolean;
  readonly civil: ShownStage | null;
  readonly installation: ShownStage | null;
}

export interface PathDrawing {
  readonly endId: string;
  readonly singleId: string | null;
  readonly bundleId: string | null;
  readonly cabinetId: string | null;
  readonly civil: ShownStage | null;
  readonly installation: ShownStage | null;
}

/** What keeps a cabinet out of a certificate, told by element. */
export interface Holding {
  readonly elementId: string;
  /** null = its work or a change of it waits for review. */
  readonly step: StageStep | null;
  readonly left: string | null;
}
export interface CabinetStage {
  /** Nothing left and all of it accepted. */
  readonly ready: boolean;
  readonly finished: boolean;
  readonly holding: readonly Holding[];
}
export interface CabinetDrawing {
  /** `cabinetNameKey` of its name. */
  readonly key: string;
  readonly name: string;
  /** Its symbol on this drawing; null when the drawing has none. */
  readonly elementId: string | null;
  readonly civil: CabinetStage;
  readonly installation: CabinetStage;
}

export interface DrawingState {
  readonly elements: ReadonlyMap<string, ElementDrawing>;
  readonly paths: ReadonlyMap<string, PathDrawing>;
  /** Secondary only, by key. */
  readonly cabinets: ReadonlyMap<string, CabinetDrawing>;
  readonly network: NetworkPaths;
  readonly work: DrawingWork;
}

export interface DrawingStateOptions {
  /** The metre sign after a length: «م» on an Arabic screen (default), «m» elsewhere. */
  readonly metre?: string;
}

/** A drawing read in one mode: every question about it is asked of this. */
export interface DrawingReading {
  readonly elements: Map<string, ResolvedElement>;
  readonly net: NetworkPaths;
  readonly work: DrawingWork;
  readonly stages: NetworkStages;
}
export function readDrawing(source: DrawingStateSource, mode: DrawingMode): DrawingReading {
  const elements = resolveElements(source, mode);
  const net = pathsOf(source, elements);
  const work = new DrawingWork(source, elements, net, mode);
  return { elements, net, work, stages: stagesOf(source, elements, net, work) };
}

export function buildDrawingState(
  source: DrawingStateSource,
  options: DrawingStateOptions = {},
): DrawingState {
  const metre = options.metre ?? 'م';
  const all = readDrawing(source, 'all');
  const accepted = readDrawing(source, 'accepted');
  const waitingWork = new Map<string, Set<ElementStage>>();
  for (const line of source.work) {
    if (line.status === 'approved' || line.workType === 'planning') continue;
    const stages = waitingWork.get(line.featureId) ?? new Set<ElementStage>();
    waitingWork.set(line.featureId, stages.add(line.workType));
  }
  const shown = (
    id: string,
    stage: ElementStage,
    mine: ElementStages | undefined,
    theirs: ElementStages | undefined,
  ): ShownStage | null => {
    const steps = mine?.[stage] ?? null;
    if (steps === null) return null;
    return showStage(steps, theirs?.[stage] ?? null, waitingWork.get(id)?.has(stage) ?? false);
  };

  const elements = new Map<string, ElementDrawing>();
  for (const element of all.elements.values()) {
    const before = accepted.elements.get(element.id);
    elements.set(element.id, {
      ...drawElement(element, before, all, accepted, metre),
      civil: shown(
        element.id,
        'civil',
        all.stages.elements.get(element.id),
        accepted.stages.elements.get(element.id),
      ),
      installation: shown(
        element.id,
        'installation',
        all.stages.elements.get(element.id),
        accepted.stages.elements.get(element.id),
      ),
    });
  }

  const paths = new Map<string, PathDrawing>();
  for (const path of all.net.paths.values()) {
    const mine = all.stages.paths.get(path.endId);
    const theirs = accepted.stages.paths.get(path.endId);
    paths.set(path.endId, {
      endId: path.endId,
      singleId: path.singleId,
      bundleId: path.bundle?.id ?? null,
      cabinetId: path.cabinetId,
      civil: shown(path.endId, 'civil', mine, theirs),
      installation: shown(path.endId, 'installation', mine, theirs),
    });
  }

  const cabinets =
    source.drawing.kind === 'secondary'
      ? cabinetsOf(source, all, elements, paths, waitingWork)
      : new Map<string, CabinetDrawing>();
  return { elements, paths, cabinets, network: all.net, work: all.work };
}

function showStage(
  steps: NonNullable<StageSteps>,
  accepted: StageSteps,
  waiting: boolean,
): ShownStage {
  const known = new Map(
    (accepted ?? []).map((state) => [`${state.step}:${state.elementId}`, state.done]),
  );
  const out = steps.map((state): ShownStep => ({
    step: state.step,
    elementId: state.elementId,
    left: state.left,
    look: !state.done
      ? 'open'
      : known.get(`${state.step}:${state.elementId}`) === true
        ? 'done'
        : 'waiting',
  }));
  return {
    steps: out,
    finished: out.every((state) => state.look !== 'open'),
    accepted: !waiting && out.every((state) => state.look === 'done'),
  };
}

// ---------------------------------------------------------------------------------------------
// One element

function drawElement(
  element: ResolvedElement,
  before: ResolvedElement | undefined,
  all: DrawingReading,
  accepted: DrawingReading,
  metre: string,
): Omit<ElementDrawing, 'civil' | 'installation'> {
  const { base, id } = element;
  const lines = all.work.of(id);
  const line = lineOf(element.geometry);
  const isRoute = element.type === 'route' && line !== null;
  const existing = element.status === 'existing';
  const wholeM = line === null ? 0 : polylineLength(line);
  const strongSpans = !isRoute
    ? []
    : existing
      ? [{ fromM: 0, toM: wholeM, waiting: false }]
      : layered(installedSpans(id, all.work), installedSpans(id, accepted.work));
  const strong = isRoute ? strongSpans.length > 0 : existing || pointInstalled(element, all);
  const dugSpans = isRoute ? dug(id, all.work, accepted.work, strongSpans) : [];
  const { planM, builtM } = isRoute ? lengthsOf(element, lines) : { planM: null, builtM: null };
  const differs = <T>(built: T, plan: T): T | null => (built === plan ? null : plan);
  return {
    id,
    type: element.type,
    added: base.origin === 'added',
    code: element.code,
    planCode: base.origin === 'added' ? null : differs(element.code, base.code),
    kind: element.kind,
    planKind: differs(element.kind, base.kind),
    status: element.status,
    planStatus: differs(element.status, base.status),
    geometry: element.geometry,
    planGeometry: element.moved ? base.geometry : null,
    cabinetKey: element.cabinetKey,
    cancelled: !element.cancelled ? 'no' : before?.cancelled ? 'yes' : 'waiting',
    removed: base.removed,
    waiting:
      base.pendingAdd ||
      element.waiting.length > 0 ||
      lines.some((p) => p.line.status !== 'approved'),
    unsent: lines.some((p) => p.line.unsent),
    strong,
    strongSpans,
    dugSpans,
    texts: element.cancelled ? [] : elementTexts(element, all, { metre, certificate: null }),
    items: lines.flatMap((p) => itemOf(p, isRoute)),
    builtM,
    planM,
    offRoute: lines.some((p) => p.off),
  };
}

/** Where the drawn route itself is installed: what is laid, or the cable of a route that is one. */
function installedSpans(id: string, work: DrawingWork): readonly LineSpan[] {
  const laid = work.laidSpans(id);
  if (laid.length > 0 || work.of(id, 'dig', 'crossing', 'lay', 'pull').length > 0) return laid;
  return work.of(id, 'cable').flatMap((p) => p.own ?? []);
}

export function pointInstalled(element: ResolvedElement, { net, work }: DrawingReading): boolean {
  switch (element.type) {
    case 'box':
      return work.of(element.id, 'box').length > 0;
    case 'cabinet':
      return work.of(element.id, 'cabinet_body').length > 0;
    case 'joint':
      return work.of(element.id, 'splice').length > 0;
    case 'ring': {
      const single = net.paths.get(element.id)?.singleId;
      return single != null && work.laidSpans(single).length > 0;
    }
    default:
      return work.of(element.id).length > 0;
  }
}

/** The stretches of `all`, with those that `accepted` does not have marked as waiting. */
function layered(all: readonly LineSpan[], accepted: readonly LineSpan[]): ShownSpan[] {
  const sure = unionSpans(accepted).filter((span) => span.toM > span.fromM);
  const rest = unionSpans(all).flatMap((span) => missingSpans(span, sure, 0));
  return [
    ...sure.map((span) => ({ ...span, waiting: false })),
    ...rest.map((span) => ({ ...span, waiting: true })),
  ].sort((a, b) => a.fromM - b.fromM);
}

function dug(
  id: string,
  all: DrawingWork,
  accepted: DrawingWork,
  strong: readonly LineSpan[],
): ShownSpan[] {
  const uncovered = (work: DrawingWork): LineSpan[] =>
    unionSpans(work.trenchSpans(id, id)).flatMap((span) => missingSpans(span, strong, 0));
  return layered(uncovered(all), uncovered(accepted));
}

/** «As Built»: what was laid; before anything is laid, what was dug. */
function builtLength(lines: readonly PlacedWork[]): string | null {
  const of = (...works: readonly string[]) =>
    sumLengths(lines.filter((p) => works.includes(p.reading.work)).map((p) => p.lengthM));
  return of('lay', 'pull') ?? of('dig', 'crossing') ?? of('cable');
}

export interface TextStyle {
  readonly metre: string;
  /**
   * null: the follow-up drawing, «As Built» over «As Plan». Set: the drawing of a certificate, the
   * executed values alone (owner 2026-12-26); a civil-only one writes no fibre.
   */
  readonly certificate: { readonly cables: boolean } | null;
}

const lengthsOf = (element: ResolvedElement, lines: readonly PlacedWork[]) => ({
  planM: element.base.writtenLengthM ?? element.base.lengthM,
  builtM: builtLength(lines),
});

/** What is written of an element's work, in the owner's forms. */
export function elementTexts(
  element: ResolvedElement,
  reading: DrawingReading,
  style: TextStyle,
): TextBlock[] {
  const line = element.type === 'route' ? lineOf(element.geometry) : null;
  if (line === null) return pointTexts(element, reading, style);
  return routeTexts(element, reading.work.of(element.id), polylineLength(line), style);
}

const middle = (spans: readonly LineSpan[], wholeM: number): number => {
  const longest = [...spans].sort((a, b) => b.toM - b.fromM - (a.toM - a.fromM))[0];
  return longest === undefined ? wholeM / 2 : (longest.fromM + longest.toM) / 2;
};

/** The digging kinds on a route, each with its own length and stretches, longest first. */
function digKinds(
  lines: readonly PlacedWork[],
): { text: string; lengthM: string | null; spans: LineSpan[] }[] {
  const kinds = new Map<string, { lengths: (string | null)[]; spans: LineSpan[] }>();
  for (const placed of lines) {
    if (placed.reading.work !== 'dig' && placed.reading.work !== 'crossing') continue;
    const text = digText(placed.reading, placed.line.dimensions);
    if (text === null) continue;
    const kind = kinds.get(text) ?? { lengths: [], spans: [] };
    kinds.set(text, kind);
    kind.lengths.push(placed.lengthM);
    if (placed.own !== null) kind.spans.push(placed.own);
  }
  return [...kinds].map(([text, kind]) => ({
    text,
    lengthM: sumLengths(kind.lengths),
    spans: kind.spans,
  }));
}

/** What is laid on the route, as written; two types on one route are both written. */
function laidKinds(lines: readonly PlacedWork[]): string | null {
  const names = new Set(
    lines.flatMap(({ reading }) =>
      reading.laid === null ? [] : [laidText(reading.laid, reading.work === 'pull')],
    ),
  );
  return names.size === 0 ? null : [...names].join(' + ');
}

function cableLines(lines: readonly PlacedWork[]): string[] {
  const totals = new Map<string, string[]>();
  const add = (blown: boolean, cores: string | null, lengthM: string): void => {
    const key = `${blown ? 1 : 0}|${cores ?? ''}`;
    totals.set(key, [...(totals.get(key) ?? []), lengthM]);
  };
  for (const { line, reading, lengthM } of lines) {
    if (reading.work !== 'cable') continue;
    const blown = line.group?.main === 'أعمال الدفع الهوائي';
    const cables = line.materials.filter((m) => m.kind === 'abf' || m.kind === 'fiber_cable');
    if (cables.length === 0) add(blown, null, lengthM ?? line.quantity);
    for (const cable of cables) add(blown, coresOf(cable.specs), cable.quantity);
  }
  return [...totals].map(([key, lengths]) => {
    const [blown, cores] = key.split('|');
    return cableText(
      blown === '1',
      cores === '' ? null : (cores ?? null),
      sumLengths(lengths) ?? '0',
    );
  });
}

function routeTexts(
  element: ResolvedElement,
  lines: readonly PlacedWork[],
  wholeM: number,
  { metre, certificate }: TextStyle,
): TextBlock[] {
  const { planM, builtM } = lengthsOf(element, lines);
  const laid = laidKinds(lines);
  const kinds = digKinds(lines);
  const cables = certificate?.cables === false ? [] : cableLines(lines);
  if (laid === null && kinds.length === 0 && cables.length === 0) return [];
  const laidSpans = lines.flatMap((p) =>
    p.own !== null && (p.reading.work === 'lay' || p.reading.work === 'pull') ? [p.own] : [],
  );
  const planLaid = element.base.ways === null ? null : `${element.base.ways} Way`;
  const laidPlain = lines.find((p) => p.reading.laid !== null)?.reading.laid ?? null;
  const planType =
    planLaid !== null && laidPlain !== null && laidPlain !== planLaid ? planLaid : null;
  const planLength = planM === null ? null : lengthText(planM, metre);
  const plan = [planType, planLength].filter((part): part is string => part !== null).join(' · ');
  const planLines = plan === '' || certificate !== null ? [] : [asPlanText(plan)];

  if (element.base.ways === 1) {
    const dig = kinds.length === 0 ? null : kinds.map((kind) => kind.text).join(' + ');
    return [
      {
        atM: wholeM / 2,
        above: [singleText(laid, builtM, dig), ...cables],
        below: [],
        plan: planLines,
      },
    ];
  }
  const total: TextBlock = {
    atM: middle(laidSpans.length > 0 ? laidSpans : kinds.flatMap((kind) => kind.spans), wholeM),
    above: [routeText(laid, kinds[0]?.text ?? null), ...cables].filter(
      (text): text is string => text !== null,
    ),
    below:
      builtM === null
        ? []
        : [
            certificate === null
              ? asBuiltText(lengthText(builtM, metre))
              : lengthText(builtM, metre),
          ],
    plan: planLines,
  };
  if (kinds.length <= 1) return [total];
  // Each part carries its own digging and its length; the totals stand apart (owner 2026-12-26).
  return [
    ...kinds.map((kind) => ({
      atM: middle(kind.spans, wholeM),
      above: [routeText(laid, kind.text) as string],
      below: kind.lengthM === null ? [] : [lengthText(kind.lengthM, metre)],
      plan: [],
    })),
    {
      ...total,
      atM: wholeM / 2,
      above: certificate === null || laid === null ? cables : [laid, ...cables],
    },
  ];
}

function pointTexts(
  element: ResolvedElement,
  { work }: DrawingReading,
  { metre, certificate }: TextStyle,
): TextBlock[] {
  const above = certificate?.cables === false ? [] : cableLines(work.of(element.id));
  if (above.length === 0) return [];
  const planned = certificate === null ? element.base.cableLengthM : null;
  return [
    {
      atM: null,
      above,
      below: [],
      plan: planned === null ? [] : [asPlanText(lengthText(planned, metre))],
    },
  ];
}

/** Digging, laying and cables of a route are drawn; every other line is written at its place. */
function itemOf(placed: PlacedWork, isRoute: boolean): ShownItem[] {
  const { line, reading, own } = placed;
  const drawn = isRoute
    ? ['dig', 'lay', 'pull', 'cable'].includes(reading.work)
    : reading.work === 'cable';
  if (drawn || line.group === null) return [];
  return [
    {
      key: line.key,
      main: line.group.main,
      sub: line.group.sub,
      materials: line.materials.map((material) => material.name),
      quantity: line.quantity,
      unit: line.unit,
      waiting: line.status !== 'approved',
      atM: own === null ? null : (own.fromM + own.toM) / 2,
    },
  ];
}

// ---------------------------------------------------------------------------------------------
// Cabinets of a Secondary

function cabinetsOf(
  source: DrawingStateSource,
  all: DrawingReading,
  elements: ReadonlyMap<string, ElementDrawing>,
  paths: ReadonlyMap<string, PathDrawing>,
  waitingWork: ReadonlyMap<string, ReadonlySet<ElementStage>>,
): Map<string, CabinetDrawing> {
  const names = new Map<string, { name: string; elementId: string | null }>();
  for (const { base, cabinetKey, id } of all.elements.values()) {
    if (cabinetKey === null) continue;
    const known = names.get(cabinetKey);
    if (base.type === 'cabinet')
      names.set(cabinetKey, { name: base.code ?? cabinetKey, elementId: id });
    else if (known === undefined)
      names.set(cabinetKey, { name: base.cabinet ?? cabinetKey, elementId: null });
  }
  const members = new Map<string, ResolvedElement[]>();
  for (const element of all.elements.values()) {
    if (element.cabinetKey === null) continue;
    const list = members.get(element.cabinetKey);
    if (list === undefined) members.set(element.cabinetKey, [element]);
    else list.push(element);
  }
  const isWay = (element: ResolvedElement): boolean =>
    element.type === 'route' && (all.stages.endsOf.get(element.id)?.length ?? 0) > 0;

  const stageOf = (key: string, stage: ElementStage): CabinetStage => {
    const holding: Holding[] = [];
    let finished = true;
    for (const element of members.get(key) ?? []) {
      const drawn = elements.get(element.id) as ElementDrawing;
      // A change of the drawing that waits (a cancel, a new box) may change what is left.
      const waits =
        element.waiting.length > 0 ||
        element.base.pendingAdd ||
        (waitingWork.get(element.id)?.has(stage) ?? false);
      // What is left on a route is told on its boxes.
      const own = isWay(element) ? null : (paths.get(element.id)?.[stage] ?? drawn[stage]);
      const open = (own?.steps ?? []).filter((state) => state.look === 'open');
      for (const state of open) {
        finished = false;
        holding.push({ elementId: element.id, step: state.step, left: state.left });
      }
      if (open.length === 0 && (waits || (own !== null && !own.accepted))) {
        holding.push({ elementId: element.id, step: null, left: null });
      }
    }
    return { ready: holding.length === 0, finished, holding };
  };
  const out = new Map<string, CabinetDrawing>();
  for (const [key, { name, elementId }] of names) {
    out.set(key, {
      key,
      name,
      elementId,
      civil: stageOf(key, 'civil'),
      installation: stageOf(key, 'installation'),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Questions asked before writing (web, phone and server)

/**
 * ADR-097: installations are recorded on an element whose civil is not finished. Never a refusal:
 * the phone warns, and the reviewer sees `CIVIL_NOT_FINISHED`.
 */
export function civilNotFinished(state: DrawingState, elementId: string): boolean {
  const open = (stage: ShownStage | null | undefined): boolean => stage != null && !stage.finished;
  const own = state.paths.get(elementId);
  if (own !== undefined) return open(own.civil);
  const through = [...state.paths.values()].filter((path) => path.singleId === elementId);
  if (through.length > 0) return through.some((path) => open(path.civil));
  const element = state.elements.get(elementId);
  // An element the new design dropped has a flag of its own: nobody can finish its civil.
  return element !== undefined && !element.removed && open(element.civil);
}

const TICK_STEP: Readonly<Record<ElementStage, StageStep>> = {
  civil: 'TICK_CIVIL',
  installation: 'TICK_INSTALLATION',
};

/** Whether «خلص» may be said of the element now: it takes a tick, and only the tick is left. */
export function canFinish(state: DrawingState, elementId: string, stage: ElementStage): boolean {
  const steps = state.elements.get(elementId)?.[stage]?.steps ?? [];
  const tick = TICK_STEP[stage];
  return (
    steps.some((step) => step.step === tick) &&
    steps.every((step) => step.step === tick || step.look !== 'open')
  );
}

/** Why a change of an element's data is refused (the push and the review answer with these). */
export type DataEditProblem =
  'ELEMENT_CANCELLED' | 'ELEMENT_HAS_WORK' | 'BOX_HAS_INSTALLATIONS' | 'CONVERT_NOT_ALLOWED';

/**
 * ADR-097, the owner's rules: what has recorded work (not rejected) is not cancelled, and a box
 * with installations — on it or on its single — does not become a رينج.
 */
export function dataEditProblem(
  state: DrawingState,
  elementId: string,
  edit: { readonly kind: AsBuiltDataKind; readonly convertTo?: AsBuiltConvertType | null },
): DataEditProblem | null {
  const element = state.elements.get(elementId);
  if (element === undefined || edit.kind === 'restore') return null;
  if (element.cancelled === 'yes') return 'ELEMENT_CANCELLED';
  if (edit.kind === 'cancel')
    return state.work.of(elementId).length > 0 ? 'ELEMENT_HAS_WORK' : null;
  if (edit.kind === 'change') return null;
  if ((element.type !== 'box' && element.type !== 'ring') || edit.convertTo === element.type) {
    return 'CONVERT_NOT_ALLOWED';
  }
  if (edit.convertTo !== 'ring') return null;
  const single = state.paths.get(elementId)?.singleId;
  const installed = [elementId, ...(single == null ? [] : [single])].some((id) =>
    state.work.of(id).some((placed) => placed.line.workType === 'installation'),
  );
  return installed ? 'BOX_HAS_INSTALLATIONS' : null;
}
