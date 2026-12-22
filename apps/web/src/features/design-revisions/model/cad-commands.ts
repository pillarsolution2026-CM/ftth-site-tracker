import type { DrawingLinetype } from '@ftth/shared';

/**
 * The AutoCAD-like command line of the drawing (ADR-051): command names and aliases, what a typed
 * entry means, AutoCAD colours, line types and line weights. Pure.
 */

export type CommandId =
  // Draw
  | 'line'
  | 'pline'
  | 'circle'
  | 'arc'
  | 'rectang'
  | 'point'
  | 'spline'
  | 'ellipse'
  | 'polygon'
  | 'xline'
  | 'ray'
  | 'divide'
  | 'measure'
  | 'region'
  | 'hatch'
  | 'gradient'
  | 'boundary'
  | 'wipeout'
  | 'helix'
  | 'donut'
  // Modify
  | 'move'
  | 'copy'
  | 'stretch'
  | 'rotate'
  | 'mirror'
  | 'scale'
  | 'trim'
  | 'fillet'
  | 'erase'
  | 'offset'
  | 'join'
  | 'break'
  | 'breakatpoint'
  | 'lengthen'
  | 'reverse'
  | 'arrayrect'
  | 'arraypolar'
  | 'arraypath'
  | 'chamfer'
  | 'overkill'
  | 'draworder'
  // Clipboard (Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+Shift+C)
  | 'copyclip'
  | 'cutclip'
  | 'copybase'
  | 'pasteclip'
  // Annotation
  | 'text'
  | 'textedit'
  | 'dimlinear'
  | 'leader'
  // Layers and properties
  | 'layer'
  | 'matchprop'
  | 'laymcur'
  | 'laymch'
  | 'layoff'
  | 'layiso'
  | 'layuniso'
  | 'layfrz'
  | 'laythw'
  | 'laylck'
  | 'layulk'
  | 'layon'
  | 'layerp'
  | 'laycur'
  | 'copytolayer'
  | 'laymrg'
  | 'laydel'
  | 'laywalk'
  | 'find'
  // Groups and blocks
  | 'group'
  | 'ungroup'
  | 'groupedit'
  | 'pickstyle'
  | 'block'
  | 'insert'
  | 'eattedit'
  // Text panel (Express Tools) and TABLE (ADR-055 part 7)
  | 'tcase'
  | 'torient'
  | 'textfit'
  | 'txt2mtxt'
  | 'tcount'
  | 'tcircle'
  | 'textmask'
  | 'textunmask'
  | 'table'
  // View and undo, typed (round 3, audit 4.1 / 4.2)
  | 'zoom'
  | 'pan'
  | 'regen'
  | 'u'
  | 'undo'
  | 'redo'
  | 'oops'
  // Inquiry (round 3, audit 4.2)
  | 'id'
  | 'dist'
  | 'area'
  | 'list'
  | 'measuregeom'
  // Modify (round 3, audit 4.2)
  | 'extend'
  | 'explode'
  | 'qselect'
  | 'pedit'
  // The owner's own AutoLISP commands (owner 2026-12-22)
  | 'ddfiber'
  | 'civilpath'
  | 'myfillet'
  | 'explodem'
  | 'oa'
  | 'labelmachine'
  | 'mte'
  | 'rpl'
  | 'add'
  | 'tl';

export interface CommandDef {
  /** The AutoCAD command name, as typed and as shown before each prompt. */
  name: string;
  aliases: readonly string[];
}

export const COMMANDS: Readonly<Record<CommandId, CommandDef>> = {
  line: { name: 'LINE', aliases: ['L'] },
  pline: { name: 'PLINE', aliases: ['PL'] },
  circle: { name: 'CIRCLE', aliases: ['C'] },
  arc: { name: 'ARC', aliases: ['A'] },
  rectang: { name: 'RECTANG', aliases: ['REC', 'RECTANGLE'] },
  point: { name: 'POINT', aliases: ['PO'] },
  spline: { name: 'SPLINE', aliases: ['SPL'] },
  ellipse: { name: 'ELLIPSE', aliases: ['EL'] },
  polygon: { name: 'POLYGON', aliases: ['POL'] },
  xline: { name: 'XLINE', aliases: ['XL'] },
  ray: { name: 'RAY', aliases: [] },
  divide: { name: 'DIVIDE', aliases: ['DIV'] },
  measure: { name: 'MEASURE', aliases: ['ME'] },
  region: { name: 'REGION', aliases: ['REG'] },
  hatch: { name: 'HATCH', aliases: ['H', 'BH'] },
  gradient: { name: 'GRADIENT', aliases: ['GD'] },
  boundary: { name: 'BOUNDARY', aliases: ['BO', 'BPOLY'] },
  wipeout: { name: 'WIPEOUT', aliases: [] },
  helix: { name: 'HELIX', aliases: [] },
  donut: { name: 'DONUT', aliases: ['DO', 'DOUGHNUT'] },
  move: { name: 'MOVE', aliases: ['M'] },
  copy: { name: 'COPY', aliases: ['CO', 'CP'] },
  stretch: { name: 'STRETCH', aliases: ['S'] },
  rotate: { name: 'ROTATE', aliases: ['RO'] },
  mirror: { name: 'MIRROR', aliases: ['MI'] },
  scale: { name: 'SCALE', aliases: ['SC'] },
  trim: { name: 'TRIM', aliases: ['TR'] },
  fillet: { name: 'FILLET', aliases: ['F'] },
  erase: { name: 'ERASE', aliases: ['E'] },
  offset: { name: 'OFFSET', aliases: ['O'] },
  join: { name: 'JOIN', aliases: ['J'] },
  break: { name: 'BREAK', aliases: ['BR'] },
  breakatpoint: { name: 'BREAKATPOINT', aliases: [] },
  lengthen: { name: 'LENGTHEN', aliases: ['LEN'] },
  reverse: { name: 'REVERSE', aliases: [] },
  copyclip: { name: 'COPYCLIP', aliases: [] },
  cutclip: { name: 'CUTCLIP', aliases: [] },
  copybase: { name: 'COPYBASE', aliases: [] },
  pasteclip: { name: 'PASTECLIP', aliases: [] },
  arrayrect: { name: 'ARRAYRECT', aliases: ['AR', 'ARRAY'] },
  arraypolar: { name: 'ARRAYPOLAR', aliases: [] },
  arraypath: { name: 'ARRAYPATH', aliases: [] },
  chamfer: { name: 'CHAMFER', aliases: ['CHA'] },
  overkill: { name: 'OVERKILL', aliases: [] },
  draworder: { name: 'DRAWORDER', aliases: ['DR'] },
  text: { name: 'TEXT', aliases: ['T', 'DT', 'DTEXT'] },
  textedit: { name: 'TEXTEDIT', aliases: ['ED', 'DDEDIT'] },
  dimlinear: { name: 'DIMLINEAR', aliases: ['DLI', 'DIMLIN'] },
  leader: { name: 'LEADER', aliases: ['LE', 'LEAD'] },
  layer: { name: 'LAYER', aliases: ['LA'] },
  matchprop: { name: 'MATCHPROP', aliases: ['MA', 'PAINTER'] },
  laymcur: { name: 'LAYMCUR', aliases: [] },
  laymch: { name: 'LAYMCH', aliases: [] },
  layoff: { name: 'LAYOFF', aliases: [] },
  layiso: { name: 'LAYISO', aliases: [] },
  layuniso: { name: 'LAYUNISO', aliases: [] },
  layfrz: { name: 'LAYFRZ', aliases: [] },
  laythw: { name: 'LAYTHW', aliases: [] },
  laylck: { name: 'LAYLCK', aliases: [] },
  layulk: { name: 'LAYULK', aliases: [] },
  layon: { name: 'LAYON', aliases: [] },
  layerp: { name: 'LAYERP', aliases: [] },
  laycur: { name: 'LAYCUR', aliases: [] },
  copytolayer: { name: 'COPYTOLAYER', aliases: [] },
  laymrg: { name: 'LAYMRG', aliases: [] },
  laydel: { name: 'LAYDEL', aliases: [] },
  laywalk: { name: 'LAYWALK', aliases: [] },
  find: { name: 'FIND', aliases: [] },
  group: { name: 'GROUP', aliases: ['G'] },
  ungroup: { name: 'UNGROUP', aliases: [] },
  groupedit: { name: 'GROUPEDIT', aliases: [] },
  pickstyle: { name: 'PICKSTYLE', aliases: [] },
  block: { name: 'BLOCK', aliases: ['B'] },
  insert: { name: 'INSERT', aliases: ['I'] },
  eattedit: { name: 'EATTEDIT', aliases: [] },
  tcase: { name: 'TCASE', aliases: [] },
  torient: { name: 'TORIENT', aliases: [] },
  textfit: { name: 'TEXTFIT', aliases: [] },
  txt2mtxt: { name: 'TXT2MTXT', aliases: [] },
  tcount: { name: 'TCOUNT', aliases: [] },
  tcircle: { name: 'TCIRCLE', aliases: [] },
  textmask: { name: 'TEXTMASK', aliases: [] },
  textunmask: { name: 'TEXTUNMASK', aliases: [] },
  table: { name: 'TABLE', aliases: ['TB'] },
  zoom: { name: 'ZOOM', aliases: ['Z'] },
  pan: { name: 'PAN', aliases: ['P'] },
  regen: { name: 'REGEN', aliases: ['RE'] },
  u: { name: 'U', aliases: [] },
  undo: { name: 'UNDO', aliases: [] },
  redo: { name: 'REDO', aliases: [] },
  oops: { name: 'OOPS', aliases: [] },
  id: { name: 'ID', aliases: [] },
  dist: { name: 'DIST', aliases: ['DI'] },
  area: { name: 'AREA', aliases: ['AA'] },
  list: { name: 'LIST', aliases: ['LI', 'LS'] },
  measuregeom: { name: 'MEASUREGEOM', aliases: ['MEA'] },
  extend: { name: 'EXTEND', aliases: ['EX'] },
  explode: { name: 'EXPLODE', aliases: ['X'] },
  qselect: { name: 'QSELECT', aliases: [] },
  pedit: { name: 'PEDIT', aliases: ['PE'] },
  ddfiber: { name: 'DDFIBER', aliases: [] },
  civilpath: { name: 'CIVILPATH', aliases: [] },
  myfillet: { name: 'MYFILLET', aliases: [] },
  explodem: { name: 'EXPLODEM', aliases: [] },
  oa: { name: 'OA', aliases: [] },
  labelmachine: { name: 'LABELMACHINE', aliases: [] },
  mte: { name: 'MTE', aliases: [] },
  rpl: { name: 'RPL', aliases: [] },
  add: { name: 'ADD', aliases: [] },
  tl: { name: 'TL', aliases: [] },
};

/** Commands that may run inside another one, typed with an apostrophe (`'ZOOM`, AutoCAD). */
export const TRANSPARENT: ReadonlySet<CommandId> = new Set<CommandId>([
  'zoom',
  'pan',
  'dist',
  'id',
]);

const BY_NAME: ReadonlyMap<string, CommandId> = new Map(
  (Object.entries(COMMANDS) as [CommandId, CommandDef][]).flatMap(([id, def]) =>
    [def.name, ...def.aliases].map((name) => [name, id] as const),
  ),
);

/** The command a typed word names (AutoCAD's `_`, `.` and `'` prefixes allowed), or null. */
export function lookupCommand(typed: string): CommandId | null {
  const word = typed
    .trim()
    .toUpperCase()
    .replace(/^[_.']+/, '');
  return BY_NAME.get(word) ?? null;
}

/** One line of AutoCAD's AutoComplete list above the command line. */
export interface CommandSuggestion {
  id: CommandId;
  /** As AutoCAD lists it: the name, or «ALIAS (NAME)» when an alias matched. */
  label: string;
  /** Matched in the middle of the word (AutoCAD's mid-string search), after the prefix matches. */
  mid: boolean;
}

const MAX_SUGGESTIONS = 12;

/**
 * AutoCAD's AutoComplete (item 33): the exact name or alias first, then the names that start with
 * the text (alphabetical), the aliases that start with it, then the names that contain it.
 * Each command once.
 */
export function suggestCommands(typed: string): CommandSuggestion[] {
  const word = typed
    .trim()
    .toUpperCase()
    .replace(/^[_.']+/, '');
  if (!/^[A-Z0-9]+$/.test(word) || !/[A-Z]/.test(word)) return [];
  const out: CommandSuggestion[] = [];
  const seen = new Set<CommandId>();
  const push = (id: CommandId, label: string, mid: boolean) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, label, mid });
  };
  const entries = (Object.entries(COMMANDS) as [CommandId, CommandDef][]).sort((a, b) =>
    a[1].name.localeCompare(b[1].name),
  );
  const exact = BY_NAME.get(word);
  if (exact) {
    const def = COMMANDS[exact];
    push(exact, def.name === word ? def.name : `${word} (${def.name})`, false);
  }
  for (const [id, def] of entries) if (def.name.startsWith(word)) push(id, def.name, false);
  const aliases = entries
    .flatMap(([id, def]) => def.aliases.map((alias) => [id, alias, def.name] as const))
    .filter(([, alias]) => alias.startsWith(word))
    .sort((a, b) => a[1].localeCompare(b[1]));
  for (const [id, alias, name] of aliases) push(id, `${alias} (${name})`, false);
  for (const [id, def] of entries) if (def.name.includes(word)) push(id, def.name, true);
  return out.slice(0, MAX_SUGGESTIONS);
}

/** What Enter on the command line starts: the exact command, else the first suggestion. */
export function resolveCommand(typed: string): CommandId | null {
  return lookupCommand(typed) ?? suggestCommands(typed)[0]?.id ?? null;
}

/** Commands that work on objects: picked first (noun-verb) or after the command (verb-noun). */
export const SELECTING: readonly CommandId[] = [
  'move',
  'copy',
  'stretch',
  'rotate',
  'mirror',
  'scale',
  'erase',
  'join',
  'laymch',
  'reverse',
  'arrayrect',
  'arraypolar',
  'arraypath',
  'overkill',
  'draworder',
  'region',
  'explode',
  'list',
  'copyclip',
  'cutclip',
  'copybase',
];

export interface Point {
  x: number;
  y: number;
}

/** What a line typed on the command line means. */
export type Entry =
  | { kind: 'empty' }
  | { kind: 'point'; point: Point }
  | { kind: 'number'; value: number }
  | { kind: 'word'; word: string }
  | { kind: 'bad' };

const NUM = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)`;
const XY = new RegExp(String.raw`^([@#]?)\s*(${NUM})\s*,\s*(${NUM})$`);
const POLAR = new RegExp(String.raw`^([@#]?)\s*(${NUM})\s*<\s*(${NUM})$`);
const NUMBER = new RegExp(`^${NUM}$`);

/**
 * AutoCAD entry: `x,y` (absolute), `@dx,dy` (from the last point), `d<angle` / `@d<angle` (polar,
 * degrees counter-clockwise from the X axis), a number (a distance or value), a word (an option or
 * a command). The decimal mark is the point: the comma separates X and Y.
 */
export function parseEntry(text: string, last: Point | null): Entry {
  const value = text.trim();
  if (value === '') return { kind: 'empty' };
  const xy = XY.exec(value);
  if (xy) {
    const [, mark, sx, sy] = xy;
    const x = Number(sx);
    const y = Number(sy);
    if (mark === '@')
      return last ? { kind: 'point', point: { x: last.x + x, y: last.y + y } } : { kind: 'bad' };
    return { kind: 'point', point: { x, y } };
  }
  const polar = POLAR.exec(value);
  if (polar) {
    const [, mark, sd, sa] = polar;
    const d = Number(sd);
    const a = (Number(sa) * Math.PI) / 180;
    const from = mark === '@' ? last : { x: 0, y: 0 };
    if (!from) return { kind: 'bad' };
    return { kind: 'point', point: { x: from.x + d * Math.cos(a), y: from.y + d * Math.sin(a) } };
  }
  if (NUMBER.test(value)) return { kind: 'number', value: Number(value) };
  // A word: a command or an option (AutoCAD's options may start with a digit, e.g. 3P).
  if (/^[A-Za-z0-9_.-]*[A-Za-z][A-Za-z0-9_.-]*$/.test(value)) {
    return { kind: 'word', word: value.toUpperCase() };
  }
  return { kind: 'bad' };
}

/** AutoCAD's direct distance entry: `distance` from `from` toward the pointer. */
export function towards(from: Point, pointer: Point | null, distance: number): Point {
  const dx = (pointer?.x ?? from.x + 1) - from.x;
  const dy = (pointer?.y ?? from.y) - from.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: from.x + (dx / length) * distance, y: from.y + (dy / length) * distance };
}

/** An option keyword typed for a prompt: its capital letters are the short form (AutoCAD). */
export interface CommandOption {
  word: string;
  key: string;
}

export function matchOption(options: readonly CommandOption[], word: string): string | null {
  const upper = word.toUpperCase();
  // The short form, the whole word, or its first word (`TTR` for «Ttr (tan tan radius)»).
  const hit = options.find(
    (o) =>
      o.key === upper ||
      o.word.toUpperCase() === upper ||
      o.word.split(' ')[0]?.toUpperCase() === upper,
  );
  return hit ? hit.key : null;
}

/**
 * Prompts that are a question or «Enter … option»: AutoCAD writes their options without «or»
 * (`Erase source objects? [Yes/No] <No>:`), unlike «Specify … or [..]».
 */
export const PROMPTS_WITHOUT_OR: ReadonlySet<string> = new Set([
  'polarRotate',
  'pathAlign',
  'chamTrim',
  'mirrorErase',
  'copyMode',
  'filletTrim',
  'offsetErase',
  'offsetLayer',
  'rectAreaBy',
  'layerConfirm',
  'groupOptions',
  'splineMethod',
  'polygonMode',
  'orderOption',
  // Round 3: their text already ends in «or» (AutoCAD's own wording) or is a question.
  'zoomCorner',
  'undoCount',
  'undoEverything',
  'mgOption',
  'peditOption',
  // The owner's LISP commands: their prompts are worded as in his files.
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
]);

/** An angle as AutoCAD prints it in a default (AUPREC 0: whole degrees). */
export const acadAngle = (degrees: number) => String(Math.round(degrees) + 0);

/** A number as AutoCAD prints it (4 decimals). */
export const acadNumber = (value: number) => value.toFixed(4);

// ---------- properties ----------

/** AutoCAD Index Colours 1–7 and two greys; null = ByLayer. */
export const ACI_COLORS: readonly { aci: number; name: string; hex: string }[] = [
  { aci: 1, name: 'Red', hex: '#ff0000' },
  { aci: 2, name: 'Yellow', hex: '#ffff00' },
  { aci: 3, name: 'Green', hex: '#00ff00' },
  { aci: 4, name: 'Cyan', hex: '#00ffff' },
  { aci: 5, name: 'Blue', hex: '#0000ff' },
  { aci: 6, name: 'Magenta', hex: '#ff00ff' },
  { aci: 7, name: 'White', hex: '#ffffff' },
  { aci: 8, name: '8', hex: '#808080' },
  { aci: 9, name: '9', hex: '#c0c0c0' },
];

export const LINETYPES: readonly DrawingLinetype[] = ['continuous', 'dashed', 'dotted', 'center'];
/** AutoCAD's line type names as shown in the drop-down. */
export const LINETYPE_NAMES: Readonly<Record<DrawingLinetype, string>> = {
  continuous: 'Continuous',
  dashed: 'DASHED',
  dotted: 'DOT',
  center: 'CENTER',
};
/** Dash pattern of each line type in screen pixels. */
export const LINETYPE_DASH: Readonly<Record<DrawingLinetype, readonly number[]>> = {
  continuous: [],
  dashed: [12, 6],
  dotted: [2, 5],
  center: [20, 5, 5, 5],
};

/** AutoCAD's standard line weights, millimetres. */
export const LINEWEIGHTS: readonly number[] = [
  0, 0.05, 0.09, 0.13, 0.15, 0.18, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.53, 0.6, 0.7, 0.8, 0.9, 1,
  1.06, 1.2, 1.4, 1.58, 2, 2.11,
];

/** Pixels on screen of a line weight (AutoCAD shows weights at 96 dpi when LWDISPLAY is on). */
export const lineweightPx = (mm: number) => Math.max(1, (mm * 96) / 25.4);
