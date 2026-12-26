import {
  pointAtMeasure,
  polylineLength,
  subLine,
  type NetworkPaths,
  type Point,
  type Polyline,
} from '@ftth/geo';
import type { ProjectXY } from '../common/project-xy.js';
import type { FeatureType } from '../design/feature-types.js';
import type { AsBuiltGeometry } from './asbuilt.schemas.js';
import type { DrawingElement, DrawingStateSource } from './drawing-state.schemas.js';
import { lineOf, pointOf } from './drawing-resolve.js';
import type { DrawingState, ElementDrawing, ShownItem, ShownStage } from './drawing-state.js';

/**
 * The shapes of the As-Built drawing (ADR-097), in project-CRS metres: what a screen draws over the
 * original drawing, and how it shows the original's own entities. The web and the phone only project
 * these to pixels, so both show the same drawing. Meaning is never colour alone: every state has a
 * dash, a mark or a word.
 */

/**
 * How an entity of the original drawing (by its handle) is shown. An entity that is not named is no
 * network element: the base map, faded as a whole.
 *
 * - `faint`: a network element as designed, not executed yet;
 * - `strong`: its symbol is installed: the original's own colour;
 * - `hidden`: drawn again by the scene (moved, or a box that became a رينج), or a text the scene
 *   writes with the executed values.
 */
export type HandleLook = 'faint' | 'strong' | 'hidden';

/** The colour of a line or symbol is the original's: of its entity, else of its layer. */
export interface SceneColor {
  readonly handle: string | null;
  readonly layer: string;
}

export interface SceneLine extends SceneColor {
  readonly elementId: string;
  readonly points: readonly ProjectXY[];
  /**
   * - `strong`: installed there: full colour, thick;
   * - `design`: an element the original does not draw (added or moved), not executed: faint;
   * - `plan`: where the design had it: faint and dashed;
   * - `cancelled`: faint and dashed, with a ✕ mark;
   * - `removed`: the new design dropped it although work is recorded on it: dashed, with its mark.
   */
  readonly role: 'strong' | 'design' | 'plan' | 'cancelled' | 'removed';
  /** «بانتظار المراجعة»: work or a change that is not decided yet. */
  readonly waiting: boolean;
}

/** A symbol the original does not draw at this place (added, or moved there). */
export interface SceneSymbol extends SceneColor {
  readonly elementId: string;
  readonly type: FeatureType;
  readonly at: ProjectXY;
  readonly role: 'strong' | 'design' | 'plan';
  readonly waiting: boolean;
}

export interface SceneMark {
  readonly elementId: string;
  /**
   * `cancelled`: ✕; `ring`: the T end of a رينج (`angleRad`: the single's direction there, the bar
   * crosses it); `connector`: a dot on the bundle where a single leaves it; `dug_end`: the ends of a
   * stretch that is dug but not laid; `removed`: the element is not in the new design.
   */
  readonly kind: 'cancelled' | 'ring' | 'connector' | 'dug_end' | 'removed';
  readonly at: ProjectXY;
  readonly angleRad: number;
  readonly look: 'faint' | 'strong' | 'waiting';
}

/** What the badge of an element says («متكامل», «مدني», «مدني لسه»). */
export interface SceneBadge {
  readonly state: 'complete' | 'civil' | 'open';
  /** All of it accepted; false = something waits for review. */
  readonly accepted: boolean;
}

export interface SceneLabel {
  readonly elementId: string;
  readonly at: ProjectXY;
  /** Other places along its route where the text says the same; the nearest first. */
  readonly along: readonly ProjectXY[];
  /** A name beside its symbol («1-4/3», «1-4»); null on a route. */
  readonly title: string | null;
  /** The name the design gave it, when it differs. */
  readonly planTitle: string | null;
  /** Type and digging size, then the cables. */
  readonly above: readonly string[];
  /** «As Built …». */
  readonly below: readonly string[];
  /** «As Plan …». */
  readonly plan: readonly string[];
  /** Lines without a shape of their own (concrete, crossing, ODF…), written by the screen. */
  readonly items: readonly ShownItem[];
  readonly badge: SceneBadge | null;
  readonly waiting: boolean;
  readonly cancelled: 'no' | 'waiting' | 'yes';
}

export interface DrawingScene {
  readonly handles: ReadonlyMap<string, HandleLook>;
  /** Drawn in this order. */
  readonly lines: readonly SceneLine[];
  readonly symbols: readonly SceneSymbol[];
  readonly marks: readonly SceneMark[];
  readonly labels: readonly SceneLabel[];
}

const xy = (p: Point): ProjectXY => [p.x, p.y];

/** How far along its route a text may slide to find room, as parts of the route. */
const SLIDES = [0.125, -0.125, 0.25, -0.25, 0.375, -0.375];

/** Two texts nearer than this on their route stand at one place. */
const SAME_PLACE_M = 0.01;

/** The middle of a route, or the place of a symbol; and the direction there. */
export function anchorOf(geometry: AsBuiltGeometry): { at: ProjectXY; angleRad: number } {
  const line = lineOf(geometry);
  if (line === null) return { at: xy(pointOf(geometry) as Point), angleRad: 0 };
  const middle = pointAtMeasure(line, polylineLength(line) / 2);
  return { at: xy(middle.point), angleRad: middle.angle };
}

export interface SceneOptions {
  /**
   * The original drawing is shown under the scene (the default). False when it cannot be: not
   * prepared yet, not downloaded, or not fitting the elements. Then the scene draws every element
   * itself, as designed, and writes its name, so no part of the network is missing.
   */
  readonly original?: boolean;
}

export function buildDrawingScene(
  source: DrawingStateSource,
  state: DrawingState,
  { original = true }: SceneOptions = {},
): DrawingScene {
  const bases = new Map(source.elements.map((element) => [element.id, element]));
  const handles = new Map<string, HandleLook>();
  const lines: SceneLine[] = [];
  const symbols: SceneSymbol[] = [];
  const marks: SceneMark[] = [];
  const labels: SceneLabel[] = [];

  for (const element of state.elements.values()) {
    const base = bases.get(element.id);
    if (base === undefined) continue;
    const own: SceneColor = { handle: base.handles[0] ?? null, layer: base.layer };
    const label = labelsOf(element, base, state, original);
    labels.push(...label);
    showOriginal(handles, element, base, label.length > 0);

    const line = element.type === 'route' ? lineOf(element.geometry) : null;
    if (line !== null) lines.push(...linesOf(element, line, own, original));
    else symbols.push(...symbolsOf(element, base, own, original));
    marks.push(...marksOf(element, line, state));
  }
  marks.push(...connectorMarks(state));
  const order: Record<SceneLine['role'], number> = {
    plan: 0,
    design: 1,
    cancelled: 2,
    removed: 2,
    strong: 3,
  };
  lines.sort((a, b) => order[a.role] - order[b.role]);
  return { handles, lines, symbols, marks, labels };
}

/** How the original's own entities of the element are shown. */
function showOriginal(
  handles: Map<string, HandleLook>,
  element: ElementDrawing,
  base: DrawingElement,
  written: boolean,
): void {
  // An added element has no entity, and a removed one is not in this file.
  if (base.origin === 'added' || base.removed) return;
  const redrawn =
    element.planGeometry !== null || (element.type === 'ring' && base.type !== 'ring');
  const look: HandleLook = redrawn
    ? 'hidden'
    : element.type !== 'route' && element.strong && element.cancelled !== 'yes'
      ? 'strong'
      : 'faint';
  for (const handle of base.handles) handles.set(handle, look);
  for (const handle of base.textHandles) {
    // One text may stand for two elements: it stays unless every one of them is written anew.
    if (!written) handles.set(handle, 'faint');
    else if (!handles.has(handle)) handles.set(handle, 'hidden');
  }
}

function linesOf(
  element: ElementDrawing,
  line: Polyline,
  own: SceneColor,
  original: boolean,
): SceneLine[] {
  const make = (points: Polyline | null, role: SceneLine['role'], waiting: boolean): SceneLine[] =>
    points === null
      ? []
      : [{ ...own, elementId: element.id, points: points.map(xy), role, waiting }];
  const plan = element.planGeometry === null ? null : lineOf(element.planGeometry);
  const out = make(plan, 'plan', false);
  if (element.cancelled !== 'no') {
    return [...out, ...make(line, 'cancelled', element.cancelled === 'waiting')];
  }
  if (element.removed) out.push(...make(line, 'removed', false));
  else if (element.added || element.planGeometry !== null || !original) {
    out.push(...make(line, 'design', element.waiting));
  }
  for (const span of element.strongSpans) {
    out.push(...make(subLine(line, span), 'strong', span.waiting));
  }
  return out;
}

function symbolsOf(
  element: ElementDrawing,
  base: DrawingElement,
  own: SceneColor,
  original: boolean,
): SceneSymbol[] {
  const at = pointOf(element.geometry);
  if (at === null) return [];
  const made = { ...own, elementId: element.id, type: element.type };
  const plan = element.planGeometry === null ? null : pointOf(element.planGeometry);
  const out: SceneSymbol[] =
    plan === null ? [] : [{ ...made, type: base.type, at: xy(plan), role: 'plan', waiting: false }];
  // A رينج is its T end, not a symbol.
  const missing =
    !original || base.origin === 'added' || base.removed || element.planGeometry !== null;
  if (missing && element.type !== 'ring') {
    out.push({
      ...made,
      at: xy(at),
      role: element.strong && element.cancelled !== 'yes' ? 'strong' : 'design',
      waiting: element.waiting,
    });
  }
  return out;
}

function marksOf(element: ElementDrawing, line: Polyline | null, state: DrawingState): SceneMark[] {
  const { at, angleRad } = anchorOf(element.geometry);
  const mark = (
    kind: SceneMark['kind'],
    look: SceneMark['look'],
    place: { at: ProjectXY; angleRad: number } = { at, angleRad },
  ): SceneMark => ({ elementId: element.id, kind, look, ...place });
  if (element.cancelled !== 'no') {
    return [mark('cancelled', element.cancelled === 'waiting' ? 'waiting' : 'faint')];
  }
  const out: SceneMark[] = element.removed ? [mark('removed', 'faint')] : [];
  if (element.type === 'ring') {
    out.push(
      mark('ring', element.waiting ? 'waiting' : element.strong ? 'strong' : 'faint', {
        at,
        angleRad: arrivalAngle(element.id, state),
      }),
    );
  }
  if (line !== null) {
    for (const span of element.dugSpans) {
      for (const measure of [span.fromM, span.toM]) {
        const place = pointAtMeasure(line, measure);
        out.push(
          mark('dug_end', span.waiting ? 'waiting' : 'strong', {
            at: xy(place.point),
            angleRad: place.angle,
          }),
        );
      }
    }
  }
  return out;
}

/** The shapes the ways of a drawing are measured on. */
export interface WaysOnShapes {
  readonly network: NetworkPaths;
  readonly elements: ReadonlyMap<string, { readonly geometry: AsBuiltGeometry }>;
}

/** The direction the single has where it reaches its end. */
export function arrivalAngle(endId: string, { network, elements }: WaysOnShapes): number {
  const singleId = network.paths.get(endId)?.singleId;
  const single = singleId == null ? undefined : network.singles.get(singleId);
  const drawn = singleId == null ? undefined : elements.get(singleId);
  const line = drawn === undefined ? null : lineOf(drawn.geometry);
  if (single === undefined || line === null) return 0;
  return pointAtMeasure(line, single.reversed ? 0 : polylineLength(line)).angle;
}

/** Where a single leaves its bundle; null for one that starts elsewhere. */
export function connectorPlace(
  singleId: string,
  { network, elements }: WaysOnShapes,
): { bundleId: string; at: ProjectXY; angleRad: number } | null {
  const origin = network.singles.get(singleId)?.origin;
  if (origin?.kind !== 'bundle') return null;
  const way = network.bundles.get(origin.id);
  const drawn = elements.get(origin.id);
  const line = drawn === undefined ? null : lineOf(drawn.geometry);
  if (way === undefined || line === null) return null;
  const place = pointAtMeasure(line, way.reversed ? way.ownM - origin.atM : origin.atM);
  return { bundleId: origin.id, at: xy(place.point), angleRad: place.angle };
}

/** A dot where each single leaves its bundle, strong once its connector is recorded. */
function connectorMarks(state: DrawingState): SceneMark[] {
  const out: SceneMark[] = [];
  const seen = new Set<string>();
  for (const path of state.paths.values()) {
    const step = path.civil?.steps.find((candidate) => candidate.step === 'CONNECTOR');
    if (step === undefined || seen.has(step.elementId)) continue;
    const place = connectorPlace(step.elementId, state);
    if (place === null) continue;
    seen.add(step.elementId);
    out.push({
      elementId: step.elementId,
      kind: 'connector',
      at: place.at,
      angleRad: place.angleRad,
      look: step.look === 'done' ? 'strong' : step.look === 'waiting' ? 'waiting' : 'faint',
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Labels

function labelsOf(
  element: ElementDrawing,
  base: DrawingElement,
  state: DrawingState,
  original: boolean,
): SceneLabel[] {
  const line = element.type === 'route' ? lineOf(element.geometry) : null;
  const { at } = anchorOf(element.geometry);
  const badge = badgeOf(element, state);
  const common = {
    elementId: element.id,
    waiting: element.waiting,
    cancelled: element.cancelled,
  };
  const none = {
    along: [],
    above: [],
    below: [],
    plan: [],
    items: [],
    title: null,
    planTitle: null,
  };
  if (line === null) {
    const changed =
      element.planCode !== null || element.planGeometry !== null || element.type !== base.type;
    // With nothing recorded the design keeps its own words: only what is new is written.
    const said =
      !original ||
      changed ||
      element.added ||
      element.removed ||
      badge !== null ||
      element.items.length > 0 ||
      element.texts.length > 0 ||
      element.cancelled !== 'no';
    if (!said) return [];
    const [text] = element.texts;
    return [
      {
        ...common,
        at,
        along: [],
        title: element.code,
        planTitle: element.planCode,
        above: text?.above ?? [],
        below: text?.below ?? [],
        plan: text?.plan ?? [],
        items: element.cancelled === 'no' ? element.items : [],
        badge,
      },
    ];
  }
  if (element.cancelled !== 'no' || (element.removed && element.texts.length === 0)) {
    return [{ ...common, ...none, at, badge: null }];
  }
  const place = (atM: number | null): ProjectXY =>
    atM === null ? at : xy(pointAtMeasure(line, atM).point);
  // An item said at the place of a text is a line of it, not a second block beside it.
  const middleM = polylineLength(line) / 2;
  const withText = (item: ShownItem): number =>
    element.texts.findIndex(
      (text) => Math.abs((text.atM ?? middleM) - (item.atM ?? middleM)) < SAME_PLACE_M,
    );
  const texts = element.texts.map((text, index): SceneLabel => ({
    ...common,
    ...none,
    at: place(text.atM),
    // A route with parts of its own digging says each part at its place.
    along:
      element.texts.length > 1
        ? []
        : SLIDES.map((part) => (text.atM ?? middleM) + part * 2 * middleM)
            .filter((atM) => atM > 0 && atM < 2 * middleM)
            .map(place),
    above: text.above,
    below: text.below,
    plan: text.plan,
    items: element.items.filter((item) => withText(item) === index),
    // Once, with the total of the route.
    badge: index === element.texts.length - 1 ? badge : null,
  }));
  const items = element.items
    .filter((item) => withText(item) === -1)
    .map((item): SceneLabel => ({
      ...common,
      ...none,
      at: place(item.atM),
      items: [item],
      badge: null,
    }));
  return [...texts, ...items];
}

/**
 * A way is told on its box, a cabinet by its own work, a General's element by the ticks. Nothing is
 * said of an element until something of it is recorded.
 */
function badgeOf(element: ElementDrawing, state: DrawingState): SceneBadge | null {
  if (element.cancelled !== 'no' || element.removed) return null;
  const path = state.paths.get(element.id);
  const civil = path === undefined ? element.civil : path.civil;
  const installation = path === undefined ? element.installation : path.installation;
  if (civil === null && installation === null) return null;
  const single = path?.singleId;
  const started = [element.id, ...(single == null ? [] : [single])].some(
    (id) => state.work.of(id).length > 0,
  );
  const last = lastFinished(civil, installation);
  if (last !== null) return last;
  if (!started) return null;
  const steps = [...(civil?.steps ?? []), ...(installation?.steps ?? [])];
  // «بانتظار المراجعة» only when something recorded does wait, not because work is left.
  return { state: 'open', accepted: !steps.some((step) => step.look === 'waiting') };
}

function lastFinished(
  civil: ShownStage | null,
  installation: ShownStage | null,
): SceneBadge | null {
  if (installation !== null && installation.finished) {
    return { state: 'complete', accepted: installation.accepted && (civil?.accepted ?? true) };
  }
  if (civil === null || !civil.finished) return null;
  // A رينج and a route with nothing to install are complete with their civil.
  return { state: installation === null ? 'complete' : 'civil', accepted: civil.accepted };
}
