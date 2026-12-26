import { distance, distanceToSegment, type Point } from '@ftth/geo';
import { scopeKeyOf } from '../contractors/contractor.schemas.js';
import type { RecordUpdatePayload } from '../execution/execution.schemas.js';
import type { CatalogItem, CorrectLinePayload, SyncOp } from '../execution/sync.schemas.js';
import type { OfferedMaterial } from '../materials/installed-materials.js';
import { materialNameKey } from '../materials/material-rules.js';
import {
  isAddKind,
  type AsBuiltEdit,
  type AsBuiltEditPayload,
  type AsBuiltGeometry,
} from './asbuilt.schemas.js';
import { layerOf } from './drawing-layers.js';
import type { DrawingElement, DrawingStateSource, RecordedWork } from './drawing-state.schemas.js';
import { newElementName } from './new-element.js';

/** What the device knows of the lines it recorded (the offline bundle). */
export interface UnsentCatalog {
  readonly items: readonly Pick<
    CatalogItem,
    'id' | 'description' | 'unit' | 'group' | 'contractors'
  >[];
  readonly materials: readonly OfferedMaterial[];
}

/**
 * The drawing with the device's own operations the server has not answered yet (ADR-097), in the
 * order they were saved: the supervisor sees his work on the drawing at once, offline. Everything
 * added is waiting; the server's own answer replaces it at the next refresh. An operation on
 * another drawing changes nothing.
 */
export function withUnsent(
  source: DrawingStateSource,
  ops: readonly SyncOp[],
  catalog: UnsentCatalog,
): DrawingStateSource {
  if (ops.length === 0) return source;
  const out: DrawingStateSource = {
    ...source,
    elements: [...source.elements],
    pending: [...source.pending],
    work: [...source.work],
    splitItems: [...source.splitItems],
    ticks: [...source.ticks],
  };
  const known = new Map(source.elements.map((element) => [element.id, element]));
  const materials = new Map(catalog.materials.map((m) => [materialNameKey(m.name), m]));
  const items = new Map(catalog.items.map((item) => [item.id, item]));

  for (const op of ops) {
    if (op.kind === 'asbuilt_edit.record') {
      const { payload } = op;
      if (isAddKind(payload.kind)) {
        if (known.has(payload.featureId)) continue;
        // A new element names the revision it was drawn on; another drawing's is not here.
        if (payload.designRevisionId !== source.revision.id) continue;
        const element = addedElement(source, payload, out.elements);
        if (element === null) continue;
        known.set(element.id, element);
        out.elements.push(element);
      }
      const element = known.get(payload.featureId);
      if (element !== undefined) out.pending.push(pendingEdit(op, element));
    } else if (op.kind === 'element_state.set') {
      const { featureId, stage, finished, sharedDig } = op.payload;
      if (!known.has(featureId)) continue;
      out.ticks = out.ticks.filter((t) => t.featureId !== featureId || t.stage !== stage);
      out.ticks.push({ featureId, stage, finished, sharedDig, byName: '', at: op.capturedAt });
    } else if (op.kind === 'execution_update.record') {
      const { payload } = op;
      if (payload.featureId === null || !known.has(payload.featureId)) continue;
      const lines = linesOf(op.clientOpId, payload, items, materials);
      out.work.push(...lines);
      for (const line of lines) {
        if (out.splitItems.some((split) => split.workOrderItemId === line.workOrderItemId))
          continue;
        const scopes = scopesOf(items.get(line.workOrderItemId)?.contractors ?? []);
        if (scopes.length > 0)
          out.splitItems.push({ workOrderItemId: line.workOrderItemId, scopes });
      }
    } else if (op.kind === 'execution_line.correct') {
      const { payload } = op;
      const key = `${payload.updateId}:${payload.lineNo}`;
      out.work = out.work.map((line) =>
        line.key === key ? corrected(line, payload, materials) : line,
      );
    }
  }
  return out;
}

type Materials = ReadonlyMap<string, OfferedMaterial>;

function materialsOf(
  recorded: readonly { readonly name: string; readonly quantity: string }[],
  offered: Materials,
): RecordedWork['materials'] {
  return recorded.map(({ name, quantity }) => {
    const known = offered.get(materialNameKey(name));
    return {
      name,
      unit: known?.unit ?? '',
      quantity,
      kind: known?.state.kind ?? null,
      specs: known?.state.specs ?? null,
    };
  });
}

function linesOf(
  opId: string,
  payload: RecordUpdatePayload,
  items: ReadonlyMap<string, UnsentCatalog['items'][number]>,
  offered: Materials,
): RecordedWork[] {
  return payload.lines.flatMap((line, index): RecordedWork[] => {
    const item = items.get(line.workOrderItemId);
    if (line.role !== 'work' || item === undefined || payload.featureId === null) return [];
    const { performer } = line;
    const scope =
      performer === null
        ? null
        : performer.kind === 'self'
          ? performer.scope
          : item.contractors.find((c) => c.contractorLineId === performer.contractorLineId)?.scope;
    return [
      {
        key: `${opId}:${index + 1}`,
        featureId: payload.featureId,
        workOrderItemId: line.workOrderItemId,
        status: 'pending',
        unsent: true,
        workType: payload.workType,
        group: item.group,
        description: item.description,
        unit: item.unit,
        quantity: line.quantity,
        dimensions: line.dimensions,
        part: line.part ?? null,
        scope: scopeKeyOf(scope),
        materials: materialsOf(line.materials ?? [], offered),
      },
    ];
  });
}

/** ADR-083: a line its contractors split needs every one of these parts. */
function scopesOf(contractors: readonly { readonly scope: string | null }[]): string[] {
  const keys = contractors.map((c) => scopeKeyOf(c.scope)).filter((key) => key !== null);
  return [...new Set(keys)].sort();
}

/** A returned line as the supervisor corrected it: it waits for review again. */
function corrected(
  line: RecordedWork,
  correction: CorrectLinePayload,
  offered: Materials,
): RecordedWork {
  const { quantity, dimensions, part, materials } = correction;
  return {
    ...line,
    quantity,
    dimensions: dimensions ?? line.dimensions,
    part: part ?? line.part,
    materials: materials === null ? line.materials : materialsOf(materials, offered),
    status: 'pending',
    unsent: true,
  };
}

function pendingEdit(
  op: Extract<SyncOp, { kind: 'asbuilt_edit.record' }>,
  element: DrawingElement,
): AsBuiltEdit {
  const { payload } = op;
  return {
    id: op.clientOpId,
    clientOpId: op.clientOpId,
    featureId: payload.featureId,
    kind: payload.kind,
    featureType: element.type,
    designRevisionId: payload.designRevisionId,
    baseVersion: 'baseVersion' in payload ? payload.baseVersion : null,
    geometry: 'geometry' in payload ? payload.geometry : null,
    label: 'label' in payload ? payload.label : null,
    lengthM: null,
    note: payload.note,
    userId: op.clientOpId,
    userName: '',
    deviceId: op.clientOpId,
    capturedAt: op.capturedAt,
    receivedAt: op.capturedAt,
    flags: [],
    status: 'pending',
    reviewReason: null,
    reviewedBy: null,
    reviewedAt: null,
    approvedVersion: null,
    convertTo: payload.kind === 'convert' ? payload.to : null,
    changes: payload.kind === 'change' ? payload.changes : null,
    layer: 'layer' in payload ? payload.layer : null,
    cabinet: element.cabinet,
  };
}

function addedElement(
  source: DrawingStateSource,
  payload: AsBuiltEditPayload,
  elements: readonly DrawingElement[],
): DrawingElement | null {
  if (payload.kind !== 'add_route' && payload.kind !== 'add_symbol') return null;
  const type = payload.kind === 'add_route' ? 'route' : payload.featureType;
  const drawing = source.drawing.kind;
  const layer = payload.layer === null ? null : layerOf(source.layers, payload.layer, type);
  const { code, cabinet } = newElementName({
    type,
    label: payload.label,
    drawing,
    cabinet: drawing === 'secondary' ? nearestCabinet(payload.geometry, elements) : null,
  });
  return {
    id: payload.featureId,
    type,
    origin: 'added',
    pendingAdd: true,
    removed: false,
    code,
    layer: payload.layer ?? '',
    geometry: payload.geometry,
    area: null,
    lengthM: null,
    status: layer?.status ?? 'new',
    kind: layer?.kind ?? null,
    cabinet: type === 'cabinet' ? code : cabinet,
    ways: layer?.ways ?? null,
    ductSize: null,
    writtenLengthM: null,
    spares: null,
    cableCores: null,
    cableLengthM: null,
    handles: [],
    textHandles: [],
  };
}

const pointsOf = (geometry: AsBuiltGeometry): Point[] =>
  (geometry.type === 'Point' ? [geometry.coordinates] : geometry.coordinates).map(([x, y]) => ({
    x,
    y,
  }));

/** The cabinet of the nearest element that has one, as the server gives it. */
function nearestCabinet(
  geometry: AsBuiltGeometry,
  elements: readonly DrawingElement[],
): string | null {
  const from = pointsOf(geometry);
  let best: { name: string; at: number } | null = null;
  for (const { cabinet, geometry: other } of elements) {
    if (cabinet === null) continue;
    const line = pointsOf(other);
    for (const p of from) {
      const at = Math.min(
        ...line.map((q, i) =>
          i === 0 ? distance(p, q) : distanceToSegment(p, line[i - 1] as Point, q),
        ),
      );
      if (best === null || at < best.at) best = { name: cabinet, at };
    }
  }
  return best?.name ?? null;
}
