import {
  boxCode,
  HandholeTypeSchema,
  ItemStatusSchema,
  READING_ATTR_KEY,
  readingOf,
  ZONE_CABINET_ATTR_KEY,
  zoneCabinetOf,
  type AsBuiltGeometry,
  type DrawingElement,
  type DrawingLayer,
  type FeatureType,
} from '@ftth/shared';

type DrawingKind = 'general' | 'secondary';

/** An element as stored: a design feature, or the add edit of a new one. */
export interface StoredElement {
  readonly id: string;
  readonly type: FeatureType;
  readonly origin: DrawingElement['origin'];
  readonly pendingAdd: boolean;
  readonly removed: boolean;
  readonly code: string | null;
  readonly layer: string;
  readonly geometry: AsBuiltGeometry;
  readonly area: DrawingElement['area'];
  readonly lengthM: string | null;
  readonly sourceHandle: string | null;
  readonly textHandles: readonly string[];
  readonly attrs: Readonly<Record<string, unknown>>;
}

const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

/** ADR-097: what the As-Built drawing needs of an element, read from its attrs (ADR-041). */
export function drawingElementOf(stored: StoredElement, drawing: DrawingKind): DrawingElement {
  const { attrs } = stored;
  const reading = readingOf(attrs);
  const route = reading?.of === 'route' ? reading : null;
  const box = reading?.of === 'box' ? reading : null;
  const handhole = reading?.of === 'hhi' ? reading : null;
  const status = ItemStatusSchema.safeParse(attrs.status);
  const own = stored.type === 'cabinet' ? stored.code : (box?.cabinet ?? zoneCabinetOf(attrs));
  const shapes = Array.isArray(attrs.shapes)
    ? attrs.shapes.filter((handle): handle is string => typeof handle === 'string')
    : [];
  return {
    id: stored.id,
    type: stored.type,
    origin: stored.origin,
    pendingAdd: stored.pendingAdd,
    removed: stored.removed,
    code: stored.code,
    layer: stored.layer,
    geometry: stored.geometry,
    area: stored.area,
    lengthM: stored.lengthM,
    status: status.success ? status.data : 'new',
    kind: handhole?.type ?? handhole?.typeText ?? textOf(attrs.kind),
    // A General's elements belong to no cabinet; its cabinets have their own name.
    cabinet: drawing === 'secondary' || stored.type === 'cabinet' ? own : null,
    ways: route?.ways ?? null,
    ductSize: route?.ductSize ?? null,
    writtenLengthM: route?.writtenLengthM ?? null,
    spares:
      route === null || route.spares.length === 0
        ? null
        : route.spares.reduce((sum, spare) => sum + spare.count, 0),
    ...(route === null || route.start === undefined ? {} : { start: route.start }),
    cableCores: route?.cableCores ?? box?.cableCores ?? null,
    cableLengthM: route?.cableLengthM ?? box?.cableLengthM ?? null,
    handles: [
      ...new Set([...(stored.sourceHandle === null ? [] : [stored.sourceHandle]), ...shapes]),
    ],
    textHandles: [
      ...new Set([...stored.textHandles, ...Object.values(reading?.texts ?? {}).flat()]),
    ],
  };
}

export interface NewElement {
  readonly type: FeatureType;
  /** As the supervisor wrote it; null = no name. */
  readonly label: string | null;
  /** The drawing layer it was put on; null from a phone that does not send one. */
  readonly layer: DrawingLayer | null;
  readonly drawing: DrawingKind;
  /** The cabinet of the nearest element that has one (a Secondary). */
  readonly cabinet: string | null;
}

/**
 * ADR-097: a new element as the drawing would have read it, so work is recorded on it like on any
 * other. A box is named «cabinet/number»: «14» beside cabinet 1-4 is 1-4/14, and «1-4/14» says the
 * cabinet itself.
 */
export function newElementData(element: NewElement): {
  code: string | null;
  attrs: Record<string, unknown>;
} {
  const { type, label, layer, drawing } = element;
  const slash = type === 'box' && label !== null ? label.lastIndexOf('/') : -1;
  const written = slash > 0 ? (label as string).slice(0, slash).trim() : null;
  const number = slash >= 0 ? (label as string).slice(slash + 1).trim() : label;
  const cabinet = drawing === 'secondary' ? (written ?? element.cabinet) : null;
  const code = type === 'box' && cabinet !== null && number ? boxCode(cabinet, number) : label;
  const attrs: Record<string, unknown> = {
    ...(layer?.kind == null ? {} : { kind: layer.kind }),
    status: layer?.status ?? 'new',
  };
  const texts = {};
  if (type === 'box') {
    attrs[READING_ATTR_KEY] = {
      of: 'box',
      cabinet,
      number: number || null,
      cableCores: null,
      cableLengthM: null,
      shape: null,
      boxType: null,
      texts,
    };
  } else if (type === 'route') {
    attrs[READING_ATTR_KEY] = {
      of: 'route',
      ways: layer?.ways ?? null,
      labelWays: null,
      ductSize: null,
      writtenLengthM: null,
      cableCores: null,
      cableLengthM: null,
      spareCores: null,
      spares: [],
      connectors: 0,
      texts,
    };
  } else if (type === 'hhi') {
    const known = HandholeTypeSchema.safeParse(layer?.kind);
    attrs[READING_ATTR_KEY] = {
      of: 'hhi',
      number: label,
      type: known.success ? known.data : null,
      typeText: layer?.kind ?? null,
      texts,
    };
  } else if (type === 'cabinet') {
    attrs[READING_ATTR_KEY] = {
      of: 'cabinet',
      name: label,
      type: null,
      boxCount: null,
      ports: null,
      boxesDrawn: null,
      zoneHandle: null,
      texts,
    };
  }
  // As on the design: every element of a Secondary but a box (written on it) and a cabinet.
  if (drawing === 'secondary' && type !== 'box' && type !== 'cabinet') {
    attrs[ZONE_CABINET_ATTR_KEY] = cabinet;
  }
  return { code, attrs };
}
