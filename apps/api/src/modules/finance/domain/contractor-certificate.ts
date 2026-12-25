import {
  addExact,
  cabinetNameKey,
  certificateTotals,
  compareExact,
  multiplyExact,
  scopeKeyOf,
  WORK_TYPES,
  type CertificateScope,
  type ContractorCertificateChecks,
  type ContractorCertificateDetailLine,
  type ContractorCertificateLine,
  type ContractorCertificatePlace,
  type ContractorCertificateScope,
  type ContractorCertificateStatus,
  type WorkType,
} from '@ftth/shared';
import {
  outsideZone,
  overlappingPicks,
  pickedWork,
  scopeRefusal,
  type CandidateLine,
  type ScopeRefusal,
  type ScopeTargets,
} from './certificate.js';

/**
 * Contractor certificate rules (ADR-063 part 6). Pure: every figure is exact decimal text (shared
 * exact-decimal), never a float and never rounded. The picks mean what they mean on the client
 * certificate (same cabinet matching, all work types), without any work-order cap.
 */

/** One approved work line recorded on the contractor, with what is still open on it. */
export interface ContractorCandidateLine extends CandidateLine {
  /** His price in force on the work date of the update. */
  unitPrice: string;
  /** The scope of his contractor line as typed; null = the whole line (ADR-093). */
  scope: string | null;
  /** Who recorded the update. */
  supervisorId: string;
  supervisorName: string;
}

export interface ContractorItemFacts {
  workOrderItemId: string;
  lineNo: number;
  code: string;
  description: string;
  unit: string;
  /** null only for lines saved before ADR-016. */
  workType: WorkType | null;
}

/** Which drawings hold each cabinet / Main element (published revisions). */
export interface DrawnIn {
  /** A cabinet symbol of a Secondary drawing. */
  cabinets: readonly { siteId: string; key: string; drawingId: string }[];
  /** A feature of a General drawing. */
  elements: readonly { featureId: string; drawingId: string }[];
}

export interface ContractorSource {
  updateId: string;
  lineNo: number;
  workOrderItemId: string;
  /** The scope of the row it is paid on (ADR-093), as on the contractor line. */
  scope: string | null;
  quantity: string;
  unitPrice: string;
}

/** A detail row with the user it is grouped by (the id is frozen, never shown). */
export type ContractorDetailRow = ContractorCertificateDetailLine & { supervisorId: string };

export interface ComputedContractorCertificate {
  /** Civil, installation, planning; then work-order line; then price. */
  lines: ContractorCertificateLine[];
  /** Cabinets, then main, then planning; inside, like the lines, then by supervisor. */
  detail: ContractorDetailRow[];
  sources: ContractorSource[];
  total: string;
  /** Names of the header: the picked sites and cabinets, and who recorded the taken work. */
  siteNames: string[];
  cabinetNames: string[];
  supervisorNames: string[];
  checks: ContractorCertificateChecks;
}

/** The scope in the client certificate's terms: every pick takes civil and installations. */
export function asClientScope(scope: ContractorCertificateScope): CertificateScope {
  return {
    siteIds: scope.siteIds,
    cabinets: scope.cabinets.map((cabinet) => ({ ...cabinet, part: 'both' as const })),
    mainElements: scope.mainElementFeatureIds.map((featureId) => ({
      featureId,
      part: 'both' as const,
    })),
    addClientCuts: [],
  };
}

export function contractorScopeRefusal(
  scope: ContractorCertificateScope,
  targets: ScopeTargets,
): ScopeRefusal | null {
  return scopeRefusal(asClientScope(scope), targets);
}

/** The picks of `scope` that another open draft of the same contractor holds (OVERLAPS_DRAFT). */
export function overlappingContractorPicks(
  scope: ContractorCertificateScope,
  other: ContractorCertificateScope,
): { cabinets: string[]; mainElements: string[] } {
  const { cabinets, mainElements } = overlappingPicks(asClientScope(scope), asClientScope(other));
  return { cabinets, mainElements };
}

/** Which writes a status allows: drafts are edited and issued; issued ones are revised. */
export function contractorStatusRefusal(
  status: ContractorCertificateStatus,
  action: 'editDraft' | 'issue' | 'revise',
): 'NOT_DRAFT' | 'NOT_ISSUED' | null {
  if (action === 'revise') return status === 'issued' ? null : 'NOT_ISSUED';
  return status === 'draft' ? null : 'NOT_DRAFT';
}

/** Canonical text of a decimal, so equal amounts are one key («10» = «10.000»). */
const canonical = (value: string): string => addExact(value);
const typeOrder = (type: WorkType): number => WORK_TYPES.indexOf(type);

/**
 * The key a frozen row keeps its scope by (ADR-093): the shared comparison key of the typed scope,
 * '' for the whole line, so rows of one item and price stay apart per scope.
 */
export const contractorScopeKey = (scope: string | null): string => scopeKeyOf(scope) ?? '';
const natural = (a: string, b: string): number =>
  a.localeCompare(b, 'en', { numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);
const PLACE_ORDER: Record<ContractorCertificatePlace, number> = {
  cabinet: 0,
  main: 1,
  planning: 2,
};

/** Drawings whose planning the scope takes: one of his lines is taken or a pick is drawn there. */
function coveredDrawings(
  scope: ContractorCertificateScope,
  work: readonly ContractorCandidateLine[],
  drawn: DrawnIn,
): Set<string> {
  const covered = new Set(work.map((line) => line.drawingId));
  const cabinets = new Set(
    scope.cabinets.map((cabinet) => `${cabinet.siteId}:${cabinetNameKey(cabinet.cabinetName)}`),
  );
  for (const entry of drawn.cabinets) {
    if (cabinets.has(`${entry.siteId}:${entry.key}`)) covered.add(entry.drawingId);
  }
  const elements = new Set(scope.mainElementFeatureIds);
  for (const entry of drawn.elements) {
    if (elements.has(entry.featureId)) covered.add(entry.drawingId);
  }
  return covered;
}

/**
 * The certificate of a scope: his picked accepted work not yet in a contractor certificate, then
 * all his open planning of every covered drawing of the picked sites. One line per item, scope
 * (ADR-093: «لحام البوكس» is a line of its own, named) and price; line total = quantity × price,
 * exact.
 */
export function computeContractorCertificate(input: {
  scope: ContractorCertificateScope;
  lines: readonly ContractorCandidateLine[];
  items: readonly ContractorItemFacts[];
  /** The work order's sites in its order. */
  sites: readonly { id: string; name: string }[];
  drawn: DrawnIn;
}): ComputedContractorCertificate {
  const { scope, sites } = input;
  const own = input.lines.filter(
    (line) => scope.siteIds.includes(line.siteId) && compareExact(line.open, '0') > 0,
  );
  const clientScope = asClientScope(scope);
  const work = own.filter((line) => pickedWork(clientScope, line));
  const covered = coveredDrawings(scope, work, input.drawn);
  const planning = own.filter(
    (line) =>
      line.workType === 'planning' &&
      line.planningDrawingId !== null &&
      covered.has(line.planningDrawingId),
  );
  const taken = [...work, ...planning];

  const items = new Map(input.items.map((item) => [item.workOrderItemId, item]));
  const siteOrder = new Map(sites.map((site, index) => [site.id, { index, name: site.name }]));
  // An item saved without a work type (before ADR-016) takes its first line's: one per item.
  const workTypes = new Map<string, WorkType>();
  const lines = new Map<string, { row: ContractorCertificateLine; lineNo: number }>();
  const detail = new Map<
    string,
    { row: ContractorDetailRow; lineNo: number; siteIndex: number; cabinetKey: string | null }
  >();

  for (const line of taken) {
    const item = items.get(line.workOrderItemId);
    const site = siteOrder.get(line.siteId);
    if (!item || !site) {
      throw new Error(`contractor certificate: no item or site for ${line.updateId}`);
    }
    const workType = item.workType ?? workTypes.get(item.workOrderItemId) ?? line.workType;
    workTypes.set(item.workOrderItemId, workType);
    const unitPrice = canonical(line.unitPrice);
    const scopeKey = contractorScopeKey(line.scope);
    const base = {
      workOrderItemId: item.workOrderItemId,
      code: item.code,
      description: item.description,
      scope: line.scope,
      unit: item.unit,
      workType,
      unitPrice,
    };

    const lineKey = `${item.workOrderItemId}|${scopeKey}|${unitPrice}`;
    const entry = lines.get(lineKey) ?? {
      row: { ...base, quantity: '0', lineTotal: '0' },
      lineNo: item.lineNo,
    };
    entry.row.quantity = addExact(entry.row.quantity, line.open);
    lines.set(lineKey, entry);

    // Each line has one place: planning, else the drawing it was recorded on (as in the sheets).
    const place: ContractorCertificatePlace =
      line.workType === 'planning'
        ? 'planning'
        : line.drawingKind === 'general'
          ? 'main'
          : 'cabinet';
    const cabinetKey = place === 'cabinet' ? line.cabinetKey : null;
    const detailKey = [
      place,
      line.siteId,
      cabinetKey ?? '',
      item.workOrderItemId,
      scopeKey,
      unitPrice,
      line.supervisorId,
    ].join('|');
    const row = detail.get(detailKey) ?? {
      row: {
        ...base,
        quantity: '0',
        lineTotal: '0',
        place,
        siteId: line.siteId,
        siteName: site.name,
        cabinetName: place === 'cabinet' ? pickedName(scope, line) : null,
        supervisorId: line.supervisorId,
        supervisorName: line.supervisorName,
      },
      lineNo: item.lineNo,
      siteIndex: site.index,
      cabinetKey,
    };
    row.row.quantity = addExact(row.row.quantity, line.open);
    detail.set(detailKey, row);
  }

  type Sortable = {
    row: Pick<ContractorCertificateLine, 'workType' | 'unitPrice' | 'scope'>;
    lineNo: number;
  };
  const byLine = (a: Sortable, b: Sortable): number =>
    typeOrder(a.row.workType) - typeOrder(b.row.workType) ||
    a.lineNo - b.lineNo ||
    natural(a.row.scope ?? '', b.row.scope ?? '') ||
    compareExact(a.row.unitPrice, b.row.unitPrice);
  const withTotal = <T extends ContractorCertificateLine>(row: T): T => ({
    ...row,
    lineTotal: multiplyExact(row.quantity, row.unitPrice),
  });
  const certificateLines = [...lines.values()].sort(byLine).map(({ row }) => withTotal(row));
  const detailRows = [...detail.values()]
    .sort(
      (a, b) =>
        PLACE_ORDER[a.row.place] - PLACE_ORDER[b.row.place] ||
        a.siteIndex - b.siteIndex ||
        natural(a.cabinetKey ?? '', b.cabinetKey ?? '') ||
        byLine(a, b) ||
        natural(a.row.supervisorName, b.row.supervisorName) ||
        natural(a.row.supervisorId, b.row.supervisorId),
    )
    .map(({ row }) => withTotal(row));

  const pickedSites = sites.filter((site) => scope.siteIds.includes(site.id));
  return {
    lines: certificateLines,
    detail: detailRows,
    sources: taken.map((line) => ({
      updateId: line.updateId,
      lineNo: line.lineNo,
      workOrderItemId: line.workOrderItemId,
      scope: line.scope,
      quantity: canonical(line.open),
      unitPrice: canonical(line.unitPrice),
    })),
    total: contractorTotals(certificateLines).total,
    siteNames: pickedSites.map((site) => site.name),
    cabinetNames: cabinetNames(scope, pickedSites),
    supervisorNames: [
      ...new Map(taken.map((line) => [line.supervisorId, line.supervisorName])).entries(),
    ]
      .sort((a, b) => natural(a[1], b[1]) || natural(a[0], b[0]))
      .map(([, name]) => name),
    checks: { outsideZone: outsideZone(scope.siteIds, own) },
  };
}

/** The cabinet's name as it was picked. */
function pickedName(scope: ContractorCertificateScope, line: ContractorCandidateLine): string {
  const pick = scope.cabinets.find(
    (cabinet) =>
      cabinet.siteId === line.siteId && cabinetNameKey(cabinet.cabinetName) === line.cabinetKey,
  );
  if (!pick) throw new Error(`contractor certificate: ${line.updateId} is in no picked cabinet`);
  return pick.cabinetName;
}

/** The picked cabinets, by site then name; a name of two sites is written once. */
function cabinetNames(
  scope: ContractorCertificateScope,
  sites: readonly { id: string }[],
): string[] {
  const names = new Map<string, string>();
  for (const site of sites) {
    const ofSite = scope.cabinets
      .filter((cabinet) => cabinet.siteId === site.id)
      .map((cabinet) => cabinet.cabinetName)
      .sort(natural);
    for (const name of ofSite) {
      const key = cabinetNameKey(name);
      if (!names.has(key)) names.set(key, name);
    }
  }
  return [...names.values()];
}

/** Σ line totals per section and overall, exact (no deductions, ADR-063). */
export function contractorTotals(lines: readonly ContractorCertificateLine[]) {
  const { sections, worksTotal } = certificateTotals({
    lines,
    allowancePercent: null,
    vatPercent: null,
  });
  return { sections, total: worksTotal };
}

/** What each pick of the options would open. */
export function contractorOpenFlags(
  lines: readonly ContractorCandidateLine[],
  drawn: DrawnIn,
): {
  cabinet(siteId: string, key: string): OpenFlags;
  element(featureId: string): OpenFlags;
} {
  const add = (map: Map<string, Set<string>>, key: string, value: string) => {
    const values = map.get(key) ?? new Set<string>();
    values.add(value);
    map.set(key, values);
  };
  const cabinetTypes = new Map<string, Set<string>>();
  const elementTypes = new Map<string, Set<string>>();
  const cabinetDrawings = new Map<string, Set<string>>();
  const elementDrawings = new Map<string, Set<string>>();
  const planned = new Set<string>();
  for (const entry of drawn.cabinets) {
    add(cabinetDrawings, `${entry.siteId}:${entry.key}`, entry.drawingId);
  }
  for (const entry of drawn.elements) add(elementDrawings, entry.featureId, entry.drawingId);
  for (const line of lines) {
    if (line.workType === 'planning') {
      if (line.planningDrawingId !== null) planned.add(line.planningDrawingId);
      continue;
    }
    if (line.cabinetKey !== null) {
      const key = `${line.siteId}:${line.cabinetKey}`;
      add(cabinetTypes, key, line.workType);
      add(cabinetDrawings, key, line.drawingId);
    }
    if (line.drawingKind === 'general' && line.featureId !== null) {
      add(elementTypes, line.featureId, line.workType);
      add(elementDrawings, line.featureId, line.drawingId);
    }
  }
  const flags = (types: Set<string> | undefined, drawings: Set<string> | undefined): OpenFlags => ({
    civilOpen: types?.has('civil') ?? false,
    installationOpen: types?.has('installation') ?? false,
    planningOpen: [...(drawings ?? [])].some((id) => planned.has(id)),
  });
  return {
    cabinet: (siteId, key) =>
      flags(cabinetTypes.get(`${siteId}:${key}`), cabinetDrawings.get(`${siteId}:${key}`)),
    element: (featureId) => flags(elementTypes.get(featureId), elementDrawings.get(featureId)),
  };
}

export interface OpenFlags {
  civilOpen: boolean;
  installationOpen: boolean;
  planningOpen: boolean;
}

/**
 * Refuses figures that do not add up: every line total = quantity × price, the detail rows of an
 * item, scope (ADR-093) and price = its line, Σ lines = Σ detail = total. The printed files go
 * through it.
 */
export function assertContractorFiguresAddUp(figures: {
  lines: readonly ContractorCertificateLine[];
  detail: readonly ContractorCertificateLine[];
  total: string;
}): void {
  const sums = new Map<string, string>();
  for (const row of figures.detail) {
    if (compareExact(row.lineTotal, multiplyExact(row.quantity, row.unitPrice)) !== 0) {
      throw new Error(`contractor certificate: a detail total of ${row.code} is wrong`);
    }
    const key = `${row.workOrderItemId}|${contractorScopeKey(row.scope)}|${canonical(row.unitPrice)}`;
    sums.set(key, addExact(sums.get(key) ?? '0', row.quantity));
  }
  for (const line of figures.lines) {
    if (compareExact(line.lineTotal, multiplyExact(line.quantity, line.unitPrice)) !== 0) {
      throw new Error(`contractor certificate: the line total of ${line.code} is wrong`);
    }
    const key = `${line.workOrderItemId}|${contractorScopeKey(line.scope)}|${canonical(line.unitPrice)}`;
    const sum = sums.get(key);
    if (sum === undefined || compareExact(sum, line.quantity) !== 0) {
      throw new Error(`contractor certificate: the detail of ${line.code} is not its line`);
    }
    sums.delete(key);
  }
  if (sums.size > 0) throw new Error('contractor certificate: the detail has more than the lines');
  if (compareExact(addExact(...figures.lines.map((l) => l.lineTotal)), figures.total) !== 0) {
    throw new Error('contractor certificate: the total is not the sum of the lines');
  }
}
