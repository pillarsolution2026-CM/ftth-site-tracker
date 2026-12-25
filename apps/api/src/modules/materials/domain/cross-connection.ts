import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  boxLgxPorts,
  CROSS_CONNECTION_FIELDS,
  firstSharedPort,
  MATERIAL_KIND_INFO,
  ODF_CASSETTE_PORTS,
  odfCassetteLabel,
  odfPortsKey,
  odfPortSpan,
  sumQuantities,
  type CrossConnectionField,
  type CrossConnectionMissing,
  type CrossConnectionReason,
  type CrossConnectionSheetResponse,
  type MaterialKind,
  type MaterialSpecs,
  type OdfPortRange,
} from '@ftth/shared';

/**
 * The cross-connection sheet of one cabinet (ADR-068) from facts already read: pure, so every rule
 * is tested without a database. Only approved lines give values; a value that is not there is an
 * empty cell and an entry of `missing` saying why. Codes, the central side and GPON are not here
 * (the workbook leaves them empty).
 */

const CABINET_MAIN = MATERIAL_KIND_INFO.cabinet.main ?? '';
const SPLITTER_MAIN = MATERIAL_KIND_INFO.cabinet_splitter.main ?? '';
const ODF_MAIN = MATERIAL_KIND_INFO.odf.main ?? '';
const BUNDLE_MAIN = MATERIAL_KIND_INFO.bundle.main ?? '';
const FIBER_CABLE_MAIN = MATERIAL_KIND_INFO.fiber_cable.main ?? '';

export type LineStatus = 'pending' | 'approved' | 'returned' | 'rejected';

/** A material in force (not removed) of a line, as recorded. */
export interface MaterialFact {
  kind: MaterialKind;
  specs: MaterialSpecs;
  quantity: string;
  drumStart: string | null;
  drumEnd: string | null;
  bundleNo: number | null;
  tubeColour: string | null;
  address: string | null;
}

/** A works line of an element (role work) with its review state. */
export interface LineFact {
  /** The works main group of the line's BOQ item. */
  main: string | null;
  status: LineStatus;
  /** YYYY-MM-DD */
  workDate: string;
  /** ISO time the update reached the server (breaks ties of the work date). */
  receivedAt: string;
  /** ISO time of the latest approving decision (approved lines). */
  decidedAt: string | null;
  /** The reviewer's reason of the latest decision (returned / rejected lines). */
  comment: string | null;
  /** The fix of the update, WGS84. */
  gps: { lat: number; lng: number } | null;
  materials: MaterialFact[];
  /** ADR-085: the line records the box's ODF ports (`recordsOdfPorts`). */
  recordsPorts: boolean;
  /** ADR-088: the line installs the box (`installsBox`, ADR-084). */
  installsBox: boolean;
  /** ADR-085: the ODF ports in force on the line; empty = none. */
  odfPorts: OdfPortRange[];
}

export interface BoxFact {
  featureId: string;
  /** As drawn («Box 9»). */
  name: string;
  /** The number the drawing reads for the box, as text. */
  number: string | null;
  lines: LineFact[];
}

export interface CabinetFacts {
  siteId: string;
  siteName: string;
  cabinetKey: string;
  cabinetName: string;
  boxes: BoxFact[];
  /** Lines recorded on the cabinet itself (General or Secondary). */
  cabinetLines: LineFact[];
  /** Lines of every element of the cabinet (itself, its boxes, its zone): the bundles. */
  elementLines: LineFact[];
  /** The General routes that end at the cabinet, with their lines. */
  routes: { featureId: string; lines: LineFact[] }[];
}

export interface CableCells {
  cores: number | null;
  length: string | null;
  start: string | null;
  end: string | null;
}
export interface BundleCells {
  no: number | null;
  type: string | null;
  length: string | null;
  start: string | null;
  end: string | null;
}

export interface CabinetCells {
  name: string;
  lat: number | null;
  lng: number | null;
  address: string | null;
  boxCount: number;
  feeder: CableCells;
  feederBundle: BundleCells;
  /** «ODF1/C1»; «ODF1/C1-C2» when the LGX inputs fill several cassettes. */
  odf1Cassette: string | null;
  odf1Capacity: number | null;
  /** «1:{cores}» of the feeder cable. */
  connection: string | null;
  /** «{count} × 1:{outputs}» */
  lgx: string | null;
  odf2Capacity: number | null;
}

export interface BoxRow {
  featureId: string;
  name: string;
  /** The drawn number when it is a positive integer. */
  number: number | null;
  numberText: string | null;
  /** Passive ODF port = the LGX number. */
  passiveOdfPort: number | null;
  odf1Cassette: string | null;
  odf1Port: number | null;
  lgxNo: number | null;
  /** «1:8» */
  lgxCapacity: string | null;
  lgxPort: number | null;
  /** ADR-085: as recorded, «ODF2/C1»; «ODF2/C1 + ODF2/C2» over two cassettes. */
  odf2Cassette: string | null;
  /** The first recorded port. */
  odf2Port: number | null;
  /** «1-4»; «9-12 + 1-4» over two cassettes. */
  odf2Connection: string | null;
  /** ADR-085: the recorded ranges the three cells come from; empty = none. */
  odfPorts: OdfPortRange[];
  /** «8 core + splitter 1:4» */
  type: string | null;
  /** Splitter outputs. */
  capacity: number | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  cable: CableCells;
  bundle: BundleCells;
  /** Tube colour of the box's bundle. */
  tubeColour: string | null;
}

export interface CrossConnectionSheet {
  siteId: string;
  siteName: string;
  cabinetKey: string;
  cabinetName: string;
  cabinet: CabinetCells;
  boxes: BoxRow[];
  missing: CrossConnectionMissing[];
}

// ---------- reading the facts ----------

interface Absence {
  reason: CrossConnectionReason;
  comment: string | null;
  workDate: string | null;
}
const NOT_RECORDED: Absence = { reason: 'not_recorded', comment: null, workDate: null };

const byTime = (a: LineFact, b: LineFact): number =>
  a.workDate === b.workDate
    ? a.receivedAt.localeCompare(b.receivedAt)
    : a.workDate.localeCompare(b.workDate);

const inMains = (line: LineFact, mains: readonly string[]): boolean =>
  line.main !== null && mains.includes(line.main);

/**
 * Why a field has no value: the state of the latest (work date, received) line of its works main
 * groups; with none, or when that line is approved but gave no such material, «not recorded».
 */
function absence(lines: readonly LineFact[], mains: readonly string[]): Absence {
  const relevant = lines.filter((line) => inMains(line, mains));
  const latest = [...relevant].sort(byTime).at(-1);
  if (latest === undefined) return NOT_RECORDED;
  switch (latest.status) {
    case 'pending':
      return { reason: 'pending_review', comment: null, workDate: latest.workDate };
    case 'returned':
      return { reason: 'returned', comment: latest.comment, workDate: latest.workDate };
    case 'rejected':
      return { reason: 'rejected', comment: latest.comment, workDate: latest.workDate };
    case 'approved':
      return NOT_RECORDED;
  }
}

/** Materials of these kinds on the approved lines, oldest line first. */
function approvedMaterials(
  lines: readonly LineFact[],
  kinds: readonly MaterialKind[],
): MaterialFact[] {
  return lines
    .filter((line) => line.status === 'approved')
    .sort(byTime)
    .flatMap((line) => line.materials.filter((material) => kinds.includes(material.kind)));
}

const distinct = <T>(values: readonly T[]): T[] => [...new Set(values)];

const lastOf = <T>(values: readonly (T | null)[]): T | null =>
  values.filter((value): value is T => value !== null).at(-1) ?? null;

const spec = (material: MaterialFact, key: keyof MaterialSpecs): string | null =>
  material.specs[key] ?? null;

const positiveInt = (text: string | null | undefined): number | null => {
  if (text === null || text === undefined || !/^\d+$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return Number.isSafeInteger(value) && value > 0 ? value : null;
};

// ---------- cables and bundles ----------

type Cable = { state: 'ok'; cells: CableCells } | { state: 'unclear' };

/** Cores, total length (exact), start / end only of a single record. */
function cableOf(materials: readonly MaterialFact[]): Cable {
  const cores = distinct(materials.map((material) => spec(material, 'cores')));
  const first = materials[0];
  if (cores.length !== 1 || first === undefined) return { state: 'unclear' };
  const count = positiveInt(cores[0]);
  if (count === null) return { state: 'unclear' };
  const single = materials.length === 1;
  return {
    state: 'ok',
    cells: {
      cores: count,
      length: sumQuantities(materials.map((material) => material.quantity)),
      start: single ? first.drumStart : null,
      end: single ? first.drumEnd : null,
    },
  };
}

const EMPTY_CABLE: CableCells = { cores: null, length: null, start: null, end: null };
const EMPTY_BUNDLE: BundleCells = { no: null, type: null, length: null, start: null, end: null };

/** «1×12way 7/3.5» (bundle); «1way 3.5» (single microduct). */
function bundleType(material: MaterialFact): string | null {
  const size = spec(material, 'size');
  if (material.kind === 'single_microduct') return size === null ? null : `1way ${size}`;
  const ways = spec(material, 'ways');
  return ways === null || size === null ? null : `1×${ways}way ${size}`;
}

type Bundle = { state: 'ok'; cells: BundleCells } | { state: 'unclear' };

/** The bundle / single microduct materials as one bundle (type, summed length, single start/end). */
function bundleOf(materials: readonly MaterialFact[], no: number | null): Bundle {
  const types = materials.map(bundleType);
  const first = materials[0];
  const type = types[0];
  if (first === undefined || type === null || type === undefined) return { state: 'unclear' };
  if (types.some((other) => other !== type)) return { state: 'unclear' };
  const single = materials.length === 1;
  return {
    state: 'ok',
    cells: {
      no,
      type,
      length: sumQuantities(materials.map((material) => material.quantity)),
      start: single ? first.drumStart : null,
      end: single ? first.drumEnd : null,
    },
  };
}

const BUNDLE_KINDS: readonly MaterialKind[] = ['bundle', 'single_microduct'];

// ---------- GPS ----------

type Fix = { lat: number; lng: number } | Absence;

/** The fix of the last approved (by decision time) line of the main group. */
function gpsOf(lines: readonly LineFact[], mains: readonly string[]): Fix {
  const approved = lines
    .filter((line) => line.status === 'approved' && inMains(line, mains))
    .sort((a, b) => (a.decidedAt ?? '').localeCompare(b.decidedAt ?? '') || byTime(a, b));
  const last = approved.at(-1);
  if (last === undefined) return absence(lines, mains);
  return last.gps ?? { reason: 'no_gps', comment: null, workDate: last.workDate };
}
const isAbsence = (fix: Fix): fix is Absence => 'reason' in fix;

// ---------- the sheet ----------

class MissingList {
  readonly entries: { boxName: string | null; field: CrossConnectionField; absence: Absence }[] =
    [];
  add(boxName: string | null, field: CrossConnectionField, why: Absence | CrossConnectionReason) {
    const absent = typeof why === 'string' ? { reason: why, comment: null, workDate: null } : why;
    this.entries.push({ boxName, field, absence: absent });
  }
  /** Cabinet entries first, then each box in row order; fields in the contract's order. */
  list(boxOrder: readonly string[]): CrossConnectionMissing[] {
    const rank = (name: string | null) => (name === null ? -1 : boxOrder.indexOf(name));
    const field = (f: CrossConnectionField) => CROSS_CONNECTION_FIELDS.indexOf(f);
    return this.entries
      .map((entry, i) => ({ entry, i }))
      .sort(
        (a, b) =>
          rank(a.entry.boxName) - rank(b.entry.boxName) ||
          field(a.entry.field) - field(b.entry.field) ||
          a.i - b.i,
      )
      .map(({ entry }) => ({
        boxName: entry.boxName,
        field: entry.field,
        reason: entry.absence.reason,
        comment: entry.absence.comment,
        workDate: entry.absence.workDate,
      }));
  }
}

interface FeederRoute {
  cable: Cable | Absence;
  bundle: Bundle | Absence;
}

interface BoxFacts {
  fact: BoxFact;
  number: number | null;
  duplicate: boolean;
}

/** Rows: by number, those without a valid number last (by name). */
function orderedBoxes(boxes: readonly BoxFact[]): BoxFacts[] {
  const numbers = boxes.map((box) => positiveInt(box.number));
  const counts = new Map<number, number>();
  for (const number of numbers) {
    if (number !== null) counts.set(number, (counts.get(number) ?? 0) + 1);
  }
  return boxes
    .map((fact, i) => {
      const number = numbers[i] ?? null;
      return { fact, number, duplicate: number !== null && (counts.get(number) ?? 0) > 1 };
    })
    .sort((a, b) => {
      if (a.number !== null && b.number !== null && a.number !== b.number) {
        return a.number - b.number;
      }
      if ((a.number === null) !== (b.number === null)) return a.number === null ? 1 : -1;
      return (
        a.fact.name.localeCompare(b.fact.name) || a.fact.featureId.localeCompare(b.fact.featureId)
      );
    });
}

interface LgxFacts {
  outputs: number;
  count: number;
}

export function buildCrossConnection(facts: CabinetFacts): CrossConnectionSheet {
  const missing = new MissingList();
  const ordered = orderedBoxes(facts.boxes);

  // --- cabinet GPS and address
  const cabinetFix = gpsOf(facts.cabinetLines, [CABINET_MAIN]);
  if (isAbsence(cabinetFix)) missing.add(null, 'cabinet_gps', cabinetFix);
  const cabinetAddress = lastOf(
    approvedMaterials(facts.cabinetLines, ['cabinet']).map((material) => material.address),
  );

  // --- feeder (the one General route that ends at the cabinet)
  const routeCount = facts.routes.length;
  const feeder: FeederRoute | null = (() => {
    const route = facts.routes[0];
    if (routeCount !== 1 || route === undefined) return null;
    const cableMaterials = approvedMaterials(route.lines, ['abf', 'fiber_cable']);
    const bundleMaterials = approvedMaterials(route.lines, BUNDLE_KINDS);
    const numbers = distinct(bundleMaterials.map((material) => material.bundleNo));
    const bundleNo = numbers.length === 1 ? (numbers[0] ?? null) : null;
    return {
      cable:
        cableMaterials.length === 0
          ? absence(route.lines, [BLOWING_MAIN_GROUP, FIBER_CABLE_MAIN])
          : cableOf(cableMaterials),
      bundle:
        bundleMaterials.length === 0
          ? absence(route.lines, [BUNDLE_MAIN])
          : numbers.length > 1
            ? { state: 'unclear' }
            : bundleOf(bundleMaterials, bundleNo),
    };
  })();
  let feederCable = EMPTY_CABLE;
  let feederBundle = EMPTY_BUNDLE;
  if (feeder === null) {
    const reason = routeCount === 0 ? 'no_route' : 'several_routes';
    missing.add(null, 'feeder_cable', reason);
    missing.add(null, 'feeder_bundle', reason);
  } else {
    if ('reason' in feeder.cable) missing.add(null, 'feeder_cable', feeder.cable);
    else if (feeder.cable.state === 'unclear') missing.add(null, 'feeder_cable', 'unclear');
    else feederCable = feeder.cable.cells;
    if ('reason' in feeder.bundle) missing.add(null, 'feeder_bundle', feeder.bundle);
    else if (feeder.bundle.state === 'unclear') missing.add(null, 'feeder_bundle', 'unclear');
    else feederBundle = feeder.bundle.cells;
  }
  const feederCores = feederCable.cores;

  // --- ODF1 / ODF2
  const odf = approvedMaterials(facts.cabinetLines, ['odf']);
  let odf1Capacity: number | null = null;
  let odf2Capacity: number | null = null;
  if (odf.length === 0) {
    const why = absence(facts.cabinetLines, [ODF_MAIN]);
    missing.add(null, 'odf1', why);
    missing.add(null, 'odf2', why);
  } else {
    const readCapacities = odf.map((material) => positiveInt(spec(material, 'cores')));
    const capacities = distinct(readCapacities.flatMap((value) => (value === null ? [] : [value])));
    // Two ODFs with the feeder's capacity cannot be told apart as ODF1 and ODF2.
    const sameAsFeeder =
      positiveInt(
        sumQuantities(
          odf
            .filter((material) => positiveInt(spec(material, 'cores')) === feederCores)
            .map((material) => material.quantity),
        ),
      ) ?? 0;
    const others = capacities.filter((value) => value !== feederCores);
    const unclear = (why: 'unclear' | 'needs_feeder' = 'unclear') => {
      missing.add(null, 'odf1', why);
      missing.add(null, 'odf2', why);
    };
    if (capacities.length > 2 || readCapacities.includes(null)) unclear();
    // ADR-087: without the feeder's cores the ODFs wait for it; that is not «different values».
    else if (feederCores === null) unclear('needs_feeder');
    else if (sameAsFeeder > 1) unclear();
    else if (sameAsFeeder === 1) {
      odf1Capacity = feederCores;
      const other = others[0];
      if (others.length === 0 || other === undefined) missing.add(null, 'odf2', 'not_recorded');
      else odf2Capacity = other;
    } else if (others.length === 1) {
      missing.add(null, 'odf1', 'not_recorded');
      odf2Capacity = others[0] ?? null;
    } else unclear();
  }

  // --- LGX
  const lgxMaterials = approvedMaterials(facts.cabinetLines, ['cabinet_splitter']);
  let lgx: LgxFacts | null = null;
  if (lgxMaterials.length === 0) {
    missing.add(null, 'lgx', absence(facts.cabinetLines, [SPLITTER_MAIN]));
  } else {
    const outputs = distinct(lgxMaterials.map((material) => spec(material, 'splitter')));
    const total = sumQuantities(lgxMaterials.map((material) => material.quantity));
    const outputCount = positiveInt(outputs[0]);
    const count = positiveInt(total);
    if (outputs.length > 1) missing.add(null, 'lgx', 'mixed');
    else if (outputCount === null || count === null) missing.add(null, 'lgx', 'unclear');
    else lgx = { outputs: outputCount, count };
  }

  // --- the boxes
  const boxResults = ordered.map((entry) => boxRow(entry, facts, missing));
  const rows = boxResults.map((result) => result.row);

  let unserved = false;
  for (const { row, duplicate } of boxResults) {
    if (lgx === null || row.number === null || duplicate) continue;
    if (row.number > lgx.count * lgx.outputs) {
      unserved = true;
      continue;
    }
    const ports = boxLgxPorts(row.number, lgx.outputs);
    row.passiveOdfPort = ports.lgxNo;
    row.lgxNo = ports.lgxNo;
    row.lgxPort = ports.lgxPort;
    row.lgxCapacity = `1:${String(lgx.outputs)}`;
    row.odf1Cassette = `ODF1/C${String(ports.odf1Cassette)}`;
    row.odf1Port = ports.odf1Port;
  }
  if (lgx !== null && (unserved || lgx.count * lgx.outputs < rows.length)) {
    missing.add(null, 'lgx', 'short');
  }
  // ADR-085: recorded ports two boxes share are cleared on both.
  for (const [index, { row }] of boxResults.entries()) {
    for (const { row: other } of boxResults.slice(index + 1)) {
      if (firstSharedPort(row.odfPorts, other.odfPorts) === null) continue;
      for (const clashing of [row, other]) {
        if (clashing.odf2Cassette !== null) missing.add(clashing.name, 'box_ports', 'clash');
        clearPorts(clashing);
      }
    }
  }
  // ADR-085: a recorded ODF2 cassette beyond the recorded ODF2 (12 ports a cassette).
  const cassettes = odf2Capacity === null ? null : Math.ceil(odf2Capacity / ODF_CASSETTE_PORTS);
  for (const { row } of boxResults) {
    if (cassettes === null) break;
    if (row.odfPorts.some((range) => range.odf === 2 && range.cassette > cassettes)) {
      missing.add(row.name, 'box_ports', 'over_capacity');
    }
  }

  const lgxInputs = lgx === null ? 0 : Math.ceil(lgx.count / 12);
  const cabinet: CabinetCells = {
    name: facts.cabinetName,
    lat: isAbsence(cabinetFix) ? null : cabinetFix.lat,
    lng: isAbsence(cabinetFix) ? null : cabinetFix.lng,
    address: cabinetAddress,
    boxCount: facts.boxes.length,
    feeder: feederCable,
    feederBundle,
    odf1Cassette:
      lgx === null ? null : lgxInputs === 1 ? 'ODF1/C1' : `ODF1/C1-C${String(lgxInputs)}`,
    odf1Capacity,
    connection: feederCores === null ? null : `1:${String(feederCores)}`,
    lgx: lgx === null ? null : `${String(lgx.count)} × 1:${String(lgx.outputs)}`,
    odf2Capacity,
  };
  return {
    siteId: facts.siteId,
    siteName: facts.siteName,
    cabinetKey: facts.cabinetKey,
    cabinetName: facts.cabinetName,
    cabinet,
    boxes: rows,
    missing: missing.list(rows.map((row) => row.name)),
  };
}

// ---------- one box ----------

/** ADR-085: the three ODF2 cells from the recorded ranges, in ODF / cassette / port order. */
function setPorts(row: BoxRow, ranges: readonly OdfPortRange[]): void {
  const sorted = [...ranges].sort(
    (a, b) => a.odf - b.odf || a.cassette - b.cassette || a.from - b.from,
  );
  row.odfPorts = sorted;
  row.odf2Cassette = distinct(sorted.map(odfCassetteLabel)).join(' + ');
  row.odf2Port = sorted[0]?.from ?? null;
  row.odf2Connection = sorted.map(odfPortSpan).join(' + ');
}

function clearPorts(row: BoxRow): void {
  row.odf2Cassette = null;
  row.odf2Port = null;
  row.odf2Connection = null;
}

type BoxType = { state: 'ok'; text: string; outputs: number | null } | { state: 'unclear' };

/** «N core + splitter 1:x»; the splitter of a box with none is a recorded box splitter. */
function boxTypeOf(box: readonly MaterialFact[], splitters: readonly MaterialFact[]): BoxType {
  const kinds = distinct(
    box.map((material) => `${spec(material, 'capacity')}|${spec(material, 'splitter')}`),
  );
  const first = box[0];
  if (kinds.length !== 1 || first === undefined) return { state: 'unclear' };
  const capacity = positiveInt(spec(first, 'capacity'));
  const own = spec(first, 'splitter');
  if (capacity === null || own === null) return { state: 'unclear' };
  let outputs: number | null = positiveInt(own);
  if (outputs === null) {
    const recorded = distinct(splitters.map((material) => positiveInt(spec(material, 'splitter'))));
    if (recorded.length > 1 || recorded.includes(null)) return { state: 'unclear' };
    outputs = recorded[0] ?? null;
  }
  return {
    state: 'ok',
    text:
      outputs === null
        ? `${String(capacity)} core`
        : `${String(capacity)} core + splitter 1:${String(outputs)}`,
    outputs,
  };
}

function boxRow(
  entry: BoxFacts,
  facts: CabinetFacts,
  missing: MissingList,
): { row: BoxRow; duplicate: boolean } {
  const { fact, number, duplicate } = entry;
  const row: BoxRow = {
    featureId: fact.featureId,
    name: fact.name,
    number,
    numberText: fact.number,
    passiveOdfPort: null,
    odf1Cassette: null,
    odf1Port: null,
    lgxNo: null,
    lgxCapacity: null,
    lgxPort: null,
    odf2Cassette: null,
    odf2Port: null,
    odf2Connection: null,
    odfPorts: [],
    type: null,
    capacity: null,
    address: null,
    lat: null,
    lng: null,
    cable: EMPTY_CABLE,
    bundle: EMPTY_BUNDLE,
    tubeColour: null,
  };
  if (number === null) missing.add(fact.name, 'box_number', 'bad_number');
  else if (duplicate) missing.add(fact.name, 'box_number', 'duplicate_number');

  // the box and where it stands
  const boxMaterials = approvedMaterials(fact.lines, ['box']);
  const splitters = approvedMaterials(fact.lines, ['box_splitter']);
  row.address = lastOf(boxMaterials.map((material) => material.address));
  if (boxMaterials.length === 0) {
    const why = absence(fact.lines, [BOX_MAIN_GROUP]);
    // ADR-088: an approved installation without its box material is not «not recorded».
    const installedBare = fact.lines.some(
      (line) => line.status === 'approved' && line.installsBox && inMains(line, [BOX_MAIN_GROUP]),
    );
    missing.add(fact.name, 'box', why === NOT_RECORDED && installedBare ? 'no_box_material' : why);
  } else {
    const type = boxTypeOf(boxMaterials, splitters);
    if (type.state === 'unclear') missing.add(fact.name, 'box', 'unclear');
    else {
      row.type = type.text;
      row.capacity = type.outputs;
    }
  }
  const fix = gpsOf(fact.lines, [BOX_MAIN_GROUP]);
  if (isAbsence(fix)) missing.add(fact.name, 'box_gps', fix);
  else {
    row.lat = fix.lat;
    row.lng = fix.lng;
  }

  // ADR-085: the ODF ports recorded on the approved lines that record them
  const recorded = fact.lines.filter(
    (line) => line.status === 'approved' && line.recordsPorts && line.odfPorts.length > 0,
  );
  const portKeys = distinct(recorded.map((line) => odfPortsKey(line.odfPorts)));
  const first = recorded[0];
  if (first === undefined) {
    missing.add(
      fact.name,
      'box_ports',
      absence(
        fact.lines.filter((line) => line.recordsPorts),
        [BOX_MAIN_GROUP],
      ),
    );
  } else if (portKeys.length > 1) missing.add(fact.name, 'box_ports', 'unclear');
  else setPorts(row, first.odfPorts);

  // the cable that was blown to the box
  const cables = approvedMaterials(fact.lines, ['abf']);
  if (cables.length === 0)
    missing.add(fact.name, 'box_cable', absence(fact.lines, [BLOWING_MAIN_GROUP]));
  else {
    const cable = cableOf(cables);
    if (cable.state === 'unclear') missing.add(fact.name, 'box_cable', 'unclear');
    else row.cable = cable.cells;
  }

  // the bundle: its number and tube colour from the box, the bundle itself from the cabinet
  if (boxMaterials.length > 0) {
    const numbers = distinct(
      boxMaterials.flatMap((m) => (m.bundleNo === null ? [] : [m.bundleNo])),
    );
    const colours = distinct(
      boxMaterials.flatMap((m) => (m.tubeColour === null ? [] : [m.tubeColour])),
    );
    const bundleNo = numbers.length === 1 ? (numbers[0] ?? null) : null;
    const colour = colours.length === 1 ? (colours[0] ?? null) : null;
    row.bundle = { ...EMPTY_BUNDLE, no: bundleNo };
    row.tubeColour = colour;
    if (numbers.length > 1 || colours.length > 1) missing.add(fact.name, 'box_bundle', 'unclear');
    else if (bundleNo === null) missing.add(fact.name, 'box_bundle', 'no_bundle_number');
    else {
      const candidates = approvedMaterials(facts.elementLines, BUNDLE_KINDS).filter(
        (material) => material.bundleNo === bundleNo,
      );
      if (candidates.length === 0) missing.add(fact.name, 'box_bundle', 'bundle_not_recorded');
      else {
        const bundle = bundleOf(candidates, bundleNo);
        if (bundle.state === 'unclear') missing.add(fact.name, 'box_bundle', 'unclear');
        else row.bundle = bundle.cells;
      }
    }
    if (colour === null && numbers.length <= 1 && colours.length === 0) {
      missing.add(fact.name, 'box_bundle', 'no_tube_colour');
    }
  }
  return { row, duplicate };
}

/**
 * ADR-089: the values of the sheet for the web page: the cells the system fills, as the Excel
 * file writes them (the box number as drawn when it is not a positive integer).
 */
export function sheetValues(sheet: CrossConnectionSheet): CrossConnectionSheetResponse {
  const { cabinet } = sheet;
  return {
    siteId: sheet.siteId,
    siteName: sheet.siteName,
    cabinetKey: sheet.cabinetKey,
    cabinetName: sheet.cabinetName,
    cabinet: {
      lat: cabinet.lat,
      lng: cabinet.lng,
      address: cabinet.address,
      boxCount: cabinet.boxCount,
      feeder: { ...cabinet.feeder },
      feederBundle: { ...cabinet.feederBundle },
      odf1Cassette: cabinet.odf1Cassette,
      odf1Capacity: cabinet.odf1Capacity,
      connection: cabinet.connection,
      lgx: cabinet.lgx,
      odf2Capacity: cabinet.odf2Capacity,
    },
    boxes: sheet.boxes.map((box) => ({
      featureId: box.featureId,
      name: box.name,
      numberText: box.number === null ? box.numberText : String(box.number),
      passiveOdfPort: box.passiveOdfPort,
      odf1Cassette: box.odf1Cassette,
      odf1Port: box.odf1Port,
      lgxNo: box.lgxNo,
      lgxCapacity: box.lgxCapacity,
      lgxPort: box.lgxPort,
      odf2Cassette: box.odf2Cassette,
      odf2Port: box.odf2Port,
      odf2Connection: box.odf2Connection,
      type: box.type,
      capacity: box.capacity,
      address: box.address,
      lat: box.lat,
      lng: box.lng,
      cable: { ...box.cable },
      bundle: { ...box.bundle },
      tubeColour: box.tubeColour,
    })),
    missingCount: sheet.missing.length,
  };
}
