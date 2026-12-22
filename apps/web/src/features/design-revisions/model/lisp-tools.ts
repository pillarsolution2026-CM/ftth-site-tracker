import type { BulgeVertex } from './bulge';
import type { Pt } from './geometry';

/**
 * The geometry of the owner's own AutoLISP commands (owner 2026-12-22), re-implemented to behave
 * as his LISP files do: DDFiber (fiber cables from End A along the nearest master to each box),
 * CivilPath (one trench route out of many cables), MyFillet (FILLET Polyline on many polylines),
 * ExplodeM (a full EXPLODE), OA (align objects to a curve), LABELMACHINE (labels slid along
 * polylines), ADD (numbering) and TL (total length). Pure: the commands (hooks/lisp-commands)
 * turn the results into corrections. Polylines are vertices with DXF bulges.
 */

const EPS = 1e-9;

// ---------- polylines with bulges ----------

interface SegmentArc {
  center: Pt;
  r: number;
  /** Start angle (radians) and signed sweep (> 0 counter-clockwise). */
  start: number;
  sweep: number;
}

/** The arc of a bulged segment, null for a straight one. */
export function segmentArc(a: Pt, b: Pt, bulge: number): SegmentArc | null {
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (Math.abs(bulge) < EPS || chord < EPS) return null;
  const sweep = 4 * Math.atan(bulge);
  const r = chord / (2 * Math.abs(Math.sin(sweep / 2)));
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const d = chord / 2 / Math.tan(sweep / 2);
  const nx = -(b[1] - a[1]) / chord;
  const ny = (b[0] - a[0]) / chord;
  const center: Pt = [mx + nx * d, my + ny * d];
  return { center, r, start: Math.atan2(a[1] - center[1], a[0] - center[0]), sweep };
}

export function segmentLength(a: Pt, b: Pt, bulge: number): number {
  const arc = segmentArc(a, b, bulge);
  return arc ? Math.abs(arc.sweep) * arc.r : Math.hypot(b[0] - a[0], b[1] - a[1]);
}

const xy = (v: BulgeVertex): Pt => [v.x, v.y];

/** The segments of a polyline: from, to, bulge. */
function segments(vertices: readonly BulgeVertex[], closed: boolean) {
  const out: { a: Pt; b: Pt; bulge: number }[] = [];
  const n = vertices.length;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const a = vertices[i] as BulgeVertex;
    const b = vertices[(i + 1) % n] as BulgeVertex;
    out.push({ a: xy(a), b: xy(b), bulge: a.bulge });
  }
  return out;
}

/** vlax-curve-getDistAtParam at the end: the whole length, arcs measured as arcs. */
export function polylineLength(vertices: readonly BulgeVertex[], closed: boolean): number {
  return segments(vertices, closed).reduce((sum, s) => sum + segmentLength(s.a, s.b, s.bulge), 0);
}

/** The point at `frac` (0..1 of its length) of a segment. */
function pointOnSegment(a: Pt, b: Pt, bulge: number, frac: number): Pt {
  const arc = segmentArc(a, b, bulge);
  if (!arc) return [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
  const t = arc.start + arc.sweep * frac;
  return [arc.center[0] + arc.r * Math.cos(t), arc.center[1] + arc.r * Math.sin(t)];
}

export interface CurveNearest {
  /** The closest point on the curve. */
  point: Pt;
  /** Segment index and the fraction of its length: vlax-curve's parameter is segment + frac. */
  segment: number;
  frac: number;
  distance: number;
  /** Distance along the curve from its start. */
  along: number;
}

/** vlax-curve-getClosestPointTo on a polyline with arcs. */
export function closestOnPolyline(
  vertices: readonly BulgeVertex[],
  closed: boolean,
  p: Pt,
): CurveNearest | null {
  let best: CurveNearest | null = null;
  let along = 0;
  segments(vertices, closed).forEach((s, i) => {
    const length = segmentLength(s.a, s.b, s.bulge);
    const arc = segmentArc(s.a, s.b, s.bulge);
    let frac: number;
    if (arc) {
      // The angle of p measured the arc's way from its start, kept inside the sweep.
      const ang = Math.atan2(p[1] - arc.center[1], p[0] - arc.center[0]);
      const dir = Math.sign(arc.sweep);
      let rel = (ang - arc.start) * dir;
      rel = ((rel % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const span = Math.abs(arc.sweep);
      if (rel <= span) frac = rel / span;
      else {
        const toStart = Math.hypot(p[0] - s.a[0], p[1] - s.a[1]);
        const toEnd = Math.hypot(p[0] - s.b[0], p[1] - s.b[1]);
        frac = toStart <= toEnd ? 0 : 1;
      }
    } else {
      const dx = s.b[0] - s.a[0];
      const dy = s.b[1] - s.a[1];
      const l2 = dx * dx + dy * dy;
      frac =
        l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / l2));
    }
    const point = pointOnSegment(s.a, s.b, s.bulge, frac);
    const d = Math.hypot(p[0] - point[0], p[1] - point[1]);
    if (!best || d < best.distance - EPS) {
      best = { point, segment: i, frac, distance: d, along: along + length * frac };
    }
    along += length;
  });
  return best;
}

/** vlax-curve-getPointAtDist, clamped to the curve. */
export function pointAtDistance(vertices: readonly BulgeVertex[], closed: boolean, d: number): Pt {
  const segs = segments(vertices, closed);
  let left = Math.max(0, d);
  for (const s of segs) {
    const length = segmentLength(s.a, s.b, s.bulge);
    if (left <= length + EPS)
      return pointOnSegment(s.a, s.b, s.bulge, length < EPS ? 0 : Math.min(1, left / length));
    left -= length;
  }
  const last = vertices[closed ? 0 : vertices.length - 1] as BulgeVertex;
  return xy(last);
}

/** The curve's direction at its start or end (vlax-curve-getFirstDeriv), as a unit vector. */
export function directionAt(vertices: readonly BulgeVertex[], atStart: boolean): Pt {
  const segs = segments(vertices, false);
  const s = atStart ? segs[0] : segs[segs.length - 1];
  if (!s) return [0, 0];
  const arc = segmentArc(s.a, s.b, s.bulge);
  let d: Pt;
  if (arc) {
    const t = arc.start + (atStart ? 0 : arc.sweep);
    const dir = Math.sign(arc.sweep);
    d = [-Math.sin(t) * dir, Math.cos(t) * dir];
  } else d = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
  const l = Math.hypot(d[0], d[1]);
  return l < EPS ? [0, 0] : [d[0] / l, d[1] / l];
}

/** Plain points as vertices without arcs. */
export const asVertices = (points: readonly Pt[]): BulgeVertex[] =>
  points.map((p) => ({ x: p[0], y: p[1], bulge: 0 }));

// ---------- DDFiber ----------

/** A master cable oriented from End A: its trunk (without the last vertex) and its last point. */
export interface Master {
  trunk: BulgeVertex[];
  end: Pt;
}

/**
 * DDF:BuildMaster: the master turned to start at End A (the end nearer to it), the trunk without
 * its last vertex (that one sits inside the last box), or with both of a two-vertex master.
 */
export function buildMaster(vertices: readonly BulgeVertex[], endA: Pt): Master | null {
  const k = vertices.length;
  if (k < 2) return null;
  let pts: Pt[] = vertices.map(xy);
  let bulges = vertices.slice(0, k - 1).map((v) => v.bulge);
  const dist = (p: Pt) => Math.hypot(p[0] - endA[0], p[1] - endA[1]);
  if (dist(pts[k - 1] as Pt) < dist(pts[0] as Pt)) {
    pts = [...pts].reverse();
    bulges = [...bulges].reverse().map((b) => 0 - b);
  }
  const trunkPts = k > 2 ? pts.slice(0, k - 1) : pts;
  const trunkBulges = k > 2 ? [...bulges.slice(0, k - 2), 0] : [bulges[0] ?? 0, 0];
  return {
    trunk: trunkPts.map((p, i) => ({ x: p[0], y: p[1], bulge: trunkBulges[i] ?? 0 })),
    end: pts[k - 1] as Pt,
  };
}

/** DDF:PartBulge: the bulge of the first `f` (0..1 of its length) of an arc segment. */
export const partBulge = (bulge: number, f: number) =>
  Math.abs(bulge) < EPS ? 0 : Math.tan(f * Math.atan(bulge));

/** The master whose trunk is nearest to `p` (DDF:Nearest), by index. */
export function nearestMaster(masters: readonly Master[], p: Pt): number {
  let best = -1;
  let bestD = Infinity;
  masters.forEach((m, i) => {
    const near = closestOnPolyline(m.trunk, false, p);
    if (near && near.distance < bestD) {
      best = i;
      bestD = near.distance;
    }
  });
  return best;
}

/** The parameter (segment + frac) of the foot of `p` on a master's trunk, for the order. */
export function masterParam(master: Master, p: Pt): number {
  const near = closestOnPolyline(master.trunk, false, p);
  return near ? near.segment + near.frac : 0;
}

/**
 * DDF:DrawCable: End A → along the trunk to the foot of the box point → perpendicular → the box
 * point. The cable keeps the trunk's arcs (the cut arc gets its part bulge).
 */
export function fiberCable(master: Master, box: Pt, tol = 1e-4): BulgeVertex[] | null {
  const near = closestOnPolyline(master.trunk, false, box);
  if (!near) return null;
  const trunk = master.trunk;
  // At the very end the parameter is the last vertex itself (fraction 0 of no segment).
  let idx = near.segment;
  let frac = near.frac;
  if (frac >= 1 - 1e-12) {
    idx += 1;
    frac = 0;
  }
  const perp = near.point;
  const pts: Pt[] = [];
  const bulges: number[] = [];
  for (let j = 0; j <= idx && j < trunk.length; j++) {
    const v = trunk[j] as BulgeVertex;
    pts.push(xy(v));
    bulges.push(j < idx ? v.bulge : frac > tol ? partBulge(v.bulge, frac) : 0);
  }
  const last = pts[pts.length - 1] as Pt;
  if (Math.hypot(last[0] - perp[0], last[1] - perp[1]) > tol) {
    pts.push(perp, box);
    bulges.push(0, 0);
  } else {
    pts.push(box);
    bulges.splice(bulges.length - 1, 1, 0, 0);
  }
  return pts.map((p, i) => ({ x: p[0], y: p[1], bulge: bulges[i] ?? 0 }));
}

/** An object's frame for its entry point (DDF:Frame): base, rotation (radians), scales. */
export interface Frame {
  base: Pt;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

/** DDF:ToLocal: a world point as an offset in the object's frame. */
export function toLocal(f: Frame, p: Pt): Pt {
  const c = Math.cos(f.rotation);
  const s = Math.sin(f.rotation);
  const dx = p[0] - f.base[0];
  const dy = p[1] - f.base[1];
  return [(dx * c + dy * s) / (f.scaleX || 1), (dy * c - dx * s) / (f.scaleY || 1)];
}

/** DDF:ToWorld: an offset in the object's frame back to the world (rotation, scale, mirror). */
export function toWorld(f: Frame, local: Pt): Pt {
  const c = Math.cos(f.rotation);
  const s = Math.sin(f.rotation);
  const x = local[0] * f.scaleX;
  const y = local[1] * f.scaleY;
  return [f.base[0] + (x * c - y * s), f.base[1] + (x * s + y * c)];
}

// ---------- CivilPath ----------

export interface CivilSegment {
  p: Pt;
  q: Pt;
  bulge: number;
}

export interface CivilResult {
  /** The merged route pieces (two-point lines and single arcs), before they are joined. */
  lines: [Pt, Pt][];
  arcs: CivilSegment[];
  /** Total cable length (every segment) and the merged trench length, drawing units. */
  raw: number;
  total: number;
}

/**
 * CivilPath's merge (trp:snap / trp:addarc / trp:addseg / trp:merge): vertices closer than `tol`
 * snap to the first node within `tol`; identical arcs are kept once; straight segments lying on
 * the same line (both ends within `tol` of it) merge into their union.
 */
export function civilMerge(segs: readonly CivilSegment[], tol: number): CivilResult {
  const nodes: Pt[] = [];
  // trp:snap pushes new nodes on the front and returns the first in that order that is close.
  const snap = (p: Pt): Pt => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i] as Pt;
      if (Math.hypot(p[0] - n[0], p[1] - n[1]) < tol) return n;
    }
    nodes.push(p);
    return p;
  };
  interface Group {
    p0: Pt;
    u: Pt;
    intervals: { t1: number; t2: number; a: Pt; b: Pt }[];
  }
  // trp:addseg / trp:addarc search the list newest first (cons).
  const groups: Group[] = [];
  const arcs: CivilSegment[] = [];
  let raw = 0;
  const offline = (p: Pt, g: Group) =>
    Math.abs((p[0] - g.p0[0]) * g.u[1] - (p[1] - g.p0[1]) * g.u[0]);
  const proj = (p: Pt, g: Group) => (p[0] - g.p0[0]) * g.u[0] + (p[1] - g.p0[1]) * g.u[1];
  const same = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) <= 1e-9 && Math.abs(a[1] - b[1]) <= 1e-9;
  for (const s of segs) {
    raw +=
      Math.abs(s.bulge) < 1e-9
        ? Math.hypot(s.q[0] - s.p[0], s.q[1] - s.p[1])
        : segmentLength(s.p, s.q, s.bulge);
    const p = snap(s.p);
    const q = snap(s.q);
    if (same(p, q)) continue;
    if (Math.abs(s.bulge) < 1e-9) {
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (length < 1e-9) continue;
      let found: Group | undefined;
      for (let i = groups.length - 1; i >= 0 && !found; i--) {
        const g = groups[i] as Group;
        if (offline(p, g) < tol && offline(q, g) < tol) found = g;
      }
      if (found) {
        const tp = proj(p, found);
        const tq = proj(q, found);
        found.intervals.push(
          tp < tq ? { t1: tp, t2: tq, a: p, b: q } : { t1: tq, t2: tp, a: q, b: p },
        );
      } else {
        groups.push({
          p0: p,
          u: [(q[0] - p[0]) / length, (q[1] - p[1]) / length],
          intervals: [{ t1: 0, t2: length, a: p, b: q }],
        });
      }
    } else {
      let a = p;
      let b = q;
      let bulge = s.bulge;
      if (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) {
        [a, b] = [b, a];
        bulge = -bulge;
      }
      const chordHalf = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
      const dup = arcs.some(
        (x) => same(a, x.p) && same(b, x.q) && Math.abs(bulge - x.bulge) * chordHalf < tol,
      );
      if (!dup) arcs.unshift({ p: a, q: b, bulge });
    }
  }
  const lines: [Pt, Pt][] = [];
  let total = 0;
  // Groups are listed newest first, as the LISP list.
  for (const g of [...groups].reverse()) {
    const sorted = [...g.intervals].sort((x, y) => x.t1 - y.t1);
    const merged: typeof sorted = [];
    let cur = sorted[0];
    for (const iv of sorted.slice(1)) {
      if (!cur) break;
      if (iv.t1 <= cur.t2 + tol) {
        if (iv.t2 > cur.t2) cur = { t1: cur.t1, t2: iv.t2, a: cur.a, b: iv.b };
      } else {
        merged.push(cur);
        cur = iv;
      }
    }
    if (cur) merged.push(cur);
    for (const m of merged) {
      const d = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
      if (d > 1e-6) {
        lines.push([m.a, m.b]);
        total += d;
      }
    }
  }
  for (const a of arcs) total += segmentLength(a.p, a.q, a.bulge);
  return { lines, arcs, raw, total };
}

/**
 * PEDIT Multiple Join with a fuzz distance: pieces meeting end to end (within `fuzz`) become one
 * polyline; a piece is turned around when needed. Returns open polylines (closed when the chain
 * comes back to its start).
 */
export function joinPieces(
  pieces: readonly BulgeVertex[][],
  fuzz: number,
): { vertices: BulgeVertex[]; closed: boolean }[] {
  const left = pieces.map((p) => p.map((v) => ({ ...v })));
  const out: { vertices: BulgeVertex[]; closed: boolean }[] = [];
  const near = (a: BulgeVertex, b: BulgeVertex) => Math.hypot(a.x - b.x, a.y - b.y) <= fuzz + 1e-9;
  /** End to end: the last vertex of `a` meets the first of `b`. */
  const glue = (a: BulgeVertex[], b: BulgeVertex[]): BulgeVertex[] => [
    ...a.slice(0, -1),
    { ...(a[a.length - 1] as BulgeVertex), bulge: (b[0] as BulgeVertex).bulge },
    ...b.slice(1),
  ];
  while (left.length > 0) {
    let chain = left.shift() as BulgeVertex[];
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const piece = left[i] as BulgeVertex[];
        const head = chain[0] as BulgeVertex;
        const tail = chain[chain.length - 1] as BulgeVertex;
        const pHead = piece[0] as BulgeVertex;
        const pTail = piece[piece.length - 1] as BulgeVertex;
        let joined: BulgeVertex[] | null = null;
        if (near(tail, pHead)) joined = glue(chain, piece);
        else if (near(tail, pTail)) joined = glue(chain, reverseVertices(piece));
        else if (near(head, pTail)) joined = glue(piece, chain);
        else if (near(head, pHead)) joined = glue(reverseVertices(piece), chain);
        if (joined) {
          chain = joined;
          left.splice(i, 1);
          grew = true;
          break;
        }
      }
    }
    const first = chain[0] as BulgeVertex;
    const last = chain[chain.length - 1] as BulgeVertex;
    if (chain.length > 3 && near(first, last)) {
      out.push({ vertices: chain.slice(0, -1), closed: true });
    } else out.push({ vertices: chain, closed: false });
  }
  return out;
}

/** A polyline run the other way: its arcs keep their shape (bulges move and change sign). */
export function reverseVertices(vertices: readonly BulgeVertex[]): BulgeVertex[] {
  const n = vertices.length;
  return vertices.map((_, i) => {
    const v = vertices[n - 1 - i] as BulgeVertex;
    const before = vertices[n - 2 - i];
    return { x: v.x, y: v.y, bulge: before ? 0 - before.bulge : 0 };
  });
}

// ---------- MyFillet: FILLET Polyline ----------

/**
 * FILLET Polyline with TRIMMODE 1 (MyFillet runs it on every polyline): every vertex between two
 * straight segments gets an arc of `radius`; an arc that already joins two straight segments is
 * an earlier fillet and is replaced (AutoCAD). Corners whose segments are too short stay.
 * Radius 0 leaves the polyline as it is.
 */
export function filletVertices(
  vertices: readonly BulgeVertex[],
  closed: boolean,
  radius: number,
): { vertices: BulgeVertex[]; filleted: number; tooShort: number } {
  let vs = vertices
    .map((v) => ({ ...v }))
    .filter(
      (v, i, all) =>
        i === 0 ||
        Math.hypot(v.x - (all[i - 1] as BulgeVertex).x, v.y - (all[i - 1] as BulgeVertex).y) > EPS,
    );
  if (closed && vs.length > 2) {
    const a = vs[0] as BulgeVertex;
    const b = vs[vs.length - 1] as BulgeVertex;
    if (Math.hypot(a.x - b.x, a.y - b.y) <= EPS) vs = vs.slice(0, -1);
  }
  if (!(radius > 0) || vs.length < 3) return { vertices: vs, filleted: 0, tooShort: 0 };
  // Earlier fillets: an arc between two lines goes back to the lines' corner.
  vs = unfillet(vs, closed);
  const n = vs.length;
  const out: BulgeVertex[] = [];
  let filleted = 0;
  let tooShort = 0;
  const bulgeAt = (i: number) => (vs[((i % n) + n) % n] as BulgeVertex).bulge;
  for (let i = 0; i < n; i++) {
    const v = vs[i] as BulgeVertex;
    const hasPrev = closed || i > 0;
    const hasNext = closed || i < n - 1;
    if (!hasPrev || !hasNext || Math.abs(bulgeAt(i - 1)) > EPS || Math.abs(v.bulge) > EPS) {
      out.push({ ...v });
      continue;
    }
    const a = vs[(i - 1 + n) % n] as BulgeVertex;
    const b = vs[(i + 1) % n] as BulgeVertex;
    const la = Math.hypot(a.x - v.x, a.y - v.y);
    const lb = Math.hypot(b.x - v.x, b.y - v.y);
    const u1: Pt = [(a.x - v.x) / la, (a.y - v.y) / la];
    const u2: Pt = [(b.x - v.x) / lb, (b.y - v.y) / lb];
    const theta = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
    if (theta < 1e-6 || Math.PI - theta < 1e-6) {
      out.push({ ...v });
      continue;
    }
    const tangent = radius / Math.tan(theta / 2);
    // The neighbour corners may take a part of the same segment: AutoCAD needs both to fit.
    const needA = tangent + (hasCorner(vs, closed, i - 1) ? cornerTangent(vs, i - 1, radius) : 0);
    const needB = tangent + (hasCorner(vs, closed, i + 1) ? cornerTangent(vs, i + 1, radius) : 0);
    if (needA > la + 1e-9 || needB > lb + 1e-9) {
      tooShort++;
      out.push({ ...v });
      continue;
    }
    const t1: BulgeVertex = { x: v.x + u1[0] * tangent, y: v.y + u1[1] * tangent, bulge: 0 };
    const t2: BulgeVertex = { x: v.x + u2[0] * tangent, y: v.y + u2[1] * tangent, bulge: 0 };
    // The arc turns the way the corner turns: left (counter-clockwise) when a → v → b turns left.
    const turn = (v.x - a.x) * (b.y - v.y) - (v.y - a.y) * (b.x - v.x);
    const sweep = Math.PI - theta;
    t1.bulge = Math.tan(sweep / 4) * (turn > 0 ? 1 : -1);
    out.push(t1, t2);
    filleted++;
  }
  return { vertices: out, filleted, tooShort };
}

/** Whether vertex i (wrapped) is a corner between two straight segments. */
function hasCorner(vs: readonly BulgeVertex[], closed: boolean, i: number): boolean {
  const n = vs.length;
  if (!closed && (i <= 0 || i >= n - 1)) return false;
  const k = ((i % n) + n) % n;
  const prev = vs[(k - 1 + n) % n] as BulgeVertex;
  return Math.abs(prev.bulge) <= EPS && Math.abs((vs[k] as BulgeVertex).bulge) <= EPS;
}

function cornerTangent(vs: readonly BulgeVertex[], i: number, radius: number): number {
  const n = vs.length;
  const k = ((i % n) + n) % n;
  const v = vs[k] as BulgeVertex;
  const a = vs[(k - 1 + n) % n] as BulgeVertex;
  const b = vs[(k + 1) % n] as BulgeVertex;
  const la = Math.hypot(a.x - v.x, a.y - v.y);
  const lb = Math.hypot(b.x - v.x, b.y - v.y);
  if (la < EPS || lb < EPS) return 0;
  const cos = ((a.x - v.x) * (b.x - v.x) + (a.y - v.y) * (b.y - v.y)) / (la * lb);
  const theta = Math.acos(Math.max(-1, Math.min(1, cos)));
  if (theta < 1e-6 || Math.PI - theta < 1e-6) return 0;
  return radius / Math.tan(theta / 2);
}

/** An arc segment between two straight segments (an earlier fillet) back to the lines' corner. */
function unfillet(vs: BulgeVertex[], closed: boolean): BulgeVertex[] {
  let out = vs;
  let changed = true;
  while (changed) {
    changed = false;
    const n = out.length;
    for (let i = 0; i < n; i++) {
      const v = out[i] as BulgeVertex;
      if (Math.abs(v.bulge) <= EPS) continue;
      if (!closed && (i === 0 || i + 1 >= n - 1)) continue;
      const prev = out[(i - 1 + n) % n] as BulgeVertex;
      const next = out[(i + 1) % n] as BulgeVertex;
      const after = out[(i + 2) % n] as BulgeVertex;
      if (Math.abs(prev.bulge) > EPS || Math.abs(next.bulge) > EPS) continue;
      const corner = lineMeet([prev.x, prev.y], [v.x, v.y], [next.x, next.y], [after.x, after.y]);
      if (!corner) continue;
      // Only a tangent arc (a fillet): the arc's sweep equals the turn between the lines.
      const turnA = Math.atan2(v.y - prev.y, v.x - prev.x);
      const turnB = Math.atan2(after.y - next.y, after.x - next.x);
      let turn = turnB - turnA;
      while (turn > Math.PI) turn -= 2 * Math.PI;
      while (turn < -Math.PI) turn += 2 * Math.PI;
      if (Math.abs(turn - 4 * Math.atan(v.bulge)) > 1e-4) continue;
      const replaced = { x: corner[0], y: corner[1], bulge: 0 };
      out = [...out];
      if (i + 1 < n) out.splice(i, 2, replaced);
      else {
        out.splice(i, 1, replaced);
        out.splice(0, 1);
      }
      changed = true;
      break;
    }
  }
  return out;
}

function lineMeet(a1: Pt, a2: Pt, b1: Pt, b2: Pt): Pt | null {
  const r: Pt = [a2[0] - a1[0], a2[1] - a1[1]];
  const s: Pt = [b2[0] - b1[0], b2[1] - b1[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((b1[0] - a1[0]) * s[1] - (b1[1] - a1[1]) * s[0]) / den;
  return [a1[0] + r[0] * t, a1[1] + r[1] * t];
}

// ---------- ExplodeM ----------

/** One primitive of a polyline: a line, or an arc (centre, radius, degrees counter-clockwise). */
export type Primitive =
  | { kind: 'line'; points: [Pt, Pt] }
  | { kind: 'arc'; center: Pt; r: number; start: number; end: number; a: Pt; b: Pt; bulge: number };

/** EXPLODE of a polyline: its segments as lines and arcs. */
export function polylinePrimitives(vertices: readonly BulgeVertex[], closed: boolean): Primitive[] {
  return segments(vertices, closed)
    .filter((s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) > EPS)
    .map((s): Primitive => {
      const arc = segmentArc(s.a, s.b, s.bulge);
      if (!arc) return { kind: 'line', points: [s.a, s.b] };
      // An arc is counter-clockwise: a clockwise segment runs from its end.
      const deg = (r: number) => (r * 180) / Math.PI;
      const from = arc.sweep > 0 ? arc.start : arc.start + arc.sweep;
      let start = deg(from) % 360;
      if (start < 0) start += 360;
      return {
        kind: 'arc',
        center: arc.center,
        r: arc.r,
        start,
        end: start + deg(Math.abs(arc.sweep)),
        a: s.a,
        b: s.b,
        bulge: s.bulge,
      };
    });
}

// ---------- OA (Object Align) ----------

/**
 * Where OA puts the objects for a cursor: the base point goes to the curve's closest point,
 * moved `offset` × `fac` toward the cursor, and the objects turn to the direction from that point
 * to the cursor, plus `rotation`, minus 90° (so «up» faces away from the curve).
 */
export function alignPlacement(
  onCurve: Pt,
  cursor: Pt,
  fac: number,
  offset: number,
  rotation: number,
): { at: Pt; angle: number } | null {
  const dx = cursor[0] - onCurve[0];
  const dy = cursor[1] - onCurve[1];
  const d = Math.hypot(dx, dy);
  if (d < 1e-8) return null;
  const k = (fac * offset) / d;
  return {
    at: [onCurve[0] + dx * k, onCurve[1] + dy * k],
    angle: Math.atan2(dy, dx) + rotation - Math.PI / 2,
  };
}

/** OA's step size: half the selection's height (its width when flat, 1 for a point). */
export function alignFactor(box: {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}): number {
  const fac = (box.maxY - box.minY) / 2;
  if (Math.abs(fac) > 1e-8) return fac;
  if (Math.abs(box.maxX - box.minX) < 1e-8 && Math.abs(box.maxY - box.minY) < 1e-8) return 1;
  return (box.maxX - box.minX) / 2;
}

// ---------- LABELMACHINE ----------

export type HeadMode = 'Start' | 'End';

/**
 * lmv2:pt-at: the point `d` along the polyline from its head; a negative `d` goes beyond the head
 * on the straight extension of the line's end.
 */
export function labelPoint(
  vertices: readonly BulgeVertex[],
  closed: boolean,
  d: number,
  mode: HeadMode,
): Pt {
  const length = polylineLength(vertices, closed);
  const head =
    mode === 'Start'
      ? (vertices[0] as BulgeVertex)
      : (vertices[closed ? 0 : vertices.length - 1] as BulgeVertex);
  if (d < 0) {
    const dir = directionAt(vertices, mode === 'Start');
    if (dir[0] === 0 && dir[1] === 0) return [head.x, head.y];
    const out: Pt = mode === 'Start' ? [-dir[0], -dir[1]] : dir;
    return [head.x + -d * out[0], head.y + -d * out[1]];
  }
  const along = Math.min(d, length);
  return pointAtDistance(vertices, closed, mode === 'Start' ? along : length - along);
}

/** lmv2:head-mode: the head is the end FARTHER from the reference elements. */
export function headMode(start: Pt, end: Pt, refs: readonly Pt[]): HeadMode {
  const minDist = (p: Pt) => Math.min(...refs.map((r) => Math.hypot(p[0] - r[0], p[1] - r[1])));
  return minDist(start) < minDist(end) ? 'End' : 'Start';
}

/**
 * lmv2:find-len: a length like 0m / 140m / 12.5m in a text: [start, digits length] (0-based), or
 * null. «3.5mm» is not a length (an m followed by a letter).
 */
export function findLength(s: string): [number, number] | null {
  const digit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
  const letter = (c: string | undefined) => c !== undefined && /\p{L}/u.test(c);
  let i = 0;
  while (i < s.length) {
    if (digit(s[i])) {
      const st = i;
      let j = i;
      while (j < s.length && (digit(s[j]) || s[j] === '.')) j++;
      if (
        j < s.length &&
        (s[j] === 'm' || s[j] === 'M') &&
        (j === s.length - 1 || !letter(s[j + 1]))
      ) {
        return [st, j - st];
      }
      i = j;
    } else i++;
  }
  return null;
}

/**
 * lmv2:update-lengths: the length written in a label: decimals dropped, rounded UP to a multiple
 * of 5, plus `add`, rounded (fix (+ 0.5 …)).
 */
export function labelLength(length: number, add: number): number {
  const q = Math.trunc(length);
  // (* 5 (/ (+ q 4) 5)) with integers: round up to a multiple of 5.
  const up = 5 * Math.trunc((q + 4) / 5);
  return Math.trunc(0.5 + up + add);
}

/** The text with its length number replaced (only the digits change). */
export function replaceLength(s: string, value: number): string | null {
  const at = findLength(s);
  if (!at) return null;
  return `${s.slice(0, at[0])}${value}${s.slice(at[0] + at[1])}`;
}

/** lmv2:strip-s: «SMOF Cables» → «SMOF Cable». */
export const stripS = (s: string) =>
  s.length > 1 && s[s.length - 1]?.toUpperCase() === 'S' ? s.slice(0, -1) : s;

/** A line definition of LABELMACHINE Mode 2: the name ($ = count) and the cables inside one way. */
export interface LabelDefinition {
  layer: string;
  name: string;
  fibers: { count: number; text: string }[];
}

/** Mode 2's label: way lines (by definition order) then cable lines, joined with new lines. */
export function labelText(
  defs: readonly LabelDefinition[],
  counts: ReadonlyMap<string, number>,
): string | null {
  const names: [string, number][] = [];
  const fibs: [string, number][] = [];
  const acc = (list: [string, number][], key: string, n: number) => {
    const hit = list.find((x) => x[0] === key);
    if (hit) hit[1] += n;
    else list.push([key, n]);
  };
  for (const d of defs) {
    const c = counts.get(d.layer.toUpperCase());
    if (c === undefined) continue;
    acc(names, d.name, c);
    for (const f of d.fibers) acc(fibs, f.text, f.count * c);
  }
  const lines = [
    ...names.map(([name, n]) => name.split('$').join(String(n))),
    ...fibs.map(([text, n]) => `${n}*${text}${n > 1 ? 's' : ''}`),
  ];
  return lines.length > 0 ? lines.join('\n') : null;
}

// ---------- ADD ----------

/** add:fmt: every «$» becomes the number; without «$» the number is appended. */
export function numberText(pattern: string, n: number): string {
  return pattern.includes('$') ? pattern.split('$').join(String(n)) : `${pattern}${n}`;
}

// ---------- TL ----------

/** AutoCAD's rtos with the default 4 decimals (LUPREC), as TL's alert shows it. */
export function rtos(value: number, decimals = 4): string {
  return value.toFixed(decimals);
}
