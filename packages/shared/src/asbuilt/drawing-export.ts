import {
  coversSpan,
  pointAtMeasure,
  polylineLength,
  subLine,
  type NetworkPaths,
  type Point,
  type Polyline,
} from '@ftth/geo';
import type { MappingRule } from '../cad/cad-mapping.schemas.js';
import { cabinetNameKey, type TextRole } from '../cad/text-roles.js';
import type { ProjectXY } from '../common/project-xy.js';
import { FeatureTypeSchema, type FeatureType } from '../design/feature-types.js';
import type { CertificatePart } from '../finance/certificate.schemas.js';
import {
  DRAWING_EXPORT_FORMAT,
  DRAWING_EXPORT_LAYERS,
  DRAWING_EXPORT_TEXT_MAX,
  type DrawingExportModel,
  type ExportLook,
} from './drawing-export.schemas.js';
import { lineOf, pathsOf, pointOf, resolveElements } from './drawing-resolve.js';
import type { ResolvedElement } from './drawing-resolve.js';
import { arrivalAngle, buildDrawingScene, connectorPlace } from './drawing-scene.js';
import type { DrawingElement, DrawingStateSource } from './drawing-state.schemas.js';
import {
  buildDrawingState,
  elementTexts,
  readDrawing,
  type DrawingReading,
  type ElementDrawing,
  type TextBlock,
} from './drawing-state.js';

/**
 * The As-Built as a DXF (ADR-097): the original drawing with the executed work written into it.
 * Two drawings come out of one state: the whole drawing as the screen shows it (As Built with the
 * As Plan, what is not executed faint, what was cancelled marked), and the drawing of a client
 * certificate (only what it takes, with the executed values alone). Accepted work and changes only:
 * a file that leaves the system never shows what is still in review.
 *
 * Latin and digits only: the fonts of a client's drawing may have no Arabic.
 */

const METRE = 'm';
/** A route drawn again only where less than a hand's width of it is missing. */
const WHOLE_GAP_M = 0.1;

const ROUTE_LABEL: readonly TextRole[] = ['bundle_label', 'cable_label'];
const SPARE: readonly TextRole[] = ['bundle_spare', 'cable_spare'];
const BOX_CABLE: readonly TextRole[] = ['box_cable_type', 'box_cable_length'];
/** The texts of a point element, in the order they are read. */
const POINT_TEXTS: readonly TextRole[] = [
  'box_cabinet',
  'box_number',
  ...BOX_CABLE,
  'handhole_number',
  'handhole_type',
];
/** Put in place by the installation: a civil certificate shows them as not there yet. */
const INSTALLED_POINTS: readonly FeatureType[] = ['box', 'cabinet', 'joint'];

type Draft = {
  -readonly [K in keyof DrawingExportModel]: DrawingExportModel[K];
};

const xy = (p: Point): ProjectXY => [p.x, p.y];

/** What the drawing's texts say in these roles; without roles, all of its texts. */
function textsOf(base: DrawingElement, roles: readonly TextRole[]): string[] {
  if (base.textRoles === undefined) return base.textHandles;
  return roles.flatMap((role) => base.textRoles?.[role] ?? []);
}

/** The layers whose content is the network: elements, their texts, zones and connector marks. */
function networkLayers(mapping: readonly MappingRule[]): { all: string[]; marks: string[] } {
  const all = new Set<string>();
  const marks = new Set<string>();
  for (const rule of mapping) {
    if (rule.source !== 'layer') continue;
    if (rule.target === 'connector_mark') marks.add(rule.layer);
    if (
      FeatureTypeSchema.safeParse(rule.target).success ||
      ['label', 'zone', 'connector_mark'].includes(rule.target)
    ) {
      all.add(rule.layer);
    }
  }
  return { all: [...all], marks: [...marks] };
}

/** One drawing being written: who took which text, and what new elements are drawn like. */
class Writer {
  readonly out: Draft;
  private readonly taken = new Set<string>();
  private readonly siblings = new Map<string, DrawingElement>();
  private readonly samples = new Map<TextRole, string>();
  readonly markLayer: string | null;

  constructor(
    source: DrawingStateSource,
    mapping: readonly MappingRule[],
    kind: DrawingExportModel['kind'],
  ) {
    const layers = networkLayers(mapping);
    this.markLayer = layers.marks[0] ?? null;
    this.out = {
      format: DRAWING_EXPORT_FORMAT,
      kind,
      crsEpsg: source.crsEpsg,
      clearLayers: kind === 'certificate' ? layers.all : [],
      keep: [],
      remove: [],
      faint: [],
      counts: [],
      lines: [],
      symbols: [],
      marks: [],
      texts: [],
      stats: { designFeatures: 0, editedFeatures: 0, addedFeatures: 0 },
    };
    for (const base of source.elements) {
      if (!inFile(base) || base.handles.length === 0) continue;
      const key = `${base.layer}|${base.type}`;
      if (!this.siblings.has(key)) this.siblings.set(key, base);
      for (const [role, handles] of Object.entries(base.textRoles ?? {})) {
        const [first] = handles;
        if (first !== undefined && !this.samples.has(role as TextRole)) {
          this.samples.set(role as TextRole, first);
        }
      }
    }
  }

  /** The entity its colour and width come from: its own, else one like it on the same layer. */
  like(base: DrawingElement): string | null {
    const from = inFile(base) ? base : this.siblings.get(`${base.layer}|${base.type}`);
    return from?.handles[0] ?? null;
  }

  line(base: DrawingElement, points: Polyline | null, look: ExportLook): void {
    if (points === null || points.length < 2) return;
    this.out.lines.push({
      elementId: base.id,
      layer: layerFor(base.layer, look),
      like: this.like(base),
      points: points.map(xy),
      look,
    });
  }

  symbol(base: DrawingElement, at: Point, look: ExportLook): void {
    const from = inFile(base) ? base : this.siblings.get(`${base.layer}|${base.type}`);
    const place = from === undefined ? null : pointOf(from.geometry);
    this.out.symbols.push({
      elementId: base.id,
      type: base.type,
      layer: layerFor(base.layer, look),
      copyOf:
        from === undefined || place === null || from.handles.length === 0
          ? null
          : { handles: from.handles, at: xy(place) },
      at: xy(at),
      look,
    });
  }

  /** Written in the place of `replaces`, or at `at` in the style of the drawing's own texts. */
  text(
    base: DrawingElement,
    lines: readonly string[],
    place: {
      replaces: readonly string[];
      at: ProjectXY;
      angleRad: number;
      beside: boolean;
      look: ExportLook;
    },
  ): void {
    // One text may stand for two elements: the first one written takes its place.
    const replaces = place.replaces.filter((handle) => !this.taken.has(handle));
    if (lines.length === 0) return;
    for (const handle of replaces) this.taken.add(handle);
    this.out.remove.push(...replaces);
    const role: readonly TextRole[] = place.beside ? POINT_TEXTS : ROUTE_LABEL;
    this.out.texts.push({
      elementId: base.id,
      lines: lines.map((line) => line.slice(0, DRAWING_EXPORT_TEXT_MAX)),
      replaces,
      like:
        (inFile(base) ? base.textHandles[0] : undefined) ??
        [...role, ...this.samples.keys()].flatMap((name) => this.samples.get(name) ?? [])[0] ??
        null,
      layer: base.layer,
      at: place.at,
      angleRad: place.angleRad,
      beside: place.beside,
      look: place.look,
    });
  }

  isTaken(handle: string): boolean {
    return this.taken.has(handle);
  }

  finish(): DrawingExportModel {
    const removed = new Set(this.out.remove);
    const keep = new Set(this.out.keep.filter((handle) => !removed.has(handle)));
    return {
      ...this.out,
      keep: [...keep],
      remove: [...removed],
      faint: [...new Set(this.out.faint)].filter((handle) => !removed.has(handle)),
    };
  }
}

/** Whether the element is drawn in the file: not one the supervisor added, nor one it dropped. */
const inFile = (base: DrawingElement): boolean => base.origin === 'design' && !base.removed;

function layerFor(layer: string, look: ExportLook): string {
  if (look === 'plan') return DRAWING_EXPORT_LAYERS.plan;
  if (look === 'cancelled') return DRAWING_EXPORT_LAYERS.cancelled;
  if (look === 'removed') return DRAWING_EXPORT_LAYERS.removed;
  return layer;
}

/** The place and direction of a text on a route. */
function onRoute(line: Polyline, atM: number | null): { at: ProjectXY; angleRad: number } {
  const place = pointAtMeasure(line, atM ?? polylineLength(line) / 2);
  return { at: xy(place.point), angleRad: place.angle };
}

/** The texts of a route: the last one (its totals) in the place of the design's own label. */
function writeRouteTexts(
  writer: Writer,
  base: DrawingElement,
  line: Polyline,
  texts: readonly TextBlock[],
  moved: boolean,
): void {
  texts.forEach((text, index) => {
    const total = index === texts.length - 1;
    const own = total && inFile(base) ? textsOf(base, ROUTE_LABEL) : [];
    // The label of a route that was drawn again elsewhere does not say where the new one goes.
    if (moved) writer.out.remove.push(...own);
    writer.text(base, [...text.above, ...text.below, ...text.plan], {
      replaces: moved ? [] : own,
      ...onRoute(line, text.atM),
      beside: false,
      look: 'strong',
    });
  });
}

// ---------------------------------------------------------------------------------------------
// The whole drawing, as the screen shows it

/** Approved changes and accepted work only. */
function acceptedSource(source: DrawingStateSource): DrawingStateSource {
  return {
    ...source,
    elements: source.elements.filter((base) => !base.pendingAdd),
    pending: [],
    work: source.work.filter((line) => line.status === 'approved' && !line.unsent),
  };
}

export function buildAsBuiltExport(
  whole: DrawingStateSource,
  mapping: readonly MappingRule[],
): DrawingExportModel {
  const source = acceptedSource(whole);
  const state = buildDrawingState(source, { metre: METRE });
  const scene = buildDrawingScene(source, state);
  const writer = new Writer(source, mapping, 'asbuilt');
  const { out } = writer;
  const bases = new Map(source.elements.map((base) => [base.id, base]));
  const labels = new Map(scene.labels.map((label) => [label.elementId, label]));
  const spares = spareTexts(source, state.network);
  const ofBundles = new Set(spares.flatMap((spare) => spare.handles));

  for (const element of state.elements.values()) {
    const base = bases.get(element.id) as DrawingElement;
    if (base.origin === 'added') out.stats.addedFeatures += 1;
    else out.stats.designFeatures += 1;
    if (base.origin === 'design' && isEdited(element, base)) out.stats.editedFeatures += 1;

    const line = element.type === 'route' ? lineOf(element.geometry) : null;
    if (line === null) writePoint(writer, element, base);
    else writeRoute(writer, element, base, line);

    // ---- its texts
    const label = labels.get(element.id);
    const cancelled = element.cancelled !== 'no';
    if (!cancelled && line !== null) {
      writeRouteTexts(writer, base, line, element.texts, element.planGeometry !== null);
    } else if (!cancelled && label !== undefined) {
      const title =
        label.title === null || label.planTitle === null
          ? label.title
          : `${label.title} (As Plan ${label.planTitle})`;
      const own = inFile(base) ? textsOf(base, POINT_TEXTS) : [];
      const moved = element.planGeometry !== null;
      if (moved) out.remove.push(...own);
      writer.text(
        base,
        [...(title === null ? [] : [title]), ...label.above, ...label.below, ...label.plan],
        { replaces: moved ? [] : own, at: label.at, angleRad: 0, beside: true, look: 'strong' },
      );
    }
    if (inFile(base) && (!element.strong || cancelled)) {
      out.faint.push(
        ...base.textHandles.filter((handle) => !writer.isTaken(handle) && !ofBundles.has(handle)),
      );
    }
  }
  for (const spare of spares) {
    const bundle = state.elements.get(spare.bundleId) as ElementDrawing;
    if (!bundle.strong || bundle.cancelled !== 'no') out.faint.push(...spare.handles);
    if (bundle.cancelled === 'no') writeSpareCount(writer, spare);
  }

  for (const mark of scene.marks) {
    const base = bases.get(mark.elementId) as DrawingElement;
    if (mark.kind === 'connector' && mark.look !== 'strong') continue;
    // The drawing has its own mark for a رينج it was designed with.
    if (mark.kind === 'ring' && base.type === 'ring' && inFile(base) && !movedOf(state, base.id))
      continue;
    const look: ExportLook =
      mark.kind === 'cancelled' || mark.kind === 'removed'
        ? mark.kind
        : mark.look === 'strong'
          ? 'strong'
          : 'faint';
    const single = mark.kind === 'ring' ? singleOf(state.network.paths.get(base.id), bases) : null;
    const from = single ?? base;
    out.marks.push({
      elementId: mark.elementId,
      kind: mark.kind,
      layer: layerFor(
        mark.kind === 'connector' ? (writer.markLayer ?? base.layer) : from.layer,
        look,
      ),
      like: mark.kind === 'connector' && writer.markLayer !== null ? null : writer.like(from),
      at: mark.at,
      angleRad: mark.angleRad,
      look,
    });
  }
  return writer.finish();
}

const movedOf = (state: { elements: ReadonlyMap<string, ElementDrawing> }, id: string): boolean =>
  state.elements.get(id)?.planGeometry != null;

const singleOf = (
  path: { readonly singleId: string | null } | undefined,
  bases: ReadonlyMap<string, DrawingElement>,
): DrawingElement | null => (path?.singleId == null ? null : (bases.get(path.singleId) ?? null));

const isEdited = (element: ElementDrawing, base: DrawingElement): boolean =>
  element.planGeometry !== null ||
  element.planCode !== null ||
  element.planKind !== null ||
  element.planStatus !== null ||
  element.cancelled !== 'no' ||
  element.type !== base.type;

function writeRoute(
  writer: Writer,
  element: ElementDrawing,
  base: DrawingElement,
  line: Polyline,
): void {
  const { out } = writer;
  const plan = element.planGeometry === null ? null : lineOf(element.planGeometry);
  const redrawn = plan !== null || element.cancelled !== 'no';
  const original = inFile(base) && !redrawn;
  if (inFile(base) && redrawn) out.remove.push(...base.handles);
  writer.line(base, plan, 'plan');
  if (element.cancelled !== 'no') {
    writer.line(base, line, 'cancelled');
    return;
  }
  const whole = { fromM: 0, toM: polylineLength(line) };
  const complete = coversSpan(whole, element.strongSpans, WHOLE_GAP_M);
  if (complete && element.strongSpans.length > 0) {
    if (!original) writer.line(base, line, element.removed ? 'removed' : 'strong');
    return;
  }
  if (original) out.faint.push(...base.handles);
  else writer.line(base, line, element.removed ? 'removed' : 'faint');
  for (const span of element.strongSpans) writer.line(base, subLine(line, span), 'strong');
}

function writePoint(writer: Writer, element: ElementDrawing, base: DrawingElement): void {
  const { out } = writer;
  const at = pointOf(element.geometry) as Point;
  const plan = element.planGeometry === null ? null : pointOf(element.planGeometry);
  const cancelled = element.cancelled !== 'no';
  const look: ExportLook = cancelled ? 'cancelled' : element.strong ? 'strong' : 'faint';
  const becameRing = element.type === 'ring' && base.type !== 'ring';
  if (plan !== null) writer.symbol(base, plan, 'plan');
  if (inFile(base) && plan === null && !becameRing) {
    if (look !== 'strong') out.faint.push(...base.handles);
    return;
  }
  if (inFile(base)) out.remove.push(...base.handles);
  // A رينج is its T end, not a symbol.
  if (element.type !== 'ring') writer.symbol(base, at, element.removed ? 'removed' : look);
}

// ---------------------------------------------------------------------------------------------
// The drawing of a client certificate

export interface CertificateDrawingPicks {
  readonly cabinets: readonly { readonly cabinetName: string; readonly part: CertificatePart }[];
  readonly elements: readonly { readonly featureId: string; readonly part: CertificatePart }[];
}

/** null when nothing of the certificate lies on this drawing. */
export function buildCertificateExport(
  source: DrawingStateSource,
  mapping: readonly MappingRule[],
  picks: CertificateDrawingPicks,
): DrawingExportModel | null {
  const reading = readDrawing(source, 'accepted');
  const parts = partsOf(source, reading, picks);
  if (parts.size === 0) return null;
  const writer = new Writer(source, mapping, 'certificate');
  const { out } = writer;
  const ways = { network: reading.net, elements: reading.elements };
  const spares = spareTexts(source, reading.net).filter((spare) => parts.has(spare.bundleId));
  const ofBundles = new Set(spares.flatMap((spare) => spare.handles));

  for (const base of source.elements) {
    const element = reading.elements.get(base.id);
    const part = parts.get(base.id);
    if (element !== undefined && part !== undefined) continue;
    // What is on a layer of the network goes with the layer; a symbol on another layer, by name.
    if (!inFile(base)) continue;
    out.remove.push(...base.handles, ...base.textHandles.filter((text) => !ofBundles.has(text)));
  }
  for (const spare of spares) {
    out.keep.push(...spare.handles);
    writeSpareCount(writer, spare);
  }

  const singles = new Set<string>();
  for (const [id, part] of parts) {
    const element = reading.elements.get(id) as ResolvedElement;
    const { base } = element;
    if (base.origin === 'added') out.stats.addedFeatures += 1;
    else out.stats.designFeatures += 1;
    if (base.origin === 'design' && isChanged(element)) out.stats.editedFeatures += 1;
    if (inFile(base)) out.keep.push(...base.handles, ...base.textHandles);

    const line = element.type === 'route' ? lineOf(element.geometry) : null;
    if (line !== null) {
      if (element.moved || !inFile(base)) {
        out.remove.push(...(inFile(base) ? base.handles : []));
        writer.line(base, line, 'strong');
      }
      continue;
    }
    writeTakenPoint(writer, element, part);
    if (element.type === 'ring' && !(base.type === 'ring' && !element.moved)) {
      const single = singleOf(
        reading.net.paths.get(id),
        new Map(source.elements.map((other) => [other.id, other])),
      );
      out.marks.push({
        elementId: id,
        kind: 'ring',
        layer: (single ?? base).layer,
        like: writer.like(single ?? base),
        at: xy(pointOf(element.geometry) as Point),
        angleRad: arrivalAngle(id, ways),
        look: 'strong',
      });
    }
    const singleId = reading.net.paths.get(id)?.singleId;
    if (singleId != null) singles.add(singleId);
  }

  // A box first: it carries the text of its own single, which the design writes nowhere.
  const written = new Set<string>();
  for (const [id, part] of parts) {
    const element = reading.elements.get(id) as ResolvedElement;
    if (element.type === 'route') continue;
    writeTakenPointTexts(writer, element, part, reading, written);
  }
  for (const [id, part] of parts) {
    const element = reading.elements.get(id) as ResolvedElement;
    const line = element.type === 'route' ? lineOf(element.geometry) : null;
    if (line === null) continue;
    if (!written.has(id)) {
      const texts = elementTexts(element, reading, certificateStyle(part));
      writeRouteTexts(writer, element.base, line, texts, element.moved);
    }
  }

  for (const singleId of singles) {
    const place = connectorPlace(singleId, ways);
    if (place === null) continue;
    const bundle = reading.elements.get(place.bundleId) as ResolvedElement;
    out.marks.push({
      elementId: singleId,
      kind: 'connector',
      layer: writer.markLayer ?? bundle.base.layer,
      like: writer.markLayer === null ? writer.like(bundle.base) : null,
      at: place.at,
      angleRad: place.angleRad,
      look: 'strong',
    });
  }
  return writer.finish();
}

const certificateStyle = (part: CertificatePart) => ({
  metre: METRE,
  certificate: { cables: part !== 'civil' },
});

const isChanged = (element: ResolvedElement): boolean =>
  element.moved ||
  element.type !== element.base.type ||
  element.code !== element.base.code ||
  element.kind !== element.base.kind ||
  element.status !== element.base.status;

/** The live elements the certificate takes on this drawing, each with its part. */
function partsOf(
  source: DrawingStateSource,
  reading: DrawingReading,
  picks: CertificateDrawingPicks,
): Map<string, CertificatePart> {
  const cabinets = new Map(
    picks.cabinets.map((pick) => [cabinetNameKey(pick.cabinetName), pick.part]),
  );
  const elements = new Map(picks.elements.map((pick) => [pick.featureId, pick.part]));
  const out = new Map<string, CertificatePart>();
  for (const element of reading.elements.values()) {
    if (!element.live) continue;
    const part =
      source.drawing.kind === 'secondary'
        ? element.cabinetKey === null
          ? undefined
          : cabinets.get(element.cabinetKey)
        : elements.get(element.id);
    if (part !== undefined) out.set(element.id, part);
  }
  return out;
}

function writeTakenPoint(writer: Writer, element: ResolvedElement, part: CertificatePart): void {
  const { out } = writer;
  const { base } = element;
  const look: ExportLook =
    part === 'civil' && INSTALLED_POINTS.includes(element.type) && element.status !== 'existing'
      ? 'faint'
      : 'strong';
  const becameRing = element.type === 'ring' && base.type !== 'ring';
  if (inFile(base) && !element.moved && !becameRing) {
    if (look === 'faint') out.faint.push(...base.handles);
    return;
  }
  if (inFile(base)) out.remove.push(...base.handles);
  if (element.type !== 'ring') writer.symbol(base, pointOf(element.geometry) as Point, look);
}

/** «1-4/3» → «3»: the design writes the cabinet in a text of its own. */
const lastPart = (code: string): string => code.slice(code.lastIndexOf('/') + 1).trim();

/**
 * A point element: its number in the place of the design's, and in the place of its cable the
 * executed single and cable. Nothing of the As-Plan stays.
 */
function writeTakenPointTexts(
  writer: Writer,
  element: ResolvedElement,
  part: CertificatePart,
  reading: DrawingReading,
  written: Set<string>,
): void {
  const { base, code } = element;
  const { out } = writer;
  const at = xy(pointOf(element.geometry) as Point);
  const style = certificateStyle(part);
  const place = { at, angleRad: 0, beside: true, look: 'strong' as const };
  const own = elementTexts(element, reading, style).flatMap((text) => [...text.above]);
  const singleId = reading.net.paths.get(element.id)?.singleId;
  const single = singleId == null ? undefined : reading.elements.get(singleId);
  const below: string[] = [];
  if (single !== undefined && !written.has(single.id) && !hasLabel(single.base)) {
    const [text] = elementTexts(single, reading, style);
    if (text !== undefined) {
      below.push(...text.above);
      written.add(single.id);
    }
  }
  below.push(...own);

  const isEnd = element.type === 'box' || element.type === 'ring';
  const fresh = !inFile(base) || element.moved;
  const roles = base.textRoles !== undefined;
  if (fresh || !roles) {
    // Without roles nothing says which text is the number: all of them are written again.
    const said = code !== null && (fresh || below.length > 0 || code !== base.code);
    if (!said && !(isEnd && below.length > 0)) return;
    if (inFile(base)) out.remove.push(...base.textHandles);
    writer.text(base, [...(code === null ? [] : [code]), ...below], {
      ...place,
      replaces: fresh ? [] : base.textHandles,
    });
    return;
  }
  const number = textsOf(base, [element.base.type === 'hhi' ? 'handhole_number' : 'box_number']);
  if (code !== null && code !== base.code) {
    const alone = textsOf(base, ['box_cabinet']).length > 0;
    writer.text(base, [alone ? lastPart(code) : code], { ...place, replaces: number });
  }
  if (element.kind !== null && element.kind !== base.kind) {
    const kind = textsOf(base, ['handhole_type']);
    if (kind.length > 0) writer.text(base, [element.kind], { ...place, replaces: kind });
  }
  if (!isEnd) {
    writer.text(base, below, { ...place, replaces: [] });
    return;
  }
  const cable = textsOf(base, BOX_CABLE);
  out.remove.push(...cable);
  writer.text(base, below, { ...place, replaces: cable });
}

const hasLabel = (base: DrawingElement): boolean =>
  inFile(base) && textsOf(base, ROUTE_LABEL).length > 0;

/** «SP5(7/3.5)»: the spare singles of one bundle, wherever its text stands. */
interface SpareText {
  readonly bundleId: string;
  readonly handles: readonly string[];
  readonly was: number;
  readonly now: number;
}

/**
 * The text stands at the end of the bundle, so the reading of the drawing hangs it on the last
 * single there more often than on the bundle: it is the bundle's either way.
 *
 * What was written changes by the boxes and رينج that came or went, and by nothing else: a single
 * the drawing does not join to its bundle never changes a text no one touched.
 */
function spareTexts(source: DrawingStateSource, net: NetworkPaths): SpareText[] {
  const design = pathsOf(
    source,
    resolveElements(
      {
        ...source,
        elements: source.elements.filter((base) => base.origin === 'design'),
        approved: [],
        pending: [],
        numbers: [],
      },
      'accepted',
    ),
  );
  const bundleOf = new Map<string, string>();
  for (const { singleId, bundle } of design.paths.values()) {
    if (singleId !== null && bundle !== null) bundleOf.set(singleId, bundle.id);
  }
  // A box moved away from its single still takes its way, until the single is drawn to it.
  const endsOn = (paths: NetworkPaths, id: string): number =>
    [...paths.paths.values()].filter(
      ({ endId, bundle }) => (bundle ?? design.paths.get(endId)?.bundle)?.id === id,
    ).length;

  const texts = new Map<string, { handles: string[]; was: number }>();
  for (const base of source.elements) {
    if (base.spares === null || !inFile(base) || base.textRoles === undefined) continue;
    const bundleId = base.ways === 1 ? bundleOf.get(base.id) : base.id;
    if (bundleId === undefined) continue;
    const text = texts.get(bundleId) ?? { handles: [], was: 0 };
    text.handles.push(...textsOf(base, SPARE));
    text.was += base.spares;
    texts.set(bundleId, text);
  }
  return [...texts].map(([bundleId, { handles, was }]) => ({
    bundleId,
    handles,
    was,
    now: Math.max(0, was + endsOn(design, bundleId) - endsOn(net, bundleId)),
  }));
}

/** Of two texts nothing says which one changed: both stay as they are. */
function writeSpareCount(writer: Writer, { handles, was, now }: SpareText): void {
  const [handle, ...others] = handles;
  if (handle === undefined || others.length > 0 || now === was) return;
  writer.out.counts.push({ handle, was, now });
}
