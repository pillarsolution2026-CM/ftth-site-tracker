import {
  addExact,
  cabinetNameKey,
  clampAtZero,
  compareExact,
  minExact,
  multiplyExact,
  subtractExact,
  type CertificateChecks,
  type CertificateLine,
  type CertificatePart,
  type CertificateScope,
  type CertificateStatus,
  type WorkType,
} from '@ftth/shared';

/**
 * Client certificate rules (ADR-063 part 4, owner 2026-11-28 / 2026-11-29). Pure: every figure is
 * exact decimal text (shared exact-decimal), never a float.
 */

export type DrawingKind = 'general' | 'secondary';

/**
 * One approved work line of an update of the work order, with what is still open on it (quantity
 * in force − what the issued certificates took). Lines come in the stable allocation order
 * (work date, received at, update id, line number).
 */
export interface CandidateLine {
  updateId: string;
  lineNo: number;
  workOrderItemId: string;
  /** The update's work type. */
  workType: WorkType;
  siteId: string;
  /** The update's drawing (its own drawing for planning, else its revision's drawing). */
  drawingId: string;
  drawingKind: DrawingKind;
  /** `execution_updates.drawing_id`: set on a «التخطيط» update only. */
  planningDrawingId: string | null;
  featureId: string | null;
  featureType: string | null;
  featureCode: string | null;
  /**
   * The cabinet the element belongs to, as cabinetNameKey: a box by its reading cabinet, a cabinet
   * by its own code, any other Secondary element by its zone cabinet; null = outside every zone,
   * a General element (not a cabinet) or a planning update.
   */
  cabinetKey: string | null;
  /** Accepted and not invoiced yet, > 0. */
  open: string;
}

/** What the picks of a scope read: the update's work type and where its element lies. */
export type PickedElement = Pick<
  CandidateLine,
  'workType' | 'siteId' | 'drawingKind' | 'featureId' | 'cabinetKey'
>;

/** A work-order item with what the issued certificates already hold of it. */
export interface ItemFacts {
  workOrderItemId: string;
  lineNo: number;
  code: string;
  description: string;
  unit: string;
  /** null only for lines saved before ADR-016. */
  workType: WorkType | null;
  unitPrice: string;
  workOrderQuantity: string;
  /** In issued certificates (latest versions), less the client's cuts. */
  invoiced: string;
  /** Cut by the client and not added back yet. */
  clientCutOpen: string;
}

export interface Allocation {
  updateId: string;
  lineNo: number;
  workOrderItemId: string;
  quantity: string;
}

export interface CutNotAvailable {
  workOrderItemId: string;
  requested: string;
  open: string;
}

export interface ComputedCertificate {
  /** By work-order line number. Client fields null (set at approval only). */
  lines: CertificateLine[];
  sources: Allocation[];
  checks: CertificateChecks;
  cutsNotAvailable: CutNotAvailable[];
}

/** True when the part takes work of this type. Planning is never picked (owner 2026-11-29). */
export function partCovers(part: CertificatePart, workType: WorkType): boolean {
  if (workType === 'planning') return false;
  return part === 'both' || part === workType;
}

const partsOverlap = (a: CertificatePart, b: CertificatePart): boolean =>
  a === 'both' || b === 'both' || a === b;

/** The picks of `scope` that another open draft (`other`) also holds (OVERLAPS_DRAFT). */
export function overlappingPicks(
  scope: CertificateScope,
  other: CertificateScope,
): { cabinets: string[]; mainElements: string[]; clientCuts: string[] } {
  const cabinets = scope.cabinets
    .filter((mine) =>
      other.cabinets.some(
        (theirs) =>
          theirs.siteId === mine.siteId &&
          cabinetNameKey(theirs.cabinetName) === cabinetNameKey(mine.cabinetName) &&
          partsOverlap(theirs.part, mine.part),
      ),
    )
    .map((cabinet) => `${cabinet.siteId}:${cabinet.cabinetName}`);
  const mainElements = scope.mainElements
    .filter((mine) =>
      other.mainElements.some(
        (theirs) => theirs.featureId === mine.featureId && partsOverlap(theirs.part, mine.part),
      ),
    )
    .map((element) => element.featureId);
  const clientCuts = scope.addClientCuts
    .filter((mine) =>
      other.addClientCuts.some((theirs) => theirs.workOrderItemId === mine.workOrderItemId),
    )
    .map((cut) => cut.workOrderItemId);
  return { cabinets, mainElements, clientCuts };
}

/** A non-planning line (work or material) taken by a picked cabinet or Main element of the scope. */
export function pickedWork(scope: CertificateScope, line: PickedElement): boolean {
  if (line.workType === 'planning' || !scope.siteIds.includes(line.siteId)) return false;
  const byCabinet = scope.cabinets.some(
    (cabinet) =>
      cabinet.siteId === line.siteId &&
      line.cabinetKey !== null &&
      line.cabinetKey === cabinetNameKey(cabinet.cabinetName) &&
      partCovers(cabinet.part, line.workType),
  );
  if (byCabinet) return true;
  return scope.mainElements.some(
    (element) =>
      line.drawingKind === 'general' &&
      element.featureId === line.featureId &&
      partCovers(element.part, line.workType),
  );
}

/** Takes the open quantities of `lines` in their order, per item, up to what is left of the cap. */
function allocate(lines: readonly CandidateLine[], left: Map<string, string>): Allocation[] {
  const result: Allocation[] = [];
  for (const line of lines) {
    const cap = left.get(line.workOrderItemId) ?? '0';
    if (compareExact(cap, '0') <= 0) continue;
    const quantity = minExact(line.open, cap);
    if (compareExact(quantity, '0') <= 0) continue;
    left.set(line.workOrderItemId, subtractExact(cap, quantity));
    result.push({
      updateId: line.updateId,
      lineNo: line.lineNo,
      workOrderItemId: line.workOrderItemId,
      quantity,
    });
  }
  return result;
}

/** cap = work-order quantity − invoiced − cut and still open (≥ 0): above the work order waits. */
export function itemCap(item: ItemFacts): string {
  return clampAtZero(
    subtractExact(item.workOrderQuantity, addExact(item.invoiced, item.clientCutOpen)),
  );
}

/** What may be added back of an item: its open cut, up to work order − invoiced − taken here. */
function availableCut(item: ItemFacts | undefined, taken: string): string {
  if (!item) return '0';
  const room = subtractExact(item.workOrderQuantity, addExact(item.invoiced, taken));
  return clampAtZero(minExact(item.clientCutOpen, room));
}

/**
 * Secondary elements of the certificate's sites outside every zone that hold accepted, not
 * invoiced work (OUTSIDE_ZONE_WORK). A box with no reading cabinet counts too.
 */
export function outsideZone(
  siteIds: readonly string[],
  lines: readonly CandidateLine[],
): CertificateChecks['outsideZone'] {
  const byFeature = new Map<string, CertificateChecks['outsideZone'][number]>();
  for (const line of lines) {
    if (
      line.drawingKind !== 'secondary' ||
      line.workType === 'planning' ||
      line.featureId === null ||
      line.featureType === 'cabinet' ||
      line.cabinetKey !== null ||
      !siteIds.includes(line.siteId)
    ) {
      continue;
    }
    const entry = byFeature.get(line.featureId);
    if (entry) {
      entry.accepted = addExact(entry.accepted, line.open);
    } else {
      byFeature.set(line.featureId, {
        featureId: line.featureId,
        featureType: line.featureType ?? '',
        featureCode: line.featureCode,
        siteId: line.siteId,
        accepted: line.open,
      });
    }
  }
  return [...byFeature.values()];
}

/**
 * The certificate of a scope: the picked accepted work not invoiced yet, up to the work-order
 * quantity per item; then all open planning of every drawing that gave a line; then the cuts
 * added back. Line total = quantity × unit price, exact.
 */
export function computeCertificate(input: {
  scope: CertificateScope;
  lines: readonly CandidateLine[];
  items: readonly ItemFacts[];
}): ComputedCertificate {
  const { scope, lines } = input;
  const items = new Map(input.items.map((item) => [item.workOrderItemId, item]));
  const left = new Map(input.items.map((item) => [item.workOrderItemId, itemCap(item)]));

  const work = allocate(
    lines.filter((line) => pickedWork(scope, line)),
    left,
  );
  const lineByKey = new Map(lines.map((line) => [`${line.updateId}:${line.lineNo}`, line]));
  const drawings = new Map<string, { drawingId: string; siteId: string; kind: DrawingKind }>();
  for (const allocation of work) {
    const line = lineByKey.get(`${allocation.updateId}:${allocation.lineNo}`);
    if (line && !drawings.has(line.drawingId)) {
      drawings.set(line.drawingId, {
        drawingId: line.drawingId,
        siteId: line.siteId,
        kind: line.drawingKind,
      });
    }
  }
  const planningLines = lines.filter(
    (line) =>
      line.workType === 'planning' &&
      line.planningDrawingId !== null &&
      drawings.has(line.planningDrawingId),
  );
  const planning = allocate(planningLines, left);
  const planningMissing = [...drawings.values()].filter(
    (drawing) => !planningLines.some((line) => line.planningDrawingId === drawing.drawingId),
  );

  const sources = [...work, ...planning];
  const quantities = new Map<string, { taken: string; addedBack: string }>();
  for (const source of sources) {
    const entry = quantities.get(source.workOrderItemId) ?? { taken: '0', addedBack: '0' };
    entry.taken = addExact(entry.taken, source.quantity);
    quantities.set(source.workOrderItemId, entry);
  }
  const cutsNotAvailable: CutNotAvailable[] = [];
  for (const cut of scope.addClientCuts) {
    const entry = quantities.get(cut.workOrderItemId) ?? { taken: '0', addedBack: '0' };
    const open = availableCut(items.get(cut.workOrderItemId), entry.taken);
    // The sum of the item's cuts so far, not this one alone (ADR-069).
    const requested = addExact(entry.addedBack, cut.quantity);
    if (compareExact(requested, open) > 0) {
      cutsNotAvailable.push({ workOrderItemId: cut.workOrderItemId, requested, open });
      continue;
    }
    entry.addedBack = requested;
    quantities.set(cut.workOrderItemId, entry);
  }

  const workTypeOfLines = (itemId: string): WorkType => {
    const source = sources.find((s) => s.workOrderItemId === itemId);
    const line = source ? lineByKey.get(`${source.updateId}:${source.lineNo}`) : undefined;
    return line?.workType ?? 'civil';
  };
  const certificateLines: CertificateLine[] = [...quantities.entries()]
    .map(([itemId, entry]) => ({ item: items.get(itemId), entry }))
    .filter((row): row is { item: ItemFacts; entry: { taken: string; addedBack: string } } =>
      Boolean(row.item),
    )
    .sort((a, b) => a.item.lineNo - b.item.lineNo)
    .map(({ item, entry }) => {
      const quantity = addExact(entry.taken, entry.addedBack);
      return {
        workOrderItemId: item.workOrderItemId,
        code: item.code,
        description: item.description,
        unit: item.unit,
        workType: item.workType ?? workTypeOfLines(item.workOrderItemId),
        quantity,
        addedBackCut: entry.addedBack,
        unitPrice: item.unitPrice,
        lineTotal: multiplyExact(quantity, item.unitPrice),
        clientQuantity: null,
        clientCut: null,
      };
    })
    .filter((line) => compareExact(line.quantity, '0') > 0);

  return {
    lines: certificateLines,
    sources,
    // What is not finished and the numbers are read from the drawings (certificate-readiness.ts).
    checks: {
      planningMissing,
      outsideZone: outsideZone(scope.siteIds, lines),
      unfinished: [],
      numbers: [],
    },
    cutsNotAvailable,
  };
}

/** What the client approved per line: omitted items in full; a lower quantity is his cut. */
export function applyClientApproval(
  lines: readonly CertificateLine[],
  approved: readonly { workOrderItemId: string; clientQuantity: string }[],
):
  | { ok: true; lines: CertificateLine[] }
  | { ok: false; reason: 'ITEM_NOT_IN_CERTIFICATE' | 'ABOVE'; workOrderItemId: string } {
  const byItem = new Map(lines.map((line) => [line.workOrderItemId, line]));
  for (const entry of approved) {
    const line = byItem.get(entry.workOrderItemId);
    if (!line) {
      return {
        ok: false,
        reason: 'ITEM_NOT_IN_CERTIFICATE',
        workOrderItemId: entry.workOrderItemId,
      };
    }
    if (compareExact(entry.clientQuantity, line.quantity) > 0) {
      return { ok: false, reason: 'ABOVE', workOrderItemId: entry.workOrderItemId };
    }
  }
  const given = new Map(approved.map((entry) => [entry.workOrderItemId, entry.clientQuantity]));
  return {
    ok: true,
    lines: lines.map((line) => {
      const clientQuantity = addExact(given.get(line.workOrderItemId) ?? line.quantity);
      return { ...line, clientQuantity, clientCut: subtractExact(line.quantity, clientQuantity) };
    }),
  };
}

/** Which writes a status allows (ADR-063): drafts are edited and issued; issued ones revised. */
export function statusRefusal(
  status: CertificateStatus,
  action: 'editDraft' | 'issue' | 'revise' | 'approve',
): 'NOT_DRAFT' | 'NOT_ISSUED' | 'FINAL' | null {
  if (action === 'editDraft' || action === 'issue') return status === 'draft' ? null : 'NOT_DRAFT';
  if (status === 'client_approved') return 'FINAL';
  return status === 'draft' ? 'NOT_ISSUED' : null;
}

/** What the work order has, to check the names of a scope against. */
export interface ScopeTargets {
  /** Sites of the work order. */
  siteIds: ReadonlySet<string>;
  /** cabinetNameKey of the cabinets drawn in each site's drawings. */
  cabinetKeysBySite: ReadonlyMap<string, ReadonlySet<string>>;
  /** Sites whose General drawings hold each feature (only the features asked for). */
  generalSitesByFeature: ReadonlyMap<string, readonly string[]>;
}

export type ScopeRefusal =
  | { reason: 'SITE_NOT_IN_WORK_ORDER'; siteIds: string[] }
  | { reason: 'CABINET_NOT_FOUND'; cabinets: { siteId: string; cabinetName: string }[] }
  | { reason: 'ELEMENT_NOT_FOUND'; featureIds: string[] };

/** The first thing the scope names that the work order does not have, or null. */
export function scopeRefusal(scope: CertificateScope, targets: ScopeTargets): ScopeRefusal | null {
  const siteIds = scope.siteIds.filter((id) => !targets.siteIds.has(id));
  if (siteIds.length > 0) return { reason: 'SITE_NOT_IN_WORK_ORDER', siteIds };
  const cabinets = scope.cabinets
    .filter(
      (cabinet) =>
        !targets.cabinetKeysBySite.get(cabinet.siteId)?.has(cabinetNameKey(cabinet.cabinetName)),
    )
    .map(({ siteId, cabinetName }) => ({ siteId, cabinetName }));
  if (cabinets.length > 0) return { reason: 'CABINET_NOT_FOUND', cabinets };
  const featureIds = scope.mainElements
    .filter(
      (element) =>
        !(targets.generalSitesByFeature.get(element.featureId) ?? []).some((site) =>
          scope.siteIds.includes(site),
        ),
    )
    .map((element) => element.featureId);
  if (featureIds.length > 0) return { reason: 'ELEMENT_NOT_FOUND', featureIds };
  return null;
}
