import { polylineLength, type BoxPath, type LineSpan, type NetworkPaths } from '@ftth/geo';
import { cabinetNameKey } from '../cad/text-roles.js';
import { compareExact, subtractExact } from '../common/exact-decimal.js';
import type { LineWork } from '../contracts/line-work.js';
import { END_CAPS_PER_SPARE } from '../design/feature-reading.schemas.js';
import type { FeatureType } from '../design/feature-types.js';
import type { ElementStage } from '../execution/element-state.schemas.js';
import type { DrawingStateSource } from './drawing-state.schemas.js';
import type { ResolvedElement } from './drawing-resolve.js';
import type { DrawingWork } from './drawing-work.js';

/**
 * When something is finished (ADR-097, owner 2026-12-26). The unit of a Secondary is the way
 * cabinet → connector → box. Each rule is a list of steps the screen shows with what is left; a
 * stage is finished when none is left. Installations are never finished before civil.
 */
export const STAGE_STEPS = [
  /** The drawing does not say how the box is reached. */
  'PATH_UNCLEAR',
  'BUNDLE_LAYING',
  'BUNDLE_DIG',
  /** The stretch shared with another route has no digging on any of them. */
  'SHARED_DIG',
  'CONNECTOR',
  'END_CAPS',
  'SINGLE_LAYING',
  'SINGLE_DIG',
  'CIVIL',
  'CABLE',
  'BOX',
  'CABINET_BASE',
  'CABINET_BODY',
  'CABINET_ODF',
  'CABINET_SPLITTER',
  /** A route of the General: nothing laid yet. */
  'LAYING',
  /** Nothing recorded on the element. */
  'WORK',
  'TICK_CIVIL',
  'TICK_INSTALLATION',
  /** Work is recorded on it, but the new design no longer has it. */
  'REMOVED_ELEMENT',
] as const;
export type StageStep = (typeof STAGE_STEPS)[number];

export interface StepState {
  readonly step: StageStep;
  /** The element the step is on (a shared stretch: the route that draws it). */
  readonly elementId: string;
  readonly done: boolean;
  /** What is left, when it can be counted: metres, connectors or caps. */
  readonly left: string | null;
}

/** The steps of one stage; null = the element has nothing to do in this stage. */
export type StageSteps = readonly StepState[] | null;
export type ElementStages = Readonly<Record<ElementStage, StageSteps>>;

const step = (
  name: StageStep,
  elementId: string,
  done: boolean,
  left: string | number | null = null,
): StepState => ({
  step: name,
  elementId,
  done,
  left: done || left === null ? null : typeof left === 'number' ? left.toFixed(1) : left,
});
export const isDone = (steps: StageSteps): boolean =>
  steps === null || steps.every((state) => state.done);

export interface NetworkStages {
  readonly elements: ReadonlyMap<string, ElementStages>;
  /** By box / رينج id. */
  readonly paths: ReadonlyMap<string, ElementStages>;
  /** Boxes and رينج whose way takes this route as its own bundle or single. */
  readonly endsOf: ReadonlyMap<string, readonly string[]>;
}

const NONE: ElementStages = { civil: null, installation: null };

export function stagesOf(
  source: DrawingStateSource,
  elements: ReadonlyMap<string, ResolvedElement>,
  net: NetworkPaths,
  work: DrawingWork,
): NetworkStages {
  const endsOf = new Map<string, string[]>();
  const link = (routeId: string, endId: string): void => {
    const list = endsOf.get(routeId);
    if (list === undefined) endsOf.set(routeId, [endId]);
    else list.push(endId);
  };
  for (const path of net.paths.values()) {
    if (path.singleId !== null) link(path.singleId, path.endId);
    if (path.bundle !== null) link(path.bundle.id, path.endId);
  }

  const paths = new Map<string, ElementStages>();
  for (const path of net.paths.values()) {
    const end = elements.get(path.endId) as ResolvedElement;
    const civil = pathCivil(path, end, elements, net, work, endsOf);
    paths.set(path.endId, {
      civil,
      installation: end.type === 'ring' ? null : boxInstallation(path, civil, work),
    });
  }

  const stages = new Map<string, ElementStages>();
  for (const element of elements.values()) {
    if (element.cancelled) {
      stages.set(element.id, NONE);
      continue;
    }
    if (element.base.removed) {
      stages.set(element.id, removedStages(element, work));
      continue;
    }
    const path = paths.get(element.id);
    if (path !== undefined) {
      stages.set(element.id, path);
      continue;
    }
    const ends = endsOf.get(element.id);
    if (element.type === 'route' && ends !== undefined) {
      // Its own steps only: what is left on a box's way is told on the box.
      const civil = ends.flatMap((id) =>
        (paths.get(id)?.civil ?? []).filter((state) => state.elementId === element.id),
      );
      stages.set(element.id, { civil: unique(civil), installation: null });
      continue;
    }
    stages.set(element.id, alone(element, source.drawing.kind === 'general', work));
  }
  return { elements: stages, paths, endsOf };
}

/** The same step of the same element once; what is left is the most any box needs. */
function unique(steps: readonly StepState[]): StepState[] {
  const out = new Map<string, StepState>();
  for (const state of steps) {
    const key = `${state.step}:${state.elementId}`;
    const known = out.get(key);
    const more =
      known === undefined ||
      (known.done && !state.done) ||
      (!state.done && compareExact(state.left ?? '0', known.left ?? '0') > 0);
    if (more) out.set(key, state);
  }
  return [...out.values()];
}

function pathCivil(
  path: BoxPath,
  end: ResolvedElement,
  elements: ReadonlyMap<string, ResolvedElement>,
  net: NetworkPaths,
  work: DrawingWork,
  endsOf: ReadonlyMap<string, readonly string[]>,
): StageSteps {
  if (end.status === 'existing') return null;
  if (path.unclear !== null || path.singleId === null) {
    return [step('PATH_UNCLEAR', path.endId, false)];
  }
  const out: StepState[] = [];
  const singleId = path.singleId;
  const measured = (name: StageStep, id: string, leftM: number): void => {
    out.push(step(name, id, leftM === 0, leftM));
  };
  if (path.bundle !== null && path.bundlePiece !== null) {
    const bundleId = path.bundle.id;
    measured('BUNDLE_LAYING', bundleId, work.notLaidM(bundleId, path.bundlePiece));
    measured('BUNDLE_DIG', bundleId, work.notDugM(bundleId, path.bundlePiece, bundleId));
    for (const piece of path.sharedBundles) {
      measured('SHARED_DIG', piece.routeId, work.notDugM(piece.routeId, piece, bundleId));
    }
  }
  if (path.connector) {
    out.push(step('CONNECTOR', singleId, hasConnector(path, net, work, endsOf)));
  }
  for (const piece of path.sharedSingles) {
    measured('SHARED_DIG', piece.routeId, work.notDugM(piece.routeId, piece, singleId));
  }
  const line = work.lineOf(singleId);
  const whole: LineSpan = { fromM: 0, toM: line === null ? 0 : polylineLength(line) };
  measured('SINGLE_LAYING', singleId, work.notLaidM(singleId, whole));
  measured('SINGLE_DIG', singleId, work.notDugM(singleId, whole, singleId));
  const caps = endCapsLeft(path, elements, net, work, endsOf);
  if (caps !== null) {
    out.push(step('END_CAPS', (path.bundle as { id: string }).id, caps === '0', caps));
  }
  return out;
}

/** Recorded on the single, or on the bundle: there each one stands for a single without its own. */
function hasConnector(
  path: BoxPath,
  net: NetworkPaths,
  work: DrawingWork,
  endsOf: ReadonlyMap<string, readonly string[]>,
): boolean {
  const singleId = path.singleId as string;
  if (work.isExisting(singleId)) return true;
  if (work.isPositive(work.quantity(singleId, 'connector'))) return true;
  if (path.bundle === null) return false;
  const bundleId = path.bundle.id;
  const recorded = work.quantity(bundleId, 'connector');
  if (!work.isPositive(recorded)) return false;
  const without = (endsOf.get(bundleId) ?? [])
    .map((endId) => net.paths.get(endId)?.singleId)
    .filter((id) => id != null && !work.isPositive(work.quantity(id, 'connector')));
  return compareExact(recorded, String(without.length)) >= 0;
}

/** Spare singles of a bundle: its ways less the boxes and رينج that take one. */
export function sparesOf(
  bundle: ResolvedElement,
  endsOf: ReadonlyMap<string, readonly string[]>,
): number {
  const { ways, spares } = bundle.base;
  if (ways === null) return spares ?? 0;
  return Math.max(0, ways - (endsOf.get(bundle.id) ?? []).length);
}

/**
 * Two caps per spare single, asked with the last connector of the bundle (its farthest box). null
 * when they are not this box's to ask; «0» when they are all there.
 */
function endCapsLeft(
  path: BoxPath,
  elements: ReadonlyMap<string, ResolvedElement>,
  net: NetworkPaths,
  work: DrawingWork,
  endsOf: ReadonlyMap<string, readonly string[]>,
): string | null {
  if (path.bundle === null) return null;
  const bundle = elements.get(path.bundle.id) as ResolvedElement;
  const ends = endsOf.get(bundle.id) ?? [];
  const last = [...ends].sort((a, b) => {
    const at = (id: string) => net.paths.get(id)?.bundle?.atM ?? 0;
    return at(b) - at(a) || (a < b ? -1 : 1);
  })[0];
  if (last !== path.endId || bundle.status === 'existing') return null;
  const needed = sparesOf(bundle, endsOf) * END_CAPS_PER_SPARE;
  if (needed === 0) return null;
  const singles = ends.flatMap((id) => net.paths.get(id)?.singleId ?? []);
  const recorded = [bundle.id, ...singles].reduce(
    (sum, id) => sum + Number(work.quantity(id, 'end_cap')),
    0,
  );
  return recorded >= needed ? '0' : subtractExact(String(needed), String(recorded));
}

function boxInstallation(path: BoxPath, civil: StageSteps, work: DrawingWork): StageSteps {
  if (work.isExisting(path.endId)) return null;
  const cable =
    work.complete(path.endId, 'cable') ||
    (path.singleId !== null && work.complete(path.singleId, 'cable'));
  return [
    step('CIVIL', path.endId, isDone(civil)),
    step('CABLE', path.endId, cable),
    step('BOX', path.endId, work.complete(path.endId, 'box')),
  ];
}

/** Works that belong to the civil of a route. */
const ROUTE_CIVIL: readonly LineWork[] = ['dig', 'crossing', 'lay', 'pull', 'connector', 'end_cap'];

/** The elements a stage may be ticked on (`alone` below says when it is asked). */
export const takesTick = (type: FeatureType, stage: ElementStage): boolean =>
  type === 'cabinet'
    ? stage === 'installation'
    : type === 'route' || type === 'hhi' || type === 'mh';

/** An element that is no part of a way to a box: every element of a General among them. */
function alone(element: ResolvedElement, general: boolean, work: DrawingWork): ElementStages {
  const { id, type } = element;
  const isNew = element.status === 'new';
  const lines = work.of(id);
  const ofStage = (stage: ElementStage): boolean => lines.some((p) => p.line.workType === stage);
  /** Outside a General such an element asks for nothing until work is recorded on it. */
  const asked = general && isNew;
  const tick = (stage: ElementStage): StepState =>
    step(
      stage === 'civil' ? 'TICK_CIVIL' : 'TICK_INSTALLATION',
      id,
      work.ticks.has(`${id}:${stage}`),
    );
  const civilFirst = (civil: StageSteps): StepState[] =>
    civil === null ? [] : [step('CIVIL', id, isDone(civil))];

  if (type === 'cabinet') {
    if (!isNew) {
      // Its parts are there already: what is added to it is finished when the supervisor says so.
      return { civil: null, installation: ofStage('installation') ? [tick('installation')] : null };
    }
    const civil = [step('CABINET_BASE', id, work.complete(id, 'cabinet_base'))];
    return {
      civil,
      installation: [
        ...civilFirst(civil),
        step('CABINET_BODY', id, work.complete(id, 'cabinet_body')),
        step('CABINET_ODF', id, work.complete(id, 'odf')),
        step('CABINET_SPLITTER', id, work.complete(id, 'splitter')),
        tick('installation'),
      ],
    };
  }
  if (type === 'route') {
    const civilWork = work.of(id, ...ROUTE_CIVIL).length > 0 || ofStage('civil');
    const cables = work.of(id, 'cable');
    // Fibre pulled inside pipes that are there already: nothing civil to do on this route.
    const pulledCable = cables.some((p) => p.line.group?.main !== 'أعمال الدفع الهوائي');
    const needsCivil = isNew && (civilWork || (general && !pulledCable));
    const civil = needsCivil
      ? [step('LAYING', id, work.of(id, 'lay', 'pull').length > 0), tick('civil')]
      : null;
    if (!asked && cables.length === 0 && !ofStage('installation')) {
      return { civil, installation: null };
    }
    return {
      civil,
      installation: [
        ...civilFirst(civil),
        // Something else installed on a route nobody asked a cable of is only told to be finished.
        ...(asked || cables.length > 0 ? [step('CABLE', id, work.complete(id, 'cable'))] : []),
        tick('installation'),
      ],
    };
  }
  if (type === 'hhi' || type === 'mh') {
    const civil =
      asked || ofStage('civil') ? [step('WORK', id, ofStage('civil')), tick('civil')] : null;
    return {
      civil,
      installation: ofStage('installation') ? [...civilFirst(civil), tick('installation')] : null,
    };
  }
  if (type === 'joint' || type === 'box') {
    // One that is there already waits for nothing: what is added to it stands by itself.
    if (!isNew || (!asked && lines.length === 0)) return NONE;
    return {
      civil: null,
      installation: [
        type === 'box'
          ? step('BOX', id, work.complete(id, 'box'))
          : step('WORK', id, work.complete(id, 'splice')),
      ],
    };
  }
  return NONE;
}

function removedStages(element: ResolvedElement, work: DrawingWork): ElementStages {
  const has = (stage: ElementStage): StageSteps =>
    work.of(element.id).some((p) => p.line.workType === stage)
      ? [step('REMOVED_ELEMENT', element.id, false)]
      : null;
  return { civil: has('civil'), installation: has('installation') };
}

/** The elements a cabinet of a Secondary holds, by the name written on them (ADR-063). */
export function membersOf(
  cabinetName: string,
  elements: ReadonlyMap<string, ResolvedElement>,
): ResolvedElement[] {
  const key = cabinetNameKey(cabinetName);
  return [...elements.values()].filter((element) => element.cabinetKey === key);
}
