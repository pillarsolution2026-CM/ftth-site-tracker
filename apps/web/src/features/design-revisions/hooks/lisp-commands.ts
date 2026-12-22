import { angleOf, applyAffine, scaleOf } from '../model/affine';
import { flattenVertices, transformVertices, type BulgeVertex } from '../model/bulge';
import { acadNumber, type CommandId, type CommandOption, type Point } from '../model/cad-commands';
import { editHandle, isTextEntity, roundCoord, type CanvasEdit } from '../model/canvas-edit';
import { drawnBox } from '../model/entity-geometry';
import type { Pt } from '../model/geometry';
import {
  alignFactor,
  alignPlacement,
  asVertices,
  buildMaster,
  civilMerge,
  closestOnPolyline,
  fiberCable,
  filletVertices,
  findLength,
  headMode,
  joinPieces,
  labelLength,
  labelPoint,
  labelText,
  masterParam,
  nearestMaster,
  numberText,
  polylineLength,
  polylinePrimitives,
  replaceLength,
  rtos,
  segmentLength,
  stripS,
  toLocal,
  toWorld,
  type CivilSegment,
  type Frame,
  type HeadMode,
  type LabelDefinition,
  type Master,
} from '../model/lisp-tools';
import { textLength, textState } from '../model/text-tools';
import type { ExtraContext, ExtraRun } from './extra-commands';

/**
 * The owner's own AutoLISP commands as native commands (owner 2026-12-22): DDFIBER, CIVILPATH,
 * MYFILLET, EXPLODEM, OA, LABELMACHINE, MTE, RPL, ADD and TL, with the prompts, options, defaults
 * and remembered values of his LISP files. Their results are corrections over the drawing (the
 * file itself never changes): new cables and routes `add_curve` (with their bulges), fillets
 * `set_curve`, explodes `erase_item` + `add_curve` / `add_text`, aligned and label copies
 * `copy_item` + `rotate_item` of the copy, texts `set_text` / `set_attribute` / `add_text`. Each
 * command's result is one Undo step, as the LISP's undo mark.
 */

export const LISP_COMMANDS: ReadonlySet<CommandId> = new Set<CommandId>([
  'ddfiber',
  'civilpath',
  'myfillet',
  'explodem',
  'oa',
  'labelmachine',
  'mte',
  'rpl',
  'add',
  'tl',
]);

export const isLispCommand = (cmd: CommandId) => LISP_COMMANDS.has(cmd);

export type LispStep =
  | 'l_ddfMode'
  | 'l_ddfEndA'
  | 'l_ddfBox'
  | 'l_ddfObj'
  | 'l_ddfHead'
  | 'l_civTol'
  | 'l_civUpm'
  | 'l_filRad'
  | 'l_oaBase'
  | 'l_oaCurve'
  | 'l_oaPlace'
  | 'l_oaRot'
  | 'l_oaOff'
  | 'l_lmMode'
  | 'l_lmPoly'
  | 'l_lmAnchor'
  | 'l_lmHead'
  | 'l_lmRef'
  | 'l_lmAdjust'
  | 'l_lmOffset'
  | 'l_lmRot'
  | 'l_lmStep'
  | 'l_lmStepOff'
  | 'l_lmStepRot'
  | 'l_lmUpdate'
  | 'l_lmAdd'
  | 'l_lm2Def'
  | 'l_lm2Name'
  | 'l_lm2Fiber'
  | 'l_lm2Type'
  | 'l_lm2Size'
  | 'l_lm2Cable'
  | 'l_lm2Base'
  | 'l_lm2End'
  | 'l_mteKey'
  | 'l_mteText'
  | 'l_mteHeight'
  | 'l_mteRot'
  | 'l_mteStyle'
  | 'l_rplText'
  | 'l_addLayer'
  | 'l_addName'
  | 'l_addHeight'
  | 'l_addPattern'
  | 'l_addStart'
  | 'l_addPoint'
  | 'l_addNext';

export type LispPromptKey =
  | 'ddfMode'
  | 'ddfEndA'
  | 'ddfBox'
  | 'ddfObject'
  | 'ddfHead'
  | 'civilTol'
  | 'civilUpm'
  | 'myfilletRadius'
  | 'oaBase'
  | 'oaCurve'
  | 'oaPlace'
  | 'oaRotation'
  | 'oaOffset'
  | 'lmMode'
  | 'lmPoly'
  | 'lmAnchor'
  | 'lmHead'
  | 'lmRef'
  | 'lmAdjust'
  | 'lmOffset'
  | 'lmRotation'
  | 'lmStep'
  | 'lmStepOffset'
  | 'lmStepRotation'
  | 'lmUpdate'
  | 'lmAddValue'
  | 'lm2Define'
  | 'lm2Name'
  | 'lm2Fiber'
  | 'lm2Type'
  | 'lm2Size'
  | 'lm2Cable'
  | 'lm2Base'
  | 'lm2End'
  | 'mteEdit'
  | 'mteText'
  | 'mteHeight'
  | 'mteRotation'
  | 'mteStyle'
  | 'rplText'
  | 'addLayer'
  | 'addLayerName'
  | 'addHeight'
  | 'addPattern'
  | 'addStart'
  | 'addFirst'
  | 'addNext';

/** Steps that wait for an object pick. */
export const LISP_OBJECT_STEPS: readonly string[] = [
  'l_ddfObj',
  'l_oaCurve',
  'l_lmPoly',
  'l_lmRef',
  'l_lm2Def',
  'l_addLayer',
];
/** Steps with a rubber band from the last point. */
export const LISP_TRACKED: readonly string[] = ['l_lm2End', 'l_oaPlace'];
/**
 * Steps where the command line takes free text: names, patterns, new texts, and the live keys of
 * OA and LABELMACHINE (+ - < > typed or pressed).
 */
export const LISP_TEXT_STEPS: readonly string[] = [
  'l_lm2Name',
  'l_lm2Type',
  'l_lm2Cable',
  'l_mteText',
  'l_mteStyle',
  'l_rplText',
  'l_addName',
  'l_addPattern',
  'l_oaPlace',
  'l_lmAdjust',
];
/** Live steps: a single key (+ - < > …) acts at once, as the LISP's grread. */
export const LISP_LIVE_STEPS: readonly string[] = ['l_oaPlace', 'l_lmAdjust'];

/** Prompts whose text has its own wording (no «or» before the options). */
export const LISP_PROMPTS_WITHOUT_OR: readonly string[] = [
  'ddfMode',
  'oaPlace',
  'lmMode',
  'lmHead',
  'lmAdjust',
  'lmStep',
  'lmUpdate',
  'lm2Fiber',
  'mteEdit',
  'addLayer',
];

/** What the LISP keeps in its global variables between runs. */
export interface LispSettings {
  ddfMode: 'Manual' | 'Auto';
  civilTol: number;
  civilUpm: number;
  oaRot: number;
  oaOff: number;
  oaMultiple: boolean;
  addHeight: number;
  addNumber: number;
  labelDefs: LabelDefinition[];
}

export const DEFAULT_LISP_SETTINGS: LispSettings = {
  ddfMode: 'Auto',
  civilTol: 1,
  civilUpm: 1,
  oaRot: 0,
  oaOff: 0,
  oaMultiple: false,
  addHeight: 2.5,
  addNumber: 1,
  labelDefs: [],
};

/** The label layer of LABELMACHINE, the route layer of CIVILPATH, ADD's default layer. */
export const LABEL_LAYER = 'Label Machine - Layer';
export const CIVIL_LAYER = 'Civil Path';
export const ADD_LAYER = 'ADD';

interface BoxKind {
  key: string;
  local: Pt;
}

interface LabelGroup {
  polyline: number;
  mode: HeadMode;
}

/** Per run. */
interface LispData {
  phase?: string;
  /** Picked before the command (PICKFIRST). */
  picked?: number[];
  masters?: number[];
  built?: { master: Master; index: number }[];
  types?: BoxKind[];
  object?: number;
  /** Edits made so far, kept together (one undo step), shown until kept. */
  made?: CanvasEdit[];
  count?: number;
  segs?: CivilSegment[];
  selected?: number;
  radius?: number;
  base?: Point;
  center?: Point;
  box?: { minX: number; minY: number; maxX: number; maxY: number };
  fac?: number;
  curve?: Pt[];
  /** LABELMACHINE Mode 1. */
  layer?: string;
  polyline?: number;
  labels?: number[];
  anchor?: Point;
  headMode?: 'Start' | 'End' | 'Pick';
  refs?: Pt[];
  lines?: number[];
  preview?: number;
  delOriginal?: boolean;
  dist?: number;
  rot?: number;
  step?: number;
  rstep?: number;
  groups?: LabelGroup[];
  /** LABELMACHINE Mode 2: the definition being made. */
  defLayer?: string;
  defName?: string;
  bundle?: number;
  remain?: number;
  fibers?: { count: number; text: string }[];
  label?: string;
  start?: Point;
  /** MTE: the objects (texts, and blocks for their attributes), and the next default. */
  targets?: number[];
  dflt?: string;
  /** ADD. */
  pattern?: string;
  firstRun?: boolean;
}

interface Prompt {
  key: LispPromptKey;
  options: CommandOption[];
  fallback: string | null;
  params?: Record<string, string | number>;
}

const opt = (word: string, key: string): CommandOption => ({ word, key });
const pt = (p: Point): Pt => [p.x, p.y];
const lispData = (r: ExtraRun): LispData => (r.flags.extra as LispData | undefined) ?? {};
const settingsOf = <R extends ExtraRun>(ctx: ExtraContext<R>): LispSettings =>
  ctx.settings.lisp ?? DEFAULT_LISP_SETTINGS;
const setSettings = <R extends ExtraRun>(ctx: ExtraContext<R>, patch: Partial<LispSettings>) =>
  ctx.setSettings({ lisp: { ...settingsOf(ctx), ...patch } });
const go = <R extends ExtraRun>(
  ctx: ExtraContext<R>,
  r: R,
  step: LispStep | 'select',
  patch: LispData = {},
): R => {
  const run = { ...r, step, flags: { ...r.flags, extra: { ...lispData(r), ...patch } } };
  ctx.setRun(run);
  return run;
};
const deg = (rad: number) => (rad * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;
/** rtos with mode 2 and `n` decimals. */
const fixed = (value: number, n: number) => value.toFixed(n);

// ---------- what the drawing shows now ----------

const kindOf = <R extends ExtraRun>(ctx: ExtraContext<R>, index: number) =>
  ctx.scene.view.entities[index]?.kind.toUpperCase() ?? '';
const handleOf = <R extends ExtraRun>(ctx: ExtraContext<R>, index: number) =>
  ctx.scene.view.entities[index]?.handle ?? '';
const POLYLINES = new Set(['LWPOLYLINE', 'POLYLINE']);

/** A polyline's real vertices with bulges, where it is drawn now; null for no curve. */
export function verticesOf<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  index: number,
): { vertices: BulgeVertex[]; closed: boolean } | null {
  const entity = ctx.scene.view.entities[index];
  if (!entity) return null;
  const replaced = ctx.shown.curveOf.get(index);
  const moved = ctx.shown.transformOf.get(index);
  if (replaced) {
    const vs = replaced.vertices
      ? [...replaced.vertices]
      : asVertices(replaced.points.map((p) => [p[0], p[1]] as Pt));
    return { vertices: moved ? transformVertices(vs, moved) : vs, closed: replaced.closed };
  }
  if (entity.vertices && entity.vertices.length >= 2) {
    const vs = entity.vertices.map((v) => ({ x: v.x, y: v.y, bulge: v.bulge }));
    return { vertices: moved ? transformVertices(vs, moved) : vs, closed: entity.closed ?? false };
  }
  const geom = ctx.curveGeom(index);
  return geom ? { vertices: asVertices(geom.points), closed: geom.closed } : null;
}

/** Every drawn path of an entity (a block's shapes too), where it is drawn now. */
function drawnPaths<R extends ExtraRun>(ctx: ExtraContext<R>, index: number): Pt[][] {
  const entity = ctx.scene.view.entities[index];
  if (!entity) return [];
  const replaced = ctx.shown.curveOf.get(index);
  const moved = ctx.shown.transformOf.get(index);
  const place = (x: number, y: number): Pt => {
    const p = moved ? applyAffine(moved, x, y) : { x, y };
    return [p.x, p.y];
  };
  if (replaced) return [replaced.points.map((p) => place(p[0], p[1]))];
  return entity.paths.map((flat) => {
    const out: Pt[] = [];
    for (let i = 0; i + 1 < flat.length; i += 2)
      out.push(place(flat[i] as number, flat[i + 1] as number));
    return out;
  });
}

/** Texts of an entity where they are drawn now: point, height, rotation, content. */
function drawnTexts<R extends ExtraRun>(ctx: ExtraContext<R>, index: number) {
  const entity = ctx.scene.view.entities[index];
  if (!entity) return [];
  const moved = ctx.shown.transformOf.get(index);
  const scale = moved ? scaleOf(moved) : 1;
  const turn = moved ? angleOf(moved) : 0;
  return entity.texts.map((t, i) => {
    const p = moved ? applyAffine(moved, t.x, t.y) : { x: t.x, y: t.y };
    const text =
      i === 0 && entity.kind !== 'INSERT'
        ? (ctx.shown.textOf.get(index) ?? t.text)
        : (ctx.shown.attrOf.get(index)?.get(t.text) ?? t.text);
    return { x: p.x, y: p.y, height: t.height * scale, rotation: t.rotation + turn, text };
  });
}

const boxCenter = (b: { minX: number; minY: number; maxX: number; maxY: number }): Pt => [
  (b.minX + b.maxX) / 2,
  (b.minY + b.maxY) / 2,
];

/** The length vlax-curve measures of a curve (TL). */
function curveLengthOf<R extends ExtraRun>(ctx: ExtraContext<R>, index: number): number {
  const kind = kindOf(ctx, index);
  const entity = ctx.scene.view.entities[index];
  const moved = ctx.shown.transformOf.get(index);
  const scale = moved ? scaleOf(moved) : 1;
  if (!ctx.shown.curveOf.has(index) && entity?.arc && (kind === 'CIRCLE' || kind === 'ARC')) {
    let sweep = entity.arc.end - entity.arc.start;
    while (sweep <= 0) sweep += 360;
    if (kind === 'CIRCLE') sweep = 360;
    return entity.arc.r * scale * rad(sweep);
  }
  if (POLYLINES.has(kind) || ctx.shown.curveOf.has(index)) {
    const v = verticesOf(ctx, index);
    if (v) return polylineLength(v.vertices, v.closed);
  }
  return drawnPaths(ctx, index).reduce((sum, path) => {
    let s = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as Pt;
      const b = path[i] as Pt;
      s += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return sum + s;
  }, 0);
}

/** Whether a layer is in the drawing or was made on the page. */
function layerExists<R extends ExtraRun>(ctx: ExtraContext<R>, name: string): boolean {
  const upper = name.toUpperCase();
  return (
    ctx.scene.view.layers.some((l) => l.name.toUpperCase() === upper) ||
    [...ctx.shown.aliases.keys()].some((k) => k.toUpperCase() === upper)
  );
}

/** The add_layer a command needs first (a layer for drawing only), or nothing. */
const ensureLayer = <R extends ExtraRun>(ctx: ExtraContext<R>, name: string): CanvasEdit[] =>
  layerExists(ctx, name) ? [] : [{ kind: 'add_layer', layer: name, like: null }];

/** A new polyline from vertices with bulges: its path and, with arcs, its real vertices. */
function polylineEdit(
  layer: string,
  vertices: readonly BulgeVertex[],
  closed: boolean,
): CanvasEdit {
  const points = flattenVertices(vertices, closed).map(
    ([x, y]) => [roundCoord(x), roundCoord(y)] as [number, number],
  );
  const arcs = vertices.some((v) => Math.abs(v.bulge) > 1e-9);
  return {
    kind: 'add_curve',
    layer,
    points,
    closed,
    ...(arcs
      ? {
          vertices: vertices.map(
            (v) =>
              [roundCoord(v.x), roundCoord(v.y), roundCoord(v.bulge)] as [number, number, number],
          ),
        }
      : {}),
  };
}

/** The objects of the selection (one per handle) of the given kinds; all kinds when null. */
function picked<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  kinds: ReadonlySet<string> | null,
): number[] {
  const seen = new Set<string>();
  const out: number[] = [];
  for (const index of ctx.selection) {
    const entity = ctx.scene.view.entities[index];
    if (!entity || ctx.shown.erased.has(index) || seen.has(entity.handle)) continue;
    if (kinds && !kinds.has(entity.kind.toUpperCase())) continue;
    seen.add(entity.handle);
    out.push(index);
  }
  return out;
}

// ---------- prompts ----------

export function lispPrompt(r: ExtraRun, s: LispSettings = DEFAULT_LISP_SETTINGS): Prompt | null {
  const d = lispData(r);
  const p = (
    key: LispPromptKey,
    options: CommandOption[] = [],
    fallback: string | null = null,
    params?: Record<string, string | number>,
  ): Prompt => ({ key, options, fallback, ...(params ? { params } : {}) });
  switch (r.step as LispStep) {
    case 'l_ddfMode':
      return p('ddfMode', [opt('Manual', 'M'), opt('Auto', 'A')], s.ddfMode);
    case 'l_ddfEndA':
      return p('ddfEndA');
    case 'l_ddfBox':
      return p('ddfBox');
    case 'l_ddfObj':
      return p('ddfObject', [], null, { n: (d.types?.length ?? 0) + 1 });
    case 'l_ddfHead':
      return p('ddfHead', [], null, { name: boxName(r) });
    case 'l_civTol':
      return p('civilTol', [], fixed(s.civilTol, 3));
    case 'l_civUpm':
      return p('civilUpm', [], fixed(s.civilUpm, 3));
    case 'l_filRad':
      return p('myfilletRadius');
    case 'l_oaBase':
      return p('oaBase', [], 'center');
    case 'l_oaCurve':
      return p('oaCurve', [], 'exit');
    case 'l_oaPlace':
      return p('oaPlace');
    case 'l_oaRot':
      return p('oaRotation', [], acadNumber(deg(s.oaRot)));
    case 'l_oaOff':
      return p('oaOffset', [], rtos((d.fac ?? 1) * s.oaOff));
    case 'l_lmMode':
      return p('lmMode', [opt('Mode1', '1'), opt('Mode2', '2')], 'Mode1');
    case 'l_lmPoly':
      return p('lmPoly');
    case 'l_lmAnchor':
      return p('lmAnchor');
    case 'l_lmHead':
      return p('lmHead', [opt('Start', 'S'), opt('End', 'E'), opt('Pick element', 'P')], 'End');
    case 'l_lmRef':
      return p('lmRef');
    case 'l_lmAdjust':
      return p('lmAdjust', [], null, {
        offset: fixed(d.dist ?? 0, 3),
        rot: fixed(d.rot ?? 0, 1),
      });
    case 'l_lmOffset':
      return p('lmOffset', [], fixed(d.dist ?? 0, 3));
    case 'l_lmRot':
      return p('lmRotation', [], fixed(d.rot ?? 0, 2));
    case 'l_lmStep':
      return p('lmStep', [opt('Offset', 'O'), opt('Rotation', 'R')], 'Offset');
    case 'l_lmStepOff':
      return p('lmStepOffset', [], fixed(d.step ?? 1, 3));
    case 'l_lmStepRot':
      return p('lmStepRotation', [], fixed(d.rstep ?? 5, 2));
    case 'l_lmUpdate':
      return p('lmUpdate', [opt('Yes', 'Y'), opt('No', 'N')], 'No');
    case 'l_lmAdd':
      return p('lmAddValue', [], '0');
    case 'l_lm2Def':
      return p('lm2Define');
    case 'l_lm2Name':
      return p('lm2Name');
    case 'l_lm2Fiber':
      return p('lm2Fiber', [opt('Single', 'S'), opt('Bundles', 'B')], 'No');
    case 'l_lm2Type':
      return p('lm2Type');
    case 'l_lm2Size':
      return p('lm2Size');
    case 'l_lm2Cable':
      return p('lm2Cable', [], null, { remain: d.remain ?? 0 });
    case 'l_lm2Base':
      return p('lm2Base');
    case 'l_lm2End':
      return p('lm2End');
    case 'l_mteKey':
      return p(
        'mteEdit',
        [
          opt('Text', 'T'),
          opt('Height', 'H'),
          opt('Rotation', 'R'),
          opt('Style', 'S'),
          opt('eXit', 'X'),
        ],
        d.dflt ?? 'Text',
      );
    case 'l_mteText':
      return p('mteText');
    case 'l_mteHeight':
      return p('mteHeight');
    case 'l_mteRot':
      return p('mteRotation');
    case 'l_mteStyle':
      return p('mteStyle');
    case 'l_rplText':
      return p('rplText');
    case 'l_addLayer':
      // «Select object, or [Name] to type a layer name»: the option sits inside the wording.
      return p('addLayer', [], ADD_LAYER);
    case 'l_addName':
      return p('addLayerName', [], ADD_LAYER);
    case 'l_addHeight':
      return p('addHeight', [], rtos(s.addHeight));
    case 'l_addPattern':
      return p('addPattern', [], '$');
    case 'l_addStart':
      return p('addStart', [], String(s.addNumber));
    case 'l_addPoint':
      return p('addFirst', [], null, { text: numberText(d.pattern ?? '$', s.addNumber) });
    case 'l_addNext':
      return p('addNext', [], null, { text: numberText(d.pattern ?? '$', s.addNumber) });
  }
  return null;
}

const boxName = (r: ExtraRun) => {
  const d = lispData(r);
  return d.phase ?? '';
};

// ---------- start ----------

const SELECTING: Partial<Record<CommandId, ReadonlySet<string> | null>> = {
  myfillet: POLYLINES,
  explodem: null,
  oa: null,
  mte: new Set(['TEXT', 'MTEXT', 'MULTILEADER', 'MLEADER', 'DIMENSION', 'INSERT']),
  rpl: new Set(['TEXT', 'MTEXT', 'MULTILEADER', 'MLEADER', 'LEADER']),
  tl: new Set(['LINE', 'ARC', 'CIRCLE', 'POLYLINE', 'LWPOLYLINE', 'ELLIPSE', 'SPLINE']),
  civilpath: new Set(['LWPOLYLINE', 'LINE']),
};

export function lispBegin<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  cmd: CommandId,
  fresh: (step: string) => R,
): R | null {
  const s = settingsOf(ctx);
  const start = (step: LispStep | 'select', data: LispData = {}): R => {
    const r = fresh(step);
    const run = { ...r, flags: { ...r.flags, extra: data } };
    ctx.setRun(run);
    return run;
  };
  switch (cmd) {
    case 'ddfiber': {
      ctx.say(ctx.msg('ddfIntro'));
      const masters = picked(ctx, new Set(['LWPOLYLINE']));
      return start('l_ddfMode', masters.length > 0 ? { picked: masters } : {});
    }
    case 'myfillet': {
      const pre = picked(ctx, POLYLINES);
      ctx.setSelection(new Set());
      return start('l_filRad', pre.length > 0 ? { picked: pre } : {});
    }
    case 'labelmachine':
      ctx.setSelection(new Set());
      return start('l_lmMode');
    case 'add':
      ctx.setSelection(new Set());
      return start('l_addLayer');
    case 'rpl':
      ctx.say(ctx.msg('rplIntro'));
      break;
    case 'civilpath':
      ctx.say(ctx.msg('civilSelect'));
      break;
    case 'oa':
      ctx.say(ctx.msg('oaSelect'));
      break;
    case 'mte':
      break;
    default:
      break;
  }
  if (cmd === 'mte' && ctx.handles.length === 0) ctx.say(ctx.msg('mteSelect'));
  const r = fresh('select');
  const kinds = SELECTING[cmd];
  if (ctx.handles.length > 0 && (kinds === undefined || picked(ctx, kinds ?? null).length > 0)) {
    return lispAfterSelect(ctx, r);
  }
  if (cmd === 'mte' && ctx.handles.length > 0) ctx.say(ctx.msg('mteSelect'));
  ctx.setSelection(new Set());
  ctx.setRun(r);
  void s;
  return r;
}

// ---------- after «Select objects:» ----------

export function lispAfterSelect<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): R | null {
  const d = lispData(r);
  switch (r.cmd) {
    case 'ddfiber':
      return ddfAfterSelect(ctx, r);
    case 'civilpath': {
      const lines = picked(ctx, SELECTING.civilpath ?? null);
      if (lines.length === 0) {
        ctx.say(ctx.msg('nothingSelected'));
        ctx.finish();
        return null;
      }
      ctx.say(ctx.msg('civilQ1a'), ctx.msg('civilQ1b'));
      return go(ctx, r, 'l_civTol', { lines, count: lines.length });
    }
    case 'myfillet': {
      const lines = d.picked ?? picked(ctx, POLYLINES);
      myFilletDone(ctx, lines, d.radius ?? 0);
      return null;
    }
    case 'explodem':
      explodeM(ctx, picked(ctx, null));
      return null;
    case 'oa': {
      const objects = picked(ctx, null);
      if (objects.length === 0) {
        ctx.say(ctx.msg('cancelled'));
        ctx.finish();
        return null;
      }
      const box = selectionBox(ctx, objects);
      return go(ctx, r, 'l_oaBase', { targets: objects, box, fac: alignFactor(box) });
    }
    case 'labelmachine':
      return lmAfterSelect(ctx, r);
    case 'mte': {
      const targets = picked(ctx, SELECTING.mte ?? null);
      if (targets.length === 0) {
        ctx.say(ctx.msg('nothingSelected'));
        ctx.finish();
        return null;
      }
      const total = mteTotal(ctx, targets);
      if (total === 0) {
        ctx.say(ctx.msg('mteNoText'));
        ctx.finish();
        return null;
      }
      ctx.say(ctx.msg('mteReady', { count: total }));
      return go(ctx, r, 'l_mteKey', { targets, dflt: 'Text' });
    }
    case 'rpl': {
      const targets = picked(ctx, SELECTING.rpl ?? null);
      if (targets.length === 0) {
        ctx.say(ctx.msg('rplNone'));
        ctx.finish();
        return null;
      }
      return go(ctx, r, 'l_rplText', { targets });
    }
    case 'tl':
      totalLength(ctx, picked(ctx, SELECTING.tl ?? null));
      return null;
  }
  ctx.finish();
  return null;
}

// ---------- entries ----------

export function lispOption<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, key: string): void {
  const s = settingsOf(ctx);
  const d = lispData(r);
  switch (r.step as LispStep) {
    case 'l_ddfMode':
      setSettings(ctx, { ddfMode: key === 'M' ? 'Manual' : 'Auto' });
      ddfMasters(ctx, r);
      return;
    case 'l_lmMode':
      lmMode(ctx, r, key === '2' ? 2 : 1);
      return;
    case 'l_lmHead':
      lmHead(ctx, r, key === 'S' ? 'Start' : key === 'P' ? 'Pick' : 'End');
      return;
    case 'l_lmStep':
      go(ctx, r, key === 'R' ? 'l_lmStepRot' : 'l_lmStepOff');
      return;
    case 'l_lmUpdate':
      if (key === 'Y') lmUpdateAsk(ctx, r);
      else lmKeep(ctx, r, d.made ?? []);
      return;
    case 'l_lm2Fiber':
      if (key === 'S') go(ctx, r, 'l_lm2Type');
      else go(ctx, r, 'l_lm2Size');
      return;
    case 'l_mteKey':
      mteKey(ctx, r, key);
      return;
    case 'l_addLayer':
      if (key === 'N') go(ctx, r, 'l_addName');
      return;
  }
  void s;
  ctx.say(ctx.msg('badKeyword'));
}

/** A typed word that is no option (ADD's layer name: initget 128 takes any input). */
export function lispWord<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, word: string): boolean {
  if (r.step === 'l_addLayer') {
    if (word === 'N' || word === 'NAME') go(ctx, r, 'l_addName');
    else addLayerChosen(ctx, r, word);
    return true;
  }
  if (r.step === 'l_lmMode' && (word === 'MODE1' || word === 'MODE2')) {
    lmMode(ctx, r, word === 'MODE2' ? 2 : 1);
    return true;
  }
  return false;
}

export function lispNumber<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, value: number): void {
  const s = settingsOf(ctx);
  const d = lispData(r);
  switch (r.step as LispStep) {
    case 'l_civTol':
      if (value > 0) setSettings(ctx, { civilTol: value });
      ctx.say(ctx.msg('civilQ2a'), ctx.msg('civilQ2b'));
      go(ctx, r, 'l_civUpm');
      return;
    case 'l_civUpm':
      if (value > 0) setSettings(ctx, { civilUpm: value });
      civilDone(ctx, r, { ...s, civilUpm: value > 0 ? value : s.civilUpm });
      return;
    case 'l_filRad':
      if (value < 0) {
        ctx.say(ctx.msg('badValue'));
        return;
      }
      filletRadius(ctx, r, value);
      return;
    case 'l_oaRot':
      setSettings(ctx, { oaRot: rad(value) });
      go(ctx, r, 'l_oaPlace');
      return;
    case 'l_oaOff':
      setSettings(ctx, { oaOff: value / (d.fac || 1) });
      go(ctx, r, 'l_oaPlace');
      return;
    case 'l_lmMode':
      if (value === 1 || value === 2) lmMode(ctx, r, value);
      else ctx.say(ctx.msg('badKeyword'));
      return;
    case 'l_lmOffset':
      lmSet(ctx, r, { dist: value });
      return;
    case 'l_lmRot':
      lmSet(ctx, r, { rot: value });
      return;
    case 'l_lmStepOff':
      go(ctx, r, 'l_lmAdjust', value > 0 ? { step: value } : {});
      return;
    case 'l_lmStepRot':
      go(ctx, r, 'l_lmAdjust', value > 0 ? { rstep: value } : {});
      return;
    case 'l_lmAdd':
      lmUpdateLengths(ctx, r, value);
      return;
    case 'l_lm2Size':
      if (!Number.isInteger(value)) {
        ctx.say(ctx.msg('wholeNumber'));
        return;
      }
      if (value > 0) go(ctx, r, 'l_lm2Cable', { bundle: value, remain: value, fibers: [] });
      else lm2Save(ctx, r, [], 'lm2BundleNumber');
      return;
    case 'l_mteHeight':
      if (!(value > 0)) {
        ctx.say(ctx.msg('badValue'));
        return;
      }
      mteHeight(ctx, r, value);
      return;
    case 'l_mteRot':
      mteRotation(ctx, r, value);
      return;
    case 'l_addHeight':
      if (value > 0) setSettings(ctx, { addHeight: value });
      go(ctx, r, 'l_addPattern');
      return;
    case 'l_addStart':
      if (!Number.isInteger(value)) {
        ctx.say(ctx.msg('wholeNumber'));
        return;
      }
      setSettings(ctx, { addNumber: value });
      go(ctx, r, 'l_addPoint', { firstRun: false });
      return;
  }
  ctx.say(ctx.msg('badPoint'));
}

export function lispPoint<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, p: Point): void {
  const d = lispData(r);
  switch (r.step as LispStep) {
    case 'l_ddfEndA':
      ddfEndA(ctx, r, p);
      return;
    case 'l_ddfBox':
      ddfManualBox(ctx, r, p);
      return;
    case 'l_ddfHead':
      ddfHead(ctx, r, p);
      return;
    case 'l_oaBase':
      go(ctx, r, 'l_oaCurve', { base: p });
      return;
    case 'l_oaPlace':
      oaPlace(ctx, r, p);
      return;
    case 'l_lmAnchor':
      go(ctx, r, 'l_lmHead', { anchor: p });
      return;
    case 'l_lm2Base':
      go(ctx, r, 'l_lm2End', { start: p });
      return;
    case 'l_lm2End':
      lm2Place(ctx, r, p);
      return;
    case 'l_addPoint':
    case 'l_addNext':
      addPlace(ctx, r, p);
      return;
    case 'l_lmAdjust':
      // A click accepts, as Enter.
      lmAccept(ctx, r);
      return;
  }
  void d;
  ctx.say(ctx.msg('badPoint'));
}

export function lispObject<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  r: R,
  index: number | null,
  at: Point,
): void {
  switch (r.step as LispStep) {
    case 'l_ddfObj':
      ddfObject(ctx, r, index);
      return;
    case 'l_oaCurve':
      oaCurve(ctx, r, index, at);
      return;
    case 'l_lmPoly':
      lmPoly(ctx, r, index);
      return;
    case 'l_lmRef':
      lmRef(ctx, r, index);
      return;
    case 'l_lm2Def':
      lm2Define(ctx, r, index);
      return;
    case 'l_addLayer':
      if (index === null) {
        ctx.say(ctx.msg('nothingThere'));
        return;
      }
      addLayerChosen(ctx, r, ctx.layerNameOf(index));
      return;
  }
}

export function lispText<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, value: string): void {
  const d = lispData(r);
  switch (r.step as LispStep) {
    case 'l_oaPlace':
      oaKey(ctx, r, value);
      return;
    case 'l_lmAdjust':
      lmKey(ctx, r, value);
      return;
    case 'l_lm2Name':
      if (value.trim() === '') {
        ctx.say(ctx.msg('lm2NoName'));
        go(ctx, r, 'l_lm2Def');
      } else go(ctx, r, 'l_lm2Fiber', { defName: value });
      return;
    case 'l_lm2Type':
      lm2Save(ctx, r, value.trim() === '' ? [] : [{ count: 1, text: `${value} SMOF Cable` }]);
      return;
    case 'l_lm2Cable':
      lm2Cable(ctx, r, value);
      return;
    case 'l_mteText':
      mteText(ctx, r, value);
      return;
    case 'l_mteStyle':
      if (value.trim() !== '') ctx.say(ctx.msg('mteNoStyle', { name: value }));
      go(ctx, r, 'l_mteKey', { dflt: 'eXit' });
      return;
    case 'l_rplText':
      rplDone(ctx, d.targets ?? [], value);
      return;
    case 'l_addName':
      addLayerChosen(ctx, r, value.trim() === '' ? ADD_LAYER : value);
      return;
    case 'l_addPattern':
      addPattern(ctx, r, value === '' ? '$' : value);
      return;
  }
}

export function lispEnter<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): void {
  const s = settingsOf(ctx);
  const d = lispData(r);
  switch (r.step as LispStep) {
    case 'l_ddfMode':
      ddfMasters(ctx, r);
      return;
    case 'l_ddfEndA':
      ctx.say(ctx.msg('ddfNoEndA'));
      ctx.finish();
      return;
    case 'l_ddfBox':
      ddfFinish(ctx, r);
      return;
    case 'l_ddfObj':
      if ((d.types?.length ?? 0) === 0) {
        ctx.say(ctx.msg('ddfNeedOne'));
        return;
      }
      ctx.say(ctx.msg('ddfKinds', { count: d.types?.length ?? 0 }), ctx.msg('ddfArea'));
      ctx.setSelection(new Set());
      go(ctx, r, 'select', { phase: 'area' });
      return;
    case 'l_ddfHead':
      ctx.say(ctx.msg('ddfIgnored'));
      ctx.setSelection(new Set());
      go(ctx, r, 'l_ddfObj');
      return;
    case 'l_civTol':
      ctx.say(ctx.msg('civilQ2a'), ctx.msg('civilQ2b'));
      go(ctx, r, 'l_civUpm');
      return;
    case 'l_civUpm':
      civilDone(ctx, r, s);
      return;
    case 'l_filRad':
      ctx.say(ctx.msg('cancelled'));
      ctx.finish();
      return;
    case 'l_oaBase':
      go(ctx, r, 'l_oaCurve', { base: d.box ? toPoint(boxCenter(d.box)) : { x: 0, y: 0 } });
      return;
    case 'l_oaRot':
    case 'l_oaOff':
      go(ctx, r, 'l_oaPlace');
      return;
    case 'l_lmMode':
      lmMode(ctx, r, 1);
      return;
    case 'l_lmHead':
      lmHead(ctx, r, 'End');
      return;
    case 'l_lmOffset':
    case 'l_lmRot':
    case 'l_lmStepOff':
    case 'l_lmStepRot':
      go(ctx, r, 'l_lmAdjust');
      return;
    case 'l_lmStep':
      go(ctx, r, 'l_lmStepOff');
      return;
    case 'l_lmUpdate':
      lmKeep(ctx, r, d.made ?? []);
      return;
    case 'l_lmAdd':
      lmUpdateLengths(ctx, r, 0);
      return;
    case 'l_lm2Def':
      lm2Labels(ctx, r);
      return;
    case 'l_lm2Fiber':
      lm2Save(ctx, r, []);
      return;
    case 'l_lm2Size':
      lm2Save(ctx, r, [], 'lm2BundleNumber');
      return;
    case 'l_lm2Base':
    case 'l_lm2End':
      lm2Labels(ctx, r);
      return;
    case 'l_mteKey':
      mteKey(ctx, r, (d.dflt ?? 'Text') === 'Text' ? 'T' : 'X');
      return;
    case 'l_mteHeight':
      // initget 7: a value is needed.
      ctx.say(ctx.msg('badValue'));
      return;
    case 'l_mteRot':
      go(ctx, r, 'l_mteKey', { dflt: 'eXit' });
      return;
    case 'l_addLayer':
      addLayerChosen(ctx, r, ADD_LAYER);
      return;
    case 'l_addHeight':
      go(ctx, r, 'l_addPattern');
      return;
    case 'l_addStart':
      go(ctx, r, 'l_addPoint', { firstRun: false });
      return;
    case 'l_addPoint':
    case 'l_addNext':
      // Enter = a new numbering pattern.
      go(ctx, r, 'l_addPattern');
      return;
  }
  ctx.finish();
}

/** A key pressed on a live step (OA, LABELMACHINE), as the LISP's grread; true when taken. */
export function lispLiveKey<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, key: string): boolean {
  if (!LISP_LIVE_STEPS.includes(r.step)) return false;
  if (!['+', '=', '-', '_', '<', ',', '>', '.'].includes(key)) return false;
  if (r.step === 'l_oaPlace') oaKey(ctx, r, key);
  else lmKey(ctx, r, key);
  return true;
}

/** What a running command shows before it is kept (cables drawn, label preview). */
export function lispPending(r: ExtraRun): CanvasEdit[] {
  if (!isLispCommand(r.cmd)) return [];
  return lispData(r).made ?? [];
}

/** Esc keeps what the LISP had already made (its *error* ends the undo mark, nothing removed). */
export function lispKeepOnCancel(r: ExtraRun): CanvasEdit[] {
  if (!isLispCommand(r.cmd)) return [];
  const d = lispData(r);
  if (r.cmd === 'ddfiber') return d.made ?? [];
  if (r.cmd === 'labelmachine' && (r.step === 'l_lmUpdate' || r.step === 'l_lmAdd')) {
    return d.made ?? [];
  }
  return [];
}

export function lispSketch(r: ExtraRun, at: Point, s: LispSettings = DEFAULT_LISP_SETTINGS) {
  const d = lispData(r);
  if (r.step === 'l_lm2End' && d.start) return { points: [d.start, at], closed: false };
  if (r.step === 'l_oaPlace' && d.curve && d.box && d.base) {
    const near = closestOnPolyline(asVertices(d.curve), false, pt(at));
    if (!near) return null;
    const place = alignPlacement(near.point, pt(at), d.fac ?? 1, s.oaOff, s.oaRot);
    if (!place) return null;
    const corners: Pt[] = [
      [d.box.minX, d.box.minY],
      [d.box.maxX, d.box.minY],
      [d.box.maxX, d.box.maxY],
      [d.box.minX, d.box.maxY],
    ];
    const c = Math.cos(place.angle);
    const sn = Math.sin(place.angle);
    const base = d.base;
    return {
      points: corners.map(([x, y]) => {
        const dx = x - base.x;
        const dy = y - base.y;
        return { x: place.at[0] + dx * c - dy * sn, y: place.at[1] + dx * sn + dy * c };
      }),
      closed: true,
    };
  }
  return null;
}

const toPoint = (p: Pt): Point => ({ x: p[0], y: p[1] });

function selectionBox<R extends ExtraRun>(ctx: ExtraContext<R>, objects: readonly number[]) {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const index of objects) {
    const b = drawnBox(ctx.scene, ctx.shown, index);
    box.minX = Math.min(box.minX, b.minX);
    box.minY = Math.min(box.minY, b.minY);
    box.maxX = Math.max(box.maxX, b.maxX);
    box.maxY = Math.max(box.maxY, b.maxY);
  }
  return box;
}

// ---------- DDFiber ----------

function ddfMasters<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): void {
  const d = lispData(r);
  if (d.picked && d.picked.length > 0) {
    go(ctx, r, 'l_ddfEndA', { masters: d.picked });
    return;
  }
  ctx.say(ctx.msg('ddfSelectMasters'));
  ctx.setSelection(new Set());
  go(ctx, r, 'select', { phase: 'masters' });
}

function ddfAfterSelect<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): R | null {
  const d = lispData(r);
  if (d.phase === 'area') {
    ddfAuto(ctx, r);
    return null;
  }
  const masters = picked(ctx, new Set(['LWPOLYLINE']));
  if (masters.length === 0) {
    ctx.say(ctx.msg('ddfNoMaster'));
    ctx.finish();
    return null;
  }
  return go(ctx, r, 'l_ddfEndA', { masters, phase: undefined });
}

function ddfEndA<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, p: Point): void {
  const d = lispData(r);
  const built: { master: Master; index: number }[] = [];
  for (const index of d.masters ?? []) {
    const v = verticesOf(ctx, index);
    const master = v ? buildMaster(v.vertices, pt(p)) : null;
    if (master) built.push({ master, index });
  }
  if (built.length === 0) {
    ctx.say(ctx.msg('ddfNoValid'));
    ctx.finish();
    return;
  }
  ctx.say(ctx.msg('ddfLoaded', { count: built.length }));
  ctx.setSelection(new Set());
  if (settingsOf(ctx).ddfMode === 'Manual') go(ctx, r, 'l_ddfBox', { built, made: [], count: 0 });
  else go(ctx, r, 'l_ddfObj', { built, made: [], count: 0, types: [] });
}

/** The cable of one box, with the master's layer and look (DDF:DrawCable's property match). */
function cableEdits<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  master: { master: Master; index: number },
  box: Pt,
): CanvasEdit[] {
  const cable = fiberCable(master.master, box);
  if (!cable) return [];
  const curve = polylineEdit(ctx.layerNameOf(master.index), cable, false);
  const style = ctx.shown.styleOf.get(master.index);
  const color = style?.color ?? ctx.scene.view.entities[master.index]?.color ?? null;
  const linetype = style?.linetype ?? null;
  const lineweight = style?.lineweight ?? null;
  const handle = editHandle(curve);
  // Always sent: the cable keeps the master's look, not the current colour.
  return handle
    ? [curve, { kind: 'set_style', handle, color, linetype, lineweight } as CanvasEdit]
    : [curve];
}

function ddfManualBox<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, p: Point): void {
  const d = lispData(r);
  const built = d.built ?? [];
  const i = nearestMaster(
    built.map((b) => b.master),
    pt(p),
  );
  const master = built[i];
  if (!master) return;
  const edits = cableEdits(ctx, master, pt(p));
  go(ctx, r, 'l_ddfBox', {
    made: [...(d.made ?? []), ...edits],
    count: (d.count ?? 0) + (edits.length > 0 ? 1 : 0),
  });
}

function ddfFinish<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): void {
  const d = lispData(r);
  const made = d.made ?? [];
  // Keep the run's own edit objects: the cables' NEW- handles are theirs.
  ctx.setRun({ ...r, flags: { ...r.flags, extra: { ...d, made: [] } } });
  if (made.length > 0) ctx.add(made);
  ctx.say(ctx.msg('ddfCreated', { count: d.count ?? 0 }));
  ctx.finish();
}

/** DDF:Frame of an object as drawn now; null when it has no usable position. */
function frameOf<R extends ExtraRun>(ctx: ExtraContext<R>, index: number): Frame | null {
  const entity = ctx.scene.view.entities[index];
  if (!entity) return null;
  const kind = entity.kind.toUpperCase();
  const moved = ctx.shown.transformOf.get(index);
  const place = (x: number, y: number): Pt => {
    const q = moved ? applyAffine(moved, x, y) : { x, y };
    return [q.x, q.y];
  };
  const turn = moved ? angleOf(moved) : 0;
  const scale = moved ? scaleOf(moved) : 1;
  if (kind === 'INSERT' && entity.insert) {
    const i = entity.insert;
    return {
      base: place(i.x, i.y),
      rotation: rad(i.rotation + turn),
      scaleX: i.scaleX * scale,
      scaleY: i.scaleY * scale,
    };
  }
  const box = drawnBox(ctx.scene, ctx.shown, index);
  const center = boxCenter(box);
  if (kind === 'TEXT' || kind === 'MTEXT') {
    const t = drawnTexts(ctx, index)[0];
    return { base: center, rotation: rad(t?.rotation ?? 0), scaleX: 1, scaleY: 1 };
  }
  if ((kind === 'CIRCLE' || kind === 'ARC') && entity.arc) {
    return { base: place(entity.arc.x, entity.arc.y), rotation: 0, scaleX: 1, scaleY: 1 };
  }
  if (kind === 'ELLIPSE' && entity.ellipse) {
    return { base: place(entity.ellipse.x, entity.ellipse.y), rotation: 0, scaleX: 1, scaleY: 1 };
  }
  if (kind === 'POINT') {
    const p = drawnPaths(ctx, index)[0]?.[0];
    if (p) return { base: p, rotation: 0, scaleX: 1, scaleY: 1 };
  }
  if (!Number.isFinite(center[0]) || !Number.isFinite(center[1])) return null;
  return { base: center, rotation: 0, scaleX: 1, scaleY: 1 };
}

const TYPE_NAME: Readonly<Record<string, string>> = {
  TEXT: 'Text',
  MTEXT: 'MText',
  CIRCLE: 'Circle',
  ARC: 'Arc',
  ELLIPSE: 'Ellipse',
  POINT: 'Point',
  LINE: 'Line',
  LWPOLYLINE: 'Polyline',
  POLYLINE: 'Polyline',
  HATCH: 'Hatch',
  SPLINE: 'Spline',
};

/** DDF:Key: blocks by name, everything else by object type and layer. */
function boxKey<R extends ExtraRun>(ctx: ExtraContext<R>, index: number): string {
  const entity = ctx.scene.view.entities[index];
  const kind = entity?.kind.toUpperCase() ?? '';
  if (kind === 'INSERT') return `Block "${(entity?.insert?.name ?? '').toUpperCase()}"`;
  const type = TYPE_NAME[kind] ?? kind.charAt(0) + kind.slice(1).toLowerCase();
  return `${type} on layer "${ctx.layerNameOf(index).toUpperCase()}"`;
}

function ddfObject<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, index: number | null): void {
  if (index === null || !ctx.pickable(index)) {
    ctx.say(ctx.msg('ddfMissed'));
    return;
  }
  if (!frameOf(ctx, index)) {
    ctx.say(ctx.msg('ddfUnsupported'));
    return;
  }
  ctx.setSelection(new Set([index]));
  go(ctx, r, 'l_ddfHead', { object: index, phase: boxKey(ctx, index) });
}

function ddfHead<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, p: Point): void {
  const d = lispData(r);
  const index = d.object;
  const frame = index === undefined ? null : frameOf(ctx, index);
  if (index === undefined || !frame) return;
  const key = boxKey(ctx, index);
  const types = [
    ...(d.types ?? []).filter((t) => t.key !== key),
    { key, local: toLocal(frame, pt(p)) },
  ];
  ctx.say(ctx.msg('ddfSaved', { name: key }));
  ctx.setSelection(new Set());
  go(ctx, r, 'l_ddfObj', { types, phase: undefined, object: undefined });
}

function ddfAuto<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): void {
  const d = lispData(r);
  const built = d.built ?? [];
  const masterHandles = new Set(built.map((b) => handleOf(ctx, b.index)));
  const items: { master: number; param: number; box: Pt }[] = [];
  let skipped = 0;
  const area = picked(ctx, null);
  if (area.length === 0) {
    ctx.say(ctx.msg('nothingSelected'));
    ddfFinish(ctx, r);
    return;
  }
  for (const index of area) {
    if (masterHandles.has(handleOf(ctx, index))) continue;
    const kind = (d.types ?? []).find((t) => t.key === boxKey(ctx, index));
    const frame = kind ? frameOf(ctx, index) : null;
    if (!kind || !frame) continue;
    const box = toWorld(frame, kind.local);
    const bb = drawnBox(ctx.scene, ctx.shown, index);
    // The last box of a master: the master already ends inside it.
    const isLast = built.some(
      (b) =>
        b.master.end[0] >= bb.minX &&
        b.master.end[0] <= bb.maxX &&
        b.master.end[1] >= bb.minY &&
        b.master.end[1] <= bb.maxY,
    );
    if (isLast) {
      skipped++;
      continue;
    }
    const m = nearestMaster(
      built.map((b) => b.master),
      box,
    );
    const master = built[m];
    if (!master) continue;
    items.push({ master: m, param: masterParam(master.master, box), box });
  }
  const made: CanvasEdit[] = [...(d.made ?? [])];
  let count = d.count ?? 0;
  built.forEach((b, m) => {
    const mine = items.filter((it) => it.master === m).sort((x, y) => x.param - y.param);
    for (const it of mine) {
      const edits = cableEdits(ctx, b, it.box);
      if (edits.length > 0) {
        made.push(...edits);
        count++;
      }
    }
  });
  if (skipped > 0) ctx.say(ctx.msg('ddfSkipped', { count: skipped }));
  ddfFinish(ctx, { ...r, flags: { ...r.flags, extra: { ...d, made, count } } });
}

// ---------- CivilPath ----------

function civilDone<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, s: LispSettings): void {
  const d = lispData(r);
  const tol = s.civilTol;
  const upm = s.civilUpm || 1;
  const segs: CivilSegment[] = [];
  for (const index of d.lines ?? []) {
    const v = verticesOf(ctx, index);
    if (!v) continue;
    const n = v.vertices.length;
    const count = v.closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const a = v.vertices[i] as BulgeVertex;
      const b = v.vertices[(i + 1) % n] as BulgeVertex;
      segs.push({
        p: [a.x, a.y],
        q: [b.x, b.y],
        bulge: kindOf(ctx, index) === 'LINE' ? 0 : a.bulge,
      });
    }
  }
  const result = civilMerge(segs, tol);
  const pieces: BulgeVertex[][] = [
    ...result.lines.map((l) => asVertices(l)),
    ...result.arcs.map((a) => [
      { x: a.p[0], y: a.p[1], bulge: a.bulge },
      { x: a.q[0], y: a.q[1], bulge: 0 },
    ]),
  ];
  const n = pieces.length;
  const routes =
    n > 1 ? joinPieces(pieces, 0.5 * tol) : pieces.map((v) => ({ vertices: v, closed: false }));
  const edits: CanvasEdit[] = [...ensureLayer(ctx, CIVIL_LAYER)];
  for (const route of routes) {
    const curve = polylineEdit(CIVIL_LAYER, route.vertices, route.closed);
    edits.push(curve);
    const handle = editHandle(curve);
    // The layer is forced white (ACI 7); the routes are drawn by layer, white.
    if (handle)
      edits.push({ kind: 'set_style', handle, color: '#ffffff', linetype: null, lineweight: null });
  }
  if (routes.length > 0) ctx.add(edits);
  const total = result.total / upm;
  ctx.say(
    ctx.msg('civilResult'),
    ctx.msg('civilCables', { count: d.count ?? 0 }),
    ctx.msg('civilRaw', { value: fixed(result.raw / upm, 2) }),
    ctx.msg('civilTrench', { value: fixed(total, 2) }),
    ctx.msg('civilOverlap', { value: fixed((result.raw - result.total) / upm, 2) }),
    ctx.msg('civilDrawn', { layer: CIVIL_LAYER, count: n }),
  );
  ctx.alert?.(ctx.msg('civilAlert', { value: fixed(total, 2) }));
  ctx.finish();
}

// ---------- MyFillet ----------

function filletRadius<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, radius: number): void {
  const d = lispData(r);
  if (d.picked && d.picked.length > 0) {
    myFilletDone(ctx, d.picked, radius);
    return;
  }
  ctx.say(ctx.msg('myfilletSelect'));
  go(ctx, r, 'select', { radius });
}

function myFilletDone<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  lines: readonly number[],
  radius: number,
): void {
  if (lines.length === 0) {
    ctx.say(ctx.msg('myfilletNone'));
    ctx.finish();
    return;
  }
  const edits: CanvasEdit[] = [];
  for (const index of lines) {
    const v = verticesOf(ctx, index);
    const handle = handleOf(ctx, index);
    if (!v || !handle) continue;
    const done = filletVertices(v.vertices, v.closed, radius);
    if (done.filleted === 0) continue;
    const points = flattenVertices(done.vertices, v.closed).map(
      ([x, y]) => [roundCoord(x), roundCoord(y)] as [number, number],
    );
    edits.push({
      kind: 'set_curve',
      handle,
      points,
      closed: v.closed,
      vertices: done.vertices.map(
        (p) => [roundCoord(p.x), roundCoord(p.y), roundCoord(p.bulge)] as [number, number, number],
      ),
    });
  }
  if (edits.length > 0) ctx.add(edits);
  ctx.say(ctx.msg('myfilletDone', { count: lines.length }));
  ctx.finish();
}

// ---------- ExplodeM ----------

/** Objects EXPLODE cannot break further (AutoCAD's primitives). */
const PRIMITIVES = new Set([
  'LINE',
  'ARC',
  'CIRCLE',
  'TEXT',
  'POINT',
  'ELLIPSE',
  'SPLINE',
  'XLINE',
  'RAY',
]);

function explodeM<R extends ExtraRun>(ctx: ExtraContext<R>, objects: readonly number[]): void {
  const edits: CanvasEdit[] = [];
  let refused = 0;
  for (const index of objects) {
    const kind = kindOf(ctx, index);
    const handle = handleOf(ctx, index);
    const layer = ctx.layerNameOf(index);
    if (!handle || PRIMITIVES.has(kind)) {
      refused++;
      continue;
    }
    const parts: CanvasEdit[] = [];
    const v = POLYLINES.has(kind) ? verticesOf(ctx, index) : null;
    if (v) {
      for (const part of polylinePrimitives(v.vertices, v.closed)) {
        if (part.kind === 'line') {
          parts.push(polylineEdit(layer, asVertices(part.points), false));
        } else {
          const curve = polylineEdit(
            layer,
            [
              { x: part.a[0], y: part.a[1], bulge: part.bulge },
              { x: part.b[0], y: part.b[1], bulge: 0 },
            ],
            false,
          );
          if (curve.kind === 'add_curve') {
            const { vertices: _v, ...rest } = curve;
            void _v;
            parts.push({
              ...rest,
              arc: {
                x: roundCoord(part.center[0]),
                y: roundCoord(part.center[1]),
                r: roundCoord(part.r),
                start: roundCoord(part.start),
                end: roundCoord(part.end),
              },
            });
          }
        }
      }
    } else {
      // Blocks (nested ones too), MText, dimensions, leaders, hatches: their shapes as the view
      // has them, flattened down to lines and polylines, and their texts as single-line texts.
      for (const path of drawnPaths(ctx, index)) {
        if (path.length >= 2) parts.push(polylineEdit(layer, asVertices(path), false));
      }
      for (const t of drawnTexts(ctx, index)) {
        if (t.text.trim() === '') continue;
        for (const [i, line] of t.text.split(/\\P|\n/).entries()) {
          if (line.trim() === '') continue;
          const add: CanvasEdit = {
            kind: 'add_text',
            layer,
            x: roundCoord(t.x),
            y: roundCoord(t.y - i * t.height * 1.6),
            text: line.trim().slice(0, 255),
            height: t.height > 0 ? roundCoord(t.height) : null,
          };
          parts.push(add);
          const h = editHandle(add);
          if (h && Math.abs(t.rotation) > 1e-9) {
            parts.push({
              kind: 'rotate_item',
              handle: h,
              x: roundCoord(t.x),
              y: roundCoord(t.y),
              angle: roundCoord(t.rotation),
            });
          }
        }
      }
    }
    if (parts.length === 0) {
      refused++;
      continue;
    }
    edits.push({ kind: 'erase_item', handle }, ...parts);
  }
  if (edits.length > 0) ctx.add(edits);
  if (refused > 0) ctx.say(ctx.msg('explodemRefused', { count: refused }));
  ctx.finish();
}

// ---------- OA ----------

function oaCurve<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  r: R,
  index: number | null,
  at: Point,
): void {
  if (index === null) {
    ctx.say(ctx.msg('oaMissed'));
    return;
  }
  const paths = drawnPaths(ctx, index).filter((p) => p.length >= 2);
  if (paths.length === 0 || kindOf(ctx, index) === 'TEXT' || kindOf(ctx, index) === 'MTEXT') {
    ctx.say(ctx.msg('oaInvalid'));
    return;
  }
  // A curve nested in a block: the shape of the block nearest to the pick.
  let curve = paths[0] as Pt[];
  let best = Infinity;
  for (const path of paths) {
    const near = closestOnPolyline(asVertices(path), false, pt(at));
    if (near && near.distance < best) {
      best = near.distance;
      curve = path;
    }
  }
  const v = POLYLINES.has(kindOf(ctx, index)) ? verticesOf(ctx, index) : null;
  if (v && paths.length === 1) {
    curve = flattenVertices(v.vertices, v.closed).map(([x, y]) => [x, y] as Pt);
  }
  go(ctx, r, 'l_oaPlace', { curve });
}

function oaKey<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, typed: string): void {
  const s = settingsOf(ctx);
  const key = typed.trim().toUpperCase();
  switch (key) {
    case '+':
    case '=':
      setSettings(ctx, { oaOff: s.oaOff + 0.1 });
      return;
    case '-':
    case '_':
      setSettings(ctx, { oaOff: s.oaOff - 0.1 });
      return;
    case ',':
    case '<':
      setSettings(ctx, { oaRot: s.oaRot + Math.PI / 4 });
      return;
    case '.':
    case '>':
      setSettings(ctx, { oaRot: s.oaRot - Math.PI / 4 });
      return;
    case 'R':
      go(ctx, r, 'l_oaRot');
      return;
    case 'O':
      go(ctx, r, 'l_oaOff');
      return;
    case 'M': {
      const on = !s.oaMultiple;
      setSettings(ctx, { oaMultiple: on });
      ctx.say(ctx.msg(on ? 'oaMultipleOn' : 'oaMultipleOff'));
      return;
    }
    case '':
    case 'E':
      // Enter, Space, E: done; the set following the cursor is not placed.
      ctx.finish();
      return;
  }
}

function oaPlace<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, p: Point): void {
  const s = settingsOf(ctx);
  const d = lispData(r);
  if (!d.curve || !d.base) return;
  const near = closestOnPolyline(asVertices(d.curve), false, pt(p));
  const place = near ? alignPlacement(near.point, pt(p), d.fac ?? 1, s.oaOff, s.oaRot) : null;
  if (!place) return;
  const dx = place.at[0] - d.base.x;
  const dy = place.at[1] - d.base.y;
  const angle = roundCoord((((deg(place.angle) % 360) + 540) % 360) - 180);
  const edits: CanvasEdit[] = [];
  for (const index of d.targets ?? []) {
    const handle = handleOf(ctx, index);
    if (!handle) continue;
    const copy: CanvasEdit = {
      kind: 'copy_item',
      handle,
      dx: roundCoord(dx),
      dy: roundCoord(dy),
      toLayer: null,
    };
    edits.push(copy);
    const h = editHandle(copy);
    if (h && Math.abs(angle) > 1e-9) {
      edits.push({
        kind: 'rotate_item',
        handle: h,
        x: roundCoord(place.at[0]),
        y: roundCoord(place.at[1]),
        angle,
      });
    }
  }
  if (edits.length > 0) ctx.add(edits);
  if (!s.oaMultiple) ctx.finish();
}

// ---------- LABELMACHINE ----------

function lmMode<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, mode: 1 | 2): void {
  if (mode === 1) {
    go(ctx, r, 'l_lmPoly');
    return;
  }
  ctx.say(ctx.msg('lm2Title'), ctx.msg('lm2Defined', { count: settingsOf(ctx).labelDefs.length }));
  go(ctx, r, 'l_lm2Def', { phase: 'mode2' });
}

function lmPoly<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, index: number | null): void {
  if (index === null) {
    ctx.say(ctx.msg('cancelled'));
    ctx.finish();
    return;
  }
  if (!POLYLINES.has(kindOf(ctx, index))) {
    ctx.say(ctx.msg('lmNotPolyline'));
    return;
  }
  ctx.say(ctx.msg('lmSelectLabels'));
  ctx.setSelection(new Set());
  go(ctx, r, 'select', { layer: ctx.layerNameOf(index), polyline: index, phase: 'labels' });
}

function lmAfterSelect<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): R | null {
  const d = lispData(r);
  if (d.phase === 'cables') return lm2Count(ctx, r);
  const labels = picked(ctx, null);
  if (labels.length === 0) {
    ctx.say(ctx.msg('nothingSelected'));
    ctx.finish();
    return null;
  }
  return go(ctx, r, 'l_lmAnchor', { labels });
}

function lmHead<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  r: R,
  mode: 'Start' | 'End' | 'Pick',
): void {
  if (mode === 'Pick') {
    go(ctx, r, 'l_lmRef', { headMode: 'Pick' });
    return;
  }
  lmStart(ctx, { ...r, flags: { ...r.flags, extra: { ...lispData(r), headMode: mode } } });
}

/** All entities on a layer, by name (any case), not erased. */
function onLayer<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  layer: string,
  kinds: ReadonlySet<string> | null,
) {
  const upper = layer.toUpperCase();
  const out: number[] = [];
  const seen = new Set<string>();
  ctx.scene.view.entities.forEach((entity, index) => {
    if (ctx.shown.erased.has(index) || seen.has(entity.handle)) return;
    if (kinds && !kinds.has(entity.kind.toUpperCase())) return;
    if (ctx.layerNameOf(index).toUpperCase() !== upper) return;
    seen.add(entity.handle);
    out.push(index);
  });
  return out;
}

function lmRef<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, index: number | null): void {
  if (index === null) {
    ctx.say(ctx.msg('cancelled'));
    ctx.finish();
    return;
  }
  const layer = ctx.layerNameOf(index);
  const refs = onLayer(ctx, layer, null).map((i) => boxCenter(drawnBox(ctx.scene, ctx.shown, i)));
  if (refs.length === 0) {
    ctx.say(ctx.msg('lmNoRefs'));
    ctx.finish();
    return;
  }
  ctx.say(ctx.msg('lmRefs', { layer, count: refs.length }));
  lmStart(ctx, { ...r, flags: { ...r.flags, extra: { ...lispData(r), refs } } });
}

/** The head of a polyline: Start / End, or for Pick the end farther from the head elements. */
function headOf<R extends ExtraRun>(ctx: ExtraContext<R>, d: LispData, index: number): HeadMode {
  if (d.headMode !== 'Pick') return d.headMode ?? 'End';
  const v = verticesOf(ctx, index);
  if (!v) return 'End';
  const first = v.vertices[0] as BulgeVertex;
  const last = v.vertices[v.vertices.length - 1] as BulgeVertex;
  return headMode([first.x, first.y], [last.x, last.y], d.refs ?? []);
}

function lmStart<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): void {
  const d = lispData(r);
  const lines = onLayer(ctx, d.layer ?? '', POLYLINES);
  if (lines.length === 0) {
    ctx.say(ctx.msg('lmNoPolylines'));
    ctx.finish();
    return;
  }
  const preview =
    d.polyline !== undefined && lines.includes(d.polyline) ? d.polyline : (lines[0] as number);
  const anchor = d.anchor ?? { x: 0, y: 0 };
  // The original label already sits on a polyline: it is replaced by the copies.
  const delOriginal = lines.some((i) => {
    const v = verticesOf(ctx, i);
    const near = v ? closestOnPolyline(v.vertices, v.closed, pt(anchor)) : null;
    return near !== null && near.distance < 0.01;
  });
  const next = {
    ...r,
    step: 'l_lmAdjust',
    flags: {
      ...r.flags,
      extra: { ...d, lines, preview, delOriginal, dist: 0, rot: 0, step: 1, rstep: 5 },
    },
  } as R;
  ctx.setRun({
    ...next,
    flags: { ...next.flags, extra: { ...lispData(next), made: lmEdits(ctx, next, [preview]) } },
  });
}

/** The label copies on the given polylines at the run's offset and rotation (one group each). */
function lmEdits<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  r: R,
  polylines: readonly number[],
): CanvasEdit[] {
  const d = lispData(r);
  const anchor = d.anchor ?? { x: 0, y: 0 };
  const edits: CanvasEdit[] = [...ensureLayer(ctx, LABEL_LAYER)];
  for (const index of polylines) {
    const v = verticesOf(ctx, index);
    if (!v) continue;
    const mode = headOf(ctx, d, index);
    const tip = labelPoint(v.vertices, v.closed, d.dist ?? 0, mode);
    for (const label of d.labels ?? []) {
      const handle = handleOf(ctx, label);
      if (!handle) continue;
      const copy: CanvasEdit = {
        kind: 'copy_item',
        handle,
        dx: roundCoord(tip[0] - anchor.x),
        dy: roundCoord(tip[1] - anchor.y),
        toLayer: LABEL_LAYER,
      };
      edits.push(copy);
      const h = editHandle(copy);
      if (h && Math.abs(d.rot ?? 0) > 1e-9) {
        edits.push({
          kind: 'rotate_item',
          handle: h,
          x: roundCoord(tip[0]),
          y: roundCoord(tip[1]),
          angle: roundCoord(d.rot ?? 0),
        });
      }
    }
  }
  return edits;
}

/** A new offset / rotation / step: the preview follows. */
function lmSet<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, patch: LispData): void {
  const d = lispData(r);
  const next = { ...r, step: 'l_lmAdjust', flags: { ...r.flags, extra: { ...d, ...patch } } } as R;
  ctx.setRun({
    ...next,
    flags: {
      ...next.flags,
      extra: { ...lispData(next), made: lmEdits(ctx, next, [d.preview ?? -1]) },
    },
  });
}

function lmKey<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, typed: string): void {
  const d = lispData(r);
  const dist = d.dist ?? 0;
  const rot = d.rot ?? 0;
  const key = typed === ' ' ? '' : typed.trim().toUpperCase();
  switch (key) {
    case '+':
    case '=':
      lmSet(ctx, r, { dist: dist + (d.step ?? 1) });
      return;
    case '-':
    case '_':
      lmSet(ctx, r, { dist: dist - (d.step ?? 1) });
      return;
    case '<':
    case ',':
      lmSet(ctx, r, { rot: rot + (d.rstep ?? 5) });
      return;
    case '>':
    case '.':
      lmSet(ctx, r, { rot: rot - (d.rstep ?? 5) });
      return;
    case 'O':
      go(ctx, r, 'l_lmOffset');
      return;
    case 'R':
      go(ctx, r, 'l_lmRot');
      return;
    case 'S':
      go(ctx, r, 'l_lmStep');
      return;
    case '':
    case 'E':
      lmAccept(ctx, r);
      return;
  }
}

/** Accepted: the same offset and rotation on every polyline of the layer, then the length text. */
function lmAccept<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): void {
  const d = lispData(r);
  const preview = d.preview ?? -1;
  const others = (d.lines ?? []).filter((i) => i !== preview);
  const order = [preview, ...others];
  const made = lmEdits(ctx, r, order);
  if (d.delOriginal) {
    for (const label of d.labels ?? []) {
      const handle = handleOf(ctx, label);
      if (handle) made.push({ kind: 'erase_item', handle });
    }
  }
  go(ctx, r, 'l_lmUpdate', {
    made,
    groups: order.map((polyline) => ({ polyline, mode: headOf(ctx, d, polyline) })),
  });
}

/** The texts of the label copies that carry a length (TEXT / MTEXT / MLEADER). */
function lengthCopies<R extends ExtraRun>(ctx: ExtraContext<R>, d: LispData) {
  const texts = new Map<number, string>();
  for (const label of d.labels ?? []) {
    const kind = kindOf(ctx, label);
    if (!['TEXT', 'MTEXT', 'MULTILEADER', 'MLEADER'].includes(kind)) continue;
    const t = textState(ctx.scene, ctx.shown, label);
    if (t && findLength(t.text)) texts.set(label, t.text);
  }
  return texts;
}

function lmUpdateAsk<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): void {
  const d = lispData(r);
  if (lengthCopies(ctx, d).size === 0) {
    ctx.say(ctx.msg('lmNoLength'));
    lmKeep(ctx, r, d.made ?? []);
    return;
  }
  go(ctx, r, 'l_lmAdd');
}

function lmUpdateLengths<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, add: number): void {
  const d = lispData(r);
  const made = [...(d.made ?? [])];
  const texts = lengthCopies(ctx, d);
  const labels = d.labels ?? [];
  const copies = made.filter((e) => e.kind === 'copy_item');
  (d.groups ?? []).forEach((g, gi) => {
    const v = verticesOf(ctx, g.polyline);
    if (!v) return;
    const value = labelLength(polylineLength(v.vertices, v.closed), add);
    labels.forEach((label, li) => {
      const text = texts.get(label);
      const copy = copies[gi * labels.length + li];
      const handle = copy ? editHandle(copy) : undefined;
      const next = text ? replaceLength(text, value) : null;
      if (handle && next && next !== text) made.push({ kind: 'set_text', handle, text: next });
    });
  });
  ctx.say(ctx.msg('lmLengthUpdated', { add: fixed(add, 2) }));
  lmKeep(ctx, r, made);
}

function lmKeep<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, made: CanvasEdit[]): void {
  const d = lispData(r);
  ctx.setRun({ ...r, flags: { ...r.flags, extra: { ...d, made: [] } } });
  if (made.length > 0) ctx.add(made);
  ctx.say(
    ctx.msg('lmDone', {
      layer: d.layer ?? '',
      count: d.groups?.length ?? 0,
      offset: fixed(d.dist ?? 0, 3),
      rot: fixed(d.rot ?? 0, 2),
    }),
  );
  ctx.finish();
}

// ----- Mode 2 -----

function lm2Define<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, index: number | null): void {
  if (index === null) {
    ctx.say(ctx.msg('nothingThere'));
    return;
  }
  if (!POLYLINES.has(kindOf(ctx, index))) {
    ctx.say(ctx.msg('lmNotPolyline'));
    return;
  }
  const layer = ctx.layerNameOf(index);
  ctx.say(ctx.msg('lm2Line', { layer }));
  go(ctx, r, 'l_lm2Name', { defLayer: layer, fibers: [] });
}

function lm2Cable<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, text: string): void {
  const d = lispData(r);
  const remain = d.remain ?? 0;
  if (text === '') {
    lm2Save(ctx, r, d.fibers ?? [], remain > 0 ? 'lm2LeftEmpty' : undefined);
    return;
  }
  const star = text.indexOf('*');
  const n = star > 0 ? Number.parseInt(text.slice(0, star), 10) : Number.NaN;
  if (!(n > 0)) {
    ctx.say(ctx.msg('lm2CableForm'));
    return;
  }
  if (n > remain) {
    ctx.say(ctx.msg('lm2OnlyLeft', { count: remain }));
    return;
  }
  const fibers = [...(d.fibers ?? []), { count: n, text: stripS(text.slice(star + 1)) }];
  const left = remain - n;
  if (left > 0) go(ctx, r, 'l_lm2Cable', { fibers, remain: left });
  else lm2Save(ctx, { ...r, flags: { ...r.flags, extra: { ...d, fibers, remain: 0 } } }, fibers);
}

function lm2Save<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  r: R,
  fibers: { count: number; text: string }[],
  note?: string,
): void {
  const d = lispData(r);
  if (note) ctx.say(ctx.msg(note, { count: d.remain ?? 0 }));
  const layer = (d.defLayer ?? '').toUpperCase();
  const name = d.defName ?? '';
  const defs = [
    ...settingsOf(ctx).labelDefs.filter((x) => x.layer.toUpperCase() !== layer),
    { layer, name, fibers },
  ];
  setSettings(ctx, { labelDefs: defs });
  ctx.say(
    fibers.length > 0
      ? ctx.msg('lm2SavedCables', { name, count: fibers.length })
      : ctx.msg('lm2Saved', { name }),
  );
  go(ctx, r, 'l_lm2Def', { defLayer: undefined, defName: undefined, fibers: [] });
}

function lm2Labels<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): void {
  ctx.say(ctx.msg('lm2SelectCables'));
  ctx.setSelection(new Set());
  go(ctx, r, 'select', { phase: 'cables', label: undefined, start: undefined });
}

function lm2Count<R extends ExtraRun>(ctx: ExtraContext<R>, r: R): R | null {
  const cables = picked(ctx, POLYLINES);
  if (cables.length === 0) {
    ctx.say(ctx.msg('lm2Exited'));
    ctx.finish();
    return null;
  }
  const defs = settingsOf(ctx).labelDefs;
  const counts = new Map<string, number>();
  const unknown: string[] = [];
  for (const index of cables) {
    const layer = ctx.layerNameOf(index);
    const up = layer.toUpperCase();
    if (defs.some((x) => x.layer.toUpperCase() === up)) counts.set(up, (counts.get(up) ?? 0) + 1);
    else if (!unknown.includes(layer)) unknown.push(layer);
  }
  if (unknown.length > 0) ctx.say(ctx.msg('lm2Ignored', { layers: unknown.join('  ') }));
  const text = labelText(defs, counts);
  if (!text) {
    ctx.say(ctx.msg('lm2Nothing'));
    lm2Labels(ctx, r);
    return null;
  }
  ctx.say(ctx.msg('lm2LabelText'), ...text.split('\n'));
  return go(ctx, r, 'l_lm2Base', { label: text });
}

function lm2Place<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, end: Point): void {
  const d = lispData(r);
  if (!d.start || !d.label) return;
  ctx.add([
    ...ensureLayer(ctx, LABEL_LAYER),
    {
      kind: 'add_note',
      note: 'leader',
      layer: LABEL_LAYER,
      points: [
        [roundCoord(d.start.x), roundCoord(d.start.y)],
        [roundCoord(end.x), roundCoord(end.y)],
      ],
      // A leader's text keeps its lines as MText does (\P).
      text: d.label.split('\n').join('\\P').slice(0, 255),
    },
  ]);
  ctx.say(ctx.msg('lm2Placed'));
  lm2Labels(ctx, r);
}

// ---------- MTE ----------

/** The editable texts: each text object, and each attribute value of a block. */
function mteTotal<R extends ExtraRun>(ctx: ExtraContext<R>, targets: readonly number[]): number {
  return targets.reduce(
    (sum, index) => sum + (kindOf(ctx, index) === 'INSERT' ? drawnTexts(ctx, index).length : 1),
    0,
  );
}

function mteKey<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, key: string): void {
  switch (key) {
    case 'T':
      go(ctx, r, 'l_mteText');
      return;
    case 'H':
      go(ctx, r, 'l_mteHeight');
      return;
    case 'R':
      go(ctx, r, 'l_mteRot');
      return;
    case 'S':
      go(ctx, r, 'l_mteStyle');
      return;
    default:
      ctx.finish();
  }
}

function mteText<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, value: string): void {
  const d = lispData(r);
  const targets = d.targets ?? [];
  const total = mteTotal(ctx, targets);
  if (value.trim() === '') {
    ctx.say(ctx.msg('mteEmpty'));
    go(ctx, r, 'l_mteKey', { dflt: 'eXit' });
    return;
  }
  const text = value.slice(0, 255);
  const edits: CanvasEdit[] = [];
  let n = 0;
  for (const index of targets) {
    const handle = handleOf(ctx, index);
    if (kindOf(ctx, index) === 'INSERT') {
      for (const t of drawnTexts(ctx, index)) {
        n++;
        if (t.text !== text) edits.push({ kind: 'set_attribute', handle, from: t.text, to: text });
      }
    } else {
      n++;
      const now = textState(ctx.scene, ctx.shown, index)?.text;
      if (now !== text) edits.push({ kind: 'set_text', handle, text });
    }
  }
  if (edits.length > 0) ctx.add(edits);
  ctx.say(ctx.msg('mteChanged', { what: 'Text', count: n, total }));
  go(ctx, r, 'l_mteKey', { dflt: 'eXit' });
}

/** Height and rotation apply to texts (TEXT / MTEXT) about their own point. */
function mteTexts<R extends ExtraRun>(ctx: ExtraContext<R>, targets: readonly number[]) {
  return targets
    .filter((i) => isTextEntity(ctx.scene, i))
    .map((i) => textState(ctx.scene, ctx.shown, i))
    .filter((t): t is NonNullable<typeof t> => t !== null);
}

function mteHeight<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, height: number): void {
  const d = lispData(r);
  const targets = d.targets ?? [];
  const texts = mteTexts(ctx, targets);
  const edits: CanvasEdit[] = [];
  for (const t of texts) {
    if (t.height > 0 && Math.abs(t.height - height) > 1e-9) {
      edits.push({
        kind: 'scale_item',
        handle: t.handle,
        x: roundCoord(t.x),
        y: roundCoord(t.y),
        factor: height / t.height,
      });
    }
  }
  if (edits.length > 0) ctx.add(edits);
  ctx.say(
    ctx.msg('mteChanged', { what: 'Height', count: texts.length, total: mteTotal(ctx, targets) }),
  );
  go(ctx, r, 'l_mteKey', { dflt: 'eXit' });
}

function mteRotation<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, angle: number): void {
  const d = lispData(r);
  const targets = d.targets ?? [];
  const texts = mteTexts(ctx, targets);
  const edits: CanvasEdit[] = [];
  for (const t of texts) {
    let turn = (angle - t.rotation) % 360;
    if (turn > 180) turn -= 360;
    if (turn < -180) turn += 360;
    if (Math.abs(turn) > 1e-9) {
      edits.push({
        kind: 'rotate_item',
        handle: t.handle,
        x: roundCoord(t.x),
        y: roundCoord(t.y),
        angle: roundCoord(turn),
      });
    }
  }
  if (edits.length > 0) ctx.add(edits);
  ctx.say(
    ctx.msg('mteChanged', { what: 'Rotation', count: texts.length, total: mteTotal(ctx, targets) }),
  );
  go(ctx, r, 'l_mteKey', { dflt: 'eXit' });
}

// ---------- RPL ----------

function rplDone<R extends ExtraRun>(
  ctx: ExtraContext<R>,
  targets: readonly number[],
  value: string,
): void {
  const text = value.slice(0, 255);
  const edits: CanvasEdit[] = [];
  if (text.trim() !== '') {
    for (const index of targets) {
      // A LEADER has no text of its own (its DXF code 1 is missing): nothing changes.
      if (kindOf(ctx, index) === 'LEADER') continue;
      const handle = handleOf(ctx, index);
      if (textState(ctx.scene, ctx.shown, index)?.text !== text)
        edits.push({ kind: 'set_text', handle, text });
    }
  }
  if (edits.length > 0) ctx.add(edits);
  ctx.say(ctx.msg('rplDone', { count: targets.length }));
  ctx.finish();
}

// ---------- ADD ----------

function addLayerChosen<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, layer: string): void {
  const name = layer.trim() === '' ? ADD_LAYER : layer.trim();
  const make = ensureLayer(ctx, name);
  if (make.length > 0) ctx.add(make);
  ctx.say(ctx.msg('addWorking', { layer: name }));
  go(ctx, r, 'l_addHeight', { layer: name, firstRun: true });
}

function addPattern<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, pattern: string): void {
  const d = lispData(r);
  // Starting number: the remembered one the first time, 1 for a new pattern.
  if (d.firstRun === false) setSettings(ctx, { addNumber: 1 });
  go(ctx, r, 'l_addStart', { pattern });
}

function addPlace<R extends ExtraRun>(ctx: ExtraContext<R>, r: R, p: Point): void {
  const s = settingsOf(ctx);
  const d = lispData(r);
  const text = numberText(d.pattern ?? '$', s.addNumber).slice(0, 255);
  const h = s.addHeight;
  // Middle justification: the point is the middle of the text.
  const length = textLength(text, h, null);
  ctx.add([
    {
      kind: 'add_text',
      layer: d.layer ?? ADD_LAYER,
      x: roundCoord(p.x - length / 2),
      y: roundCoord(p.y - h / 2),
      text,
      height: roundCoord(h),
    },
  ]);
  setSettings(ctx, { addNumber: s.addNumber + 1 });
  go(ctx, r, 'l_addNext');
}

// ---------- TL ----------

function totalLength<R extends ExtraRun>(ctx: ExtraContext<R>, objects: readonly number[]): void {
  if (objects.length === 0) {
    ctx.finish();
    return;
  }
  const total = objects.reduce((sum, index) => sum + curveLengthOf(ctx, index), 0);
  const line = ctx.msg('tlTotal', { value: rtos(total) });
  ctx.say(line);
  ctx.alert?.(line);
  ctx.finish();
}

export { segmentLength };
