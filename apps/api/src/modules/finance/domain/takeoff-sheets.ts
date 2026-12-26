import {
  addExact,
  cabinetNameKey,
  compareExact,
  type CertificateNumberRow,
  type LineDimensions,
  type TakeoffSheetKind,
  volumeOf,
} from '@ftth/shared';

/**
 * Takeoff sheets of a certificate version (ADR-063 part 5-B). Pure: the quantities are the frozen
 * sources of the version, placed on rows; nothing is recomputed. Every figure is exact decimal text.
 *
 * Rows come from the drawing network: a route's ends are the point elements (cabinet, box, joint,
 * room) within 1 m of them, or a bare node when there is none. From the cabinet a depth-first walk
 * orients every route outward (from = the end reached first); the walk never passes through
 * another cabinet. On the General a walk starts at the end element of the lowest name.
 */

export interface SheetItem {
  workOrderItemId: string;
  /** Position of the certificate line (column order). */
  position: number;
  code: string;
  description: string;
  unit: string;
  /** Exact quantity of the certificate line. */
  quantity: string;
  addedBackCut: string;
}

export interface SheetSource {
  workOrderItemId: string;
  quantity: string;
  siteId: string;
  drawingId: string;
  drawingKind: 'general' | 'secondary';
  featureId: string | null;
  featureType: string | null;
  /** cabinetNameKey of the element's cabinet (see the certificate), null when none. */
  cabinetKey: string | null;
  /** Digging dimensions of the execution line, when typed. */
  dimensions: LineDimensions | null;
}

export interface NetworkPoint {
  featureId: string;
  featureType: string;
  /** The label printed on rows (Box 9, Cab 1-4, CN-02, …). */
  name: string;
  /** cabinetNameKey when the point is a cabinet. */
  cabinetKey: string | null;
  /** A ring (recorded as a bundle, owner 2026-11-25): the route it sits on, within 1 m. */
  onRoute?: string | null;
}

/** A source's element, a ring read as the route it sits on. */
function onRouteOf(points: Map<string, NetworkPoint>, featureId: string | null): string {
  const id = featureId ?? '';
  return points.get(id)?.onRoute ?? id;
}

/** The label of a point element on the rows. */
export function pointName(input: {
  featureType: string;
  code: string | null;
  readingNumber: string | null;
  readingName: string | null;
  readingType: string | null;
}): string {
  const code = input.code?.trim() || null;
  const number = input.readingNumber?.trim() || null;
  switch (input.featureType) {
    case 'cabinet':
      return `Cab ${input.readingName?.trim() || code || ''}`.trim();
    case 'box':
      return number ? `Box ${number}` : (code ?? 'Box');
    case 'hhi': {
      const type = input.readingType ?? '';
      const prefix = type === 'DH' ? 'DH' : type.startsWith('MH') ? 'MH' : 'HH';
      return `${prefix} ${number ?? code ?? ''}`.trim();
    }
    case 'mh':
      return `MH ${code ?? ''}`.trim();
    case 'joint':
      return code ?? 'CN';
    default:
      return code ?? input.featureType;
  }
}

/** ADR-097: a version names its boxes and رينج as it numbered them, whatever came after it. */
export function numberedNetworks(
  networks: readonly DrawingNetwork[],
  numbers: readonly CertificateNumberRow[],
): DrawingNetwork[] {
  const rows = new Map(numbers.map((row) => [row.featureId, row]));
  const named = (point: NetworkPoint): NetworkPoint => {
    const row = rows.get(point.featureId);
    if (row === undefined) return point;
    const name = pointName({
      featureType: row.kind,
      code: row.code,
      readingNumber: row.kind === 'box' ? String(row.number) : null,
      readingName: null,
      readingType: null,
    });
    return { ...point, name };
  };
  return networks.map((network) => ({ ...network, points: network.points.map(named) }));
}

export interface NetworkRoute {
  featureId: string;
  /** Point feature id, or a bare node key, at each end. */
  start: string;
  end: string;
}

/** The elements of one drawing revision. */
export interface DrawingNetwork {
  drawingId: string;
  points: NetworkPoint[];
  routes: NetworkRoute[];
}

export interface SheetCell {
  quantity: string;
  /** L / W / D when every source of the cell is a dimensioned line taken whole, same W and D. */
  lengthM: string | null;
  widthM: string | null;
  depthM: string | null;
}

export type RowLabel =
  | { kind: 'route'; from: string; to: string }
  | { kind: 'cabinet' }
  | { kind: 'element'; name: string }
  | { kind: 'page'; pageNo: number }
  | { kind: 'cabinetSheet'; name: string }
  | { kind: 'main' }
  | { kind: 'addedBack' };

export interface SheetRow {
  label: RowLabel;
  cells: Map<string, SheetCell>;
}

export interface SheetPage {
  /** route: one «مسار في الكابينة»; print: rows of one A4 sheet; unattached: elements reached by no route. */
  kind: 'route' | 'print' | 'unattached';
  rows: SheetRow[];
  /** Item ids with a quantity on the page, in certificate order. */
  columns: string[];
  total: Map<string, string>;
}

export interface CabinetSheet {
  siteId: string;
  cabinetName: string;
  pages: SheetPage[];
  /** The cabinet page: one row per page, the cabinet's own row, then `total`. */
  summary: SheetPage;
  total: Map<string, string>;
}

export interface SheetBook {
  kind: TakeoffSheetKind;
  items: SheetItem[];
  cabinets: CabinetSheet[];
  /** The General drawings («رئيسي»), A4 pages; null when the version has no General work. */
  main: { siteIds: string[]; pages: SheetPage[]; total: Map<string, string> } | null;
  /** «الإجمالي»: one row per cabinet, «رئيسي», added-back cuts; total = the certificate lines. */
  summary: SheetPage;
}

export interface BuildSheetsInput {
  kind: TakeoffSheetKind;
  items: SheetItem[];
  sources: SheetSource[];
  networks: DrawingNetwork[];
  /** The cabinets of the version scope (their display names). */
  cabinets: { siteId: string; cabinetName: string }[];
  /** Rows of one A4 sheet for a given number of item columns. */
  rowsPerPage: (columnCount: number) => number;
}

/** A value the code above guarantees (a lookup of a key it just put). */
function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('takeoff sheets: missing value');
  return value;
}

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// ---------- cells ----------

interface CellAcc {
  quantity: string;
  dims: LineDimensions[] | null;
}

class RowAcc {
  readonly cells = new Map<string, CellAcc>();
  constructor(readonly label: RowLabel) {}

  add(source: SheetSource): void {
    const cell = this.cells.get(source.workOrderItemId) ?? { quantity: '0', dims: [] };
    cell.quantity = addExact(cell.quantity, source.quantity);
    const whole =
      source.dimensions !== null &&
      compareExact(volumeOf(source.dimensions), source.quantity) === 0;
    cell.dims =
      cell.dims !== null && whole && source.dimensions ? [...cell.dims, source.dimensions] : null;
    this.cells.set(source.workOrderItemId, cell);
  }

  toRow(): SheetRow {
    const cells = new Map<string, SheetCell>();
    for (const [itemId, cell] of this.cells) cells.set(itemId, toCell(cell));
    return { label: this.label, cells };
  }
}

function toCell(cell: CellAcc): SheetCell {
  const dims = cell.dims;
  const first = dims?.[0];
  const same =
    dims !== null &&
    first !== undefined &&
    dims.every(
      (d) =>
        compareExact(d.widthM, first.widthM) === 0 && compareExact(d.depthM, first.depthM) === 0,
    );
  return same
    ? {
        quantity: cell.quantity,
        lengthM: addExact(...dims.map((d) => d.lengthM)),
        widthM: first.widthM,
        depthM: first.depthM,
      }
    : { quantity: cell.quantity, lengthM: null, widthM: null, depthM: null };
}

function sumRows(rows: readonly SheetRow[]): Map<string, string> {
  const total = new Map<string, string>();
  for (const row of rows) {
    for (const [itemId, cell] of row.cells) {
      total.set(itemId, addExact(total.get(itemId) ?? '0', cell.quantity));
    }
  }
  return total;
}

function totalRow(label: RowLabel, total: Map<string, string>): SheetRow {
  const cells = new Map<string, SheetCell>();
  for (const [itemId, quantity] of total) {
    cells.set(itemId, { quantity, lengthM: null, widthM: null, depthM: null });
  }
  return { label, cells };
}

function makePage(
  kind: SheetPage['kind'],
  rows: SheetRow[],
  order: Map<string, number>,
): SheetPage {
  const total = sumRows(rows);
  const columns = [...total.keys()]
    .filter((id) => compareExact(total.get(id) ?? '0', '0') !== 0)
    .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  return { kind, rows, columns, total };
}

// ---------- the network walk ----------

interface Walk {
  /** Route id → oriented ends (labels), in walk order, grouped by the walk that reached it. */
  routes: { featureId: string; from: string; to: string; toNode: string; group: number }[];
  /** Point id → index in `routes` of the route that reached it. */
  arrival: Map<string, number>;
  /** Point ids in the order the walk reached them. */
  reached: string[];
}

function walkNetwork(network: DrawingNetwork, roots: readonly string[], stopAt: Set<string>): Walk {
  const points = new Map(network.points.map((p) => [p.featureId, p]));
  const adjacency = new Map<string, NetworkRoute[]>();
  for (const route of network.routes) {
    for (const node of [route.start, route.end]) {
      adjacency.set(node, [...(adjacency.get(node) ?? []), route]);
    }
  }
  const nameOf = (node: string): string => points.get(node)?.name ?? '—';
  const other = (route: NetworkRoute, node: string): string =>
    route.start === node ? route.end : route.start;
  const byOtherEnd = (node: string) => (a: NetworkRoute, b: NetworkRoute) =>
    natural.compare(nameOf(other(a, node)), nameOf(other(b, node))) ||
    a.featureId.localeCompare(b.featureId);

  const walk: Walk = { routes: [], arrival: new Map(), reached: [] };
  const seen = new Set<string>();
  let group = 0;
  for (const root of roots) {
    for (const first of [...(adjacency.get(root) ?? [])].sort(byOtherEnd(root))) {
      if (seen.has(first.featureId)) continue;
      // Depth-first, children by the name of their far end.
      const stack: { route: NetworkRoute; from: string }[] = [{ route: first, from: root }];
      while (stack.length > 0) {
        const { route, from } = must(stack.pop());
        if (seen.has(route.featureId)) continue;
        seen.add(route.featureId);
        const to = other(route, from);
        walk.routes.push({
          featureId: route.featureId,
          from: nameOf(from),
          to: nameOf(to),
          toNode: to,
          group,
        });
        if (stopAt.has(to)) continue;
        const next = (adjacency.get(to) ?? []).filter((r) => !seen.has(r.featureId));
        for (const child of next.sort(byOtherEnd(to)).reverse())
          stack.push({ route: child, from: to });
      }
      group += 1;
    }
  }
  // Walks in the order of the lowest box they reach (any element when they reach no box).
  const firstName = new Map<number, { box: boolean; name: string }>();
  for (const r of walk.routes) {
    const box = points.get(r.toNode)?.featureType === 'box';
    const best = firstName.get(r.group);
    if (!best || (box && !best.box) || (box === best.box && natural.compare(r.to, best.name) < 0)) {
      firstName.set(r.group, { box, name: r.to });
    }
  }
  const groupOrder = [...firstName.keys()].sort((a, b) => {
    const x = must(firstName.get(a));
    const y = must(firstName.get(b));
    return Number(y.box) - Number(x.box) || natural.compare(x.name, y.name) || a - b;
  });
  const rank = new Map(groupOrder.map((g, i) => [g, i]));
  walk.routes = walk.routes
    .map((r, i) => ({ r, i }))
    .sort((a, b) => must(rank.get(a.r.group)) - must(rank.get(b.r.group)) || a.i - b.i)
    .map(({ r }) => ({ ...r, group: must(rank.get(r.group)) }));
  walk.routes.forEach((r, i) => {
    if (!walk.arrival.has(r.toNode) && points.has(r.toNode)) {
      walk.arrival.set(r.toNode, i);
      walk.reached.push(r.toNode);
    }
  });
  return walk;
}

// ---------- the book ----------

export function buildTakeoffSheets(input: BuildSheetsInput): SheetBook {
  const order = new Map(input.items.map((item) => [item.workOrderItemId, item.position]));
  const kindItems = new Set(input.items.map((item) => item.workOrderItemId));
  const sources = input.sources.filter((s) => kindItems.has(s.workOrderItemId));
  const networks = new Map(input.networks.map((n) => [n.drawingId, n]));

  const cabinets: CabinetSheet[] = [];
  for (const cabinet of input.cabinets) {
    const key = cabinetNameKey(cabinet.cabinetName);
    const own = sources.filter(
      (s) => s.drawingKind === 'secondary' && s.siteId === cabinet.siteId && s.cabinetKey === key,
    );
    if (own.length === 0) continue;
    cabinets.push(cabinetSheet(input, cabinet, key, own, networks, order));
  }

  const general = sources.filter((s) => s.drawingKind === 'general');
  const main = general.length === 0 ? null : mainSheet(input, general, networks, order);

  const summaryRows: SheetRow[] = cabinets.map((sheet) =>
    totalRow({ kind: 'cabinetSheet', name: sheet.cabinetName }, sheet.total),
  );
  if (main) summaryRows.push(totalRow({ kind: 'main' }, main.total));
  const addedBack = new Map<string, string>();
  for (const item of input.items) {
    if (compareExact(item.addedBackCut, '0') > 0)
      addedBack.set(item.workOrderItemId, item.addedBackCut);
  }
  if (addedBack.size > 0) summaryRows.push(totalRow({ kind: 'addedBack' }, addedBack));
  const summary = makePage('print', summaryRows, order);

  for (const item of input.items) {
    const placed = summary.total.get(item.workOrderItemId) ?? '0';
    if (compareExact(placed, item.quantity) !== 0) {
      throw new Error(
        `takeoff sheets: item ${item.code} holds ${placed} on the sheets, ${item.quantity} on the certificate`,
      );
    }
  }
  return { kind: input.kind, items: input.items, cabinets, main, summary };
}

function cabinetSheet(
  input: BuildSheetsInput,
  cabinet: { siteId: string; cabinetName: string },
  key: string,
  own: SheetSource[],
  networks: Map<string, DrawingNetwork>,
  order: Map<string, number>,
): CabinetSheet {
  const cabinetRow = new RowAcc({ kind: 'cabinet' });
  const routeRows = new Map<string, RowAcc>();
  const unattached = new Map<string, RowAcc>();
  const installationRows = new Map<string, RowAcc>();
  const routeGroups: RowAcc[][] = [];

  // One drawing per cabinet in practice; each drawing walks on its own.
  const byDrawing = new Map<string, SheetSource[]>();
  for (const s of own) byDrawing.set(s.drawingId, [...(byDrawing.get(s.drawingId) ?? []), s]);
  const installationOrder: RowAcc[] = [];
  const loose: RowAcc[] = [];

  for (const [drawingId, list] of byDrawing) {
    const network = networks.get(drawingId) ?? { drawingId, points: [], routes: [] };
    const points = new Map(network.points.map((p) => [p.featureId, p]));
    const cabinetNodes = network.points.filter((p) => p.cabinetKey === key).map((p) => p.featureId);
    const otherCabinets = new Set(
      network.points.filter((p) => p.featureType === 'cabinet').map((p) => p.featureId),
    );
    const walk = walkNetwork(network, cabinetNodes, otherCabinets);
    const routeIndex = new Map(walk.routes.map((r, i) => [r.featureId, i]));
    const cabinetName =
      cabinetNodes.length > 0
        ? must(points.get(must(cabinetNodes[0]))).name
        : `Cab ${cabinet.cabinetName}`;

    // Civil: a row per route, grouped by the walk from the cabinet (one page per group).
    const rowOfRoute = (i: number): RowAcc => {
      const r = must(walk.routes[i]);
      let row = routeRows.get(r.featureId);
      if (!row) {
        row = new RowAcc({ kind: 'route', from: r.from, to: r.to });
        routeRows.set(r.featureId, row);
      }
      return row;
    };
    // Installations: a row per element reached (Cab → element).
    const rowOfTarget = (pointName: string, id: string): RowAcc => {
      let row = installationRows.get(id);
      if (!row) {
        row = new RowAcc({ kind: 'route', from: cabinetName, to: pointName });
        installationRows.set(id, row);
      }
      return row;
    };
    const looseRow = (s: SheetSource): RowAcc => {
      const id = s.featureId ?? '—';
      let row = unattached.get(id);
      if (!row) {
        row = new RowAcc({ kind: 'element', name: points.get(id)?.name ?? s.featureType ?? '—' });
        unattached.set(id, row);
        loose.push(row);
      }
      return row;
    };

    for (const s of list) {
      if (s.featureType === 'cabinet' && s.cabinetKey === key) {
        cabinetRow.add(s);
        continue;
      }
      const id = onRouteOf(points, s.featureId);
      const routeAt = routeIndex.get(id) ?? walk.arrival.get(id);
      if (routeAt === undefined) {
        looseRow(s).add(s);
        continue;
      }
      if (input.kind === 'civil') {
        rowOfRoute(routeAt).add(s);
      } else {
        // Work on a route sits with the element at its far end (Cab → Box N).
        const r = must(walk.routes[routeAt]);
        const node = routeIndex.has(id) ? r.toNode : id;
        rowOfTarget(points.get(node)?.name ?? r.to, node).add(s);
      }
    }

    if (input.kind === 'civil') {
      const groups = new Map<number, RowAcc[]>();
      walk.routes.forEach((r) => {
        const row = routeRows.get(r.featureId);
        if (row) groups.set(r.group, [...(groups.get(r.group) ?? []), row]);
      });
      for (const g of [...groups.keys()].sort((a, b) => a - b))
        routeGroups.push(must(groups.get(g)));
    } else {
      // Walk order of the element each row ends at.
      for (const r of walk.routes) {
        const row = installationRows.get(r.toNode);
        if (row && !installationOrder.includes(row)) installationOrder.push(row);
      }
    }
  }

  const pages: SheetPage[] = [];
  if (input.kind === 'civil') {
    for (const group of routeGroups)
      pages.push(
        makePage(
          'route',
          group.map((r) => r.toRow()),
          order,
        ),
      );
    if (loose.length > 0)
      pages.push(
        makePage(
          'unattached',
          loose.map((r) => r.toRow()),
          order,
        ),
      );
  } else {
    const rows = [
      ...(cabinetRow.cells.size > 0 ? [cabinetRow] : []),
      ...installationOrder,
      ...loose,
    ].map((r) => r.toRow());
    pages.push(...printPages(rows, input.rowsPerPage, order));
  }

  const summaryRows: SheetRow[] = pages.map((page, i) =>
    totalRow({ kind: 'page', pageNo: i + 1 }, page.total),
  );
  if (input.kind === 'civil' && cabinetRow.cells.size > 0) summaryRows.push(cabinetRow.toRow());
  const summary = makePage('print', summaryRows, order);
  return { ...cabinet, pages, summary, total: summary.total };
}

/** Rows split into A4 sheets; the columns of every sheet are the ones used by all the rows. */
function printPages(
  rows: SheetRow[],
  rowsPerPage: (columnCount: number) => number,
  order: Map<string, number>,
): SheetPage[] {
  if (rows.length === 0) return [];
  const columns = makePage('print', rows, order).columns;
  const size = Math.max(1, rowsPerPage(columns.length));
  const pages: SheetPage[] = [];
  for (let i = 0; i < rows.length; i += size) {
    const page = makePage('print', rows.slice(i, i + size), order);
    pages.push({ ...page, columns });
  }
  return pages;
}

function mainSheet(
  input: BuildSheetsInput,
  general: SheetSource[],
  networks: Map<string, DrawingNetwork>,
  order: Map<string, number>,
): NonNullable<SheetBook['main']> {
  const rows: RowAcc[] = [];
  const loose: RowAcc[] = [];
  const drawings = [...new Set(general.map((s) => s.drawingId))];
  for (const drawingId of drawings) {
    const network = networks.get(drawingId) ?? { drawingId, points: [], routes: [] };
    const points = new Map(network.points.map((p) => [p.featureId, p]));
    // Roots: end elements (one route), lowest name first; then any element left.
    const degree = new Map<string, number>();
    for (const r of network.routes) {
      for (const n of [r.start, r.end]) degree.set(n, (degree.get(n) ?? 0) + 1);
    }
    const byName = (a: NetworkPoint, b: NetworkPoint) =>
      natural.compare(a.name, b.name) || a.featureId.localeCompare(b.featureId);
    const sorted = [...network.points].sort(byName);
    const bare = [...degree.keys()].filter((n) => !points.has(n)).sort();
    const roots = [
      ...sorted.filter((p) => degree.get(p.featureId) === 1).map((p) => p.featureId),
      ...bare.filter((n) => degree.get(n) === 1),
      ...sorted.map((p) => p.featureId),
      ...bare,
    ];
    const walk = walkNetwork(network, roots, new Set());
    const routeIndex = new Map(walk.routes.map((r, i) => [r.featureId, i]));
    const routeRows = new Map<number, RowAcc>();
    const looseRows = new Map<string, RowAcc>();
    for (const s of general.filter((x) => x.drawingId === drawingId)) {
      const id = onRouteOf(points, s.featureId);
      const at = routeIndex.get(id) ?? walk.arrival.get(id);
      if (at === undefined) {
        let row = looseRows.get(id);
        if (!row) {
          row = new RowAcc({ kind: 'element', name: points.get(id)?.name ?? s.featureType ?? '—' });
          looseRows.set(id, row);
          loose.push(row);
        }
        row.add(s);
        continue;
      }
      let row = routeRows.get(at);
      if (!row) {
        const r = must(walk.routes[at]);
        row = new RowAcc({ kind: 'route', from: r.from, to: r.to });
        routeRows.set(at, row);
      }
      row.add(s);
    }
    for (const at of [...routeRows.keys()].sort((a, b) => a - b))
      rows.push(must(routeRows.get(at)));
  }
  const pages = printPages(
    [...rows, ...loose].map((r) => r.toRow()),
    input.rowsPerPage,
    order,
  );
  const total = sumRows(pages.flatMap((p) => p.rows));
  return { siteIds: [...new Set(general.map((s) => s.siteId))], pages, total };
}
