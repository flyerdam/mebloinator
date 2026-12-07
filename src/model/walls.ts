// Turns the room sketch (interior outline + partition lines) into solid walls, openings and floors.
//
// The sketch is treated as a planar graph. A wall line is split wherever another wall ends on it
// (a T-junction), so partitions divide the room into separate areas. Tracing the graph's faces
// tells, for every wall run, which side is inside the room: outer walls grow outwards from the
// drawn (interior) line, so drawn dimensions stay what you measure with a tape inside the room;
// partitions are centred. A wall can override this with an explicit alignment.
import { add, cross, dist, dot, norm, perp, scale, sub, type Vec } from "../sketch/geometry";
import type { Id, Opening, Sketch, SketchLine } from "../sketch/types";
import type { RoomSettings } from "./project";

export type WallKind = "exterior" | "partition";

/** One straight run of wall between two graph vertices (a whole line, or part of a split line). */
export interface WallRun {
  key: string;
  line: Id;
  kind: WallKind;
  thickness: number;
  /** Extent of the wall across its line, as offsets along the left normal of p1→p2. */
  lo: number;
  hi: number;
  /** Mitred footprint: [start lo side, end lo side, end hi side, start hi side]. */
  footprint: Vec[];
  /** Along-line range of the run, mm from the line's p1. */
  s0: number;
  s1: number;
}

/** Full-height part of a wall, as drawn on the plan and extruded in 3D. */
export interface WallSolid {
  key: string;
  line: Id;
  kind: WallKind;
  footprint: Vec[];
}

export interface OpeningGeometry {
  opening: Opening;
  /** Wall body across the opening (for the plan symbol and the sill/lintel in 3D). */
  footprint: Vec[];
  /** Opening edges on the drawn wall line, ordered along the line. */
  a: Vec;
  b: Vec;
  /** Wall direction p1→p2 and its left normal. */
  dir: Vec;
  normal: Vec;
  lo: number;
  hi: number;
}

export interface RoomGeometry {
  runs: WallRun[];
  solids: WallSolid[];
  openings: OpeningGeometry[];
  /** Enclosed areas (room interiors), as polygons. */
  floors: Vec[][];
}

interface SubEdge {
  key: string;
  line: SketchLine;
  from: Id;
  to: Id;
  s0: number;
  s1: number;
}

interface HalfEdge {
  key: string;
  edge: SubEdge;
  from: Id;
  to: Id;
  angle: number;
  forward: boolean;
}

/** Minimum enclosed area that counts as a room, mm² (filters numerical noise). */
const MIN_AREA = 1;
/** How close (mm) a wall end must be to another wall to count as a T-junction. */
const JOIN_TOLERANCE = 0.5;

function signedArea(poly: Vec[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) a += cross(poly[i], poly[(i + 1) % poly.length]);
  return a / 2;
}

/** Drop out-and-back spikes that dangling walls leave in a face boundary. */
function removeSpikes(ids: Id[]): Id[] {
  const out = [...ids];
  let changed = true;
  while (changed && out.length > 2) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const prev = out[(i - 1 + out.length) % out.length];
      const next = out[(i + 1) % out.length];
      if (prev === next) {
        out.splice(i, 1);
        const j = out.indexOf(next, Math.max(0, i - 1));
        if (j >= 0 && out.length > 2) out.splice(j, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}

function lineIntersection(p: Vec, d: Vec, q: Vec, e: Vec): Vec | null {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross(sub(q, p), e) / den;
  return add(p, scale(d, t));
}

/** Keep the part of a polygon whose coordinate along `dir` (from `origin`) lies in [a, b]. */
export function clipSlab(poly: Vec[], origin: Vec, dir: Vec, a: number, b: number): Vec[] {
  const clipHalf = (pts: Vec[], keep: (s: number) => boolean, edge: number) => {
    const out: Vec[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const sp = dot(sub(p, origin), dir);
      const sq = dot(sub(q, origin), dir);
      if (keep(sp)) out.push(p);
      if (keep(sp) !== keep(sq)) {
        const t = (edge - sp) / (sq - sp);
        out.push(add(p, scale(sub(q, p), t)));
      }
    }
    return out;
  };
  let out = poly;
  if (Number.isFinite(a)) out = clipHalf(out, (s) => s >= a, a);
  if (Number.isFinite(b) && out.length) out = clipHalf(out, (s) => s <= b, b);
  return out;
}

export function wallThickness(line: SketchLine, kind: WallKind, settings: RoomSettings): number {
  return line.thickness ?? (kind === "exterior" ? settings.exteriorThickness : settings.partitionThickness);
}

/** Along-line span (mm from line.p1) of an opening, or null if its points are missing. */
function openingSpan(s: Sketch, o: Opening): [number, number] | null {
  const l = s.lines[o.line];
  const a = s.points[o.p1];
  const b = s.points[o.p2];
  if (!l || !a || !b || !s.points[l.p1] || !s.points[l.p2]) return null;
  const p1 = s.points[l.p1];
  const d = norm(sub(s.points[l.p2], p1));
  const sa = dot(sub(a, p1), d);
  const sb = dot(sub(b, p1), d);
  return sa <= sb ? [sa, sb] : [sb, sa];
}

export function buildRoomGeometry(s: Sketch, settings: RoomSettings): RoomGeometry {
  const lines = Object.values(s.lines).filter(
    (l) => !l.construction && l.p1 !== l.p2 && s.points[l.p1] && s.points[l.p2] && dist(s.points[l.p1], s.points[l.p2]) > 1e-6,
  );

  // ---- split lines where other walls end on them (T-junctions) ----
  const wallEnds = new Set<Id>();
  for (const l of lines) wallEnds.add(l.p1).add(l.p2);
  const subEdges: SubEdge[] = [];
  for (const l of lines) {
    const a = s.points[l.p1];
    const b = s.points[l.p2];
    const len = dist(a, b);
    const d = norm(sub(b, a));
    const cuts: { s: number; id: Id }[] = [];
    for (const id of wallEnds) {
      if (id === l.p1 || id === l.p2) continue;
      const p = s.points[id];
      const t = dot(sub(p, a), d);
      if (t > JOIN_TOLERANCE && t < len - JOIN_TOLERANCE && Math.abs(cross(d, sub(p, a))) < JOIN_TOLERANCE) cuts.push({ s: t, id });
    }
    cuts.sort((x, y) => x.s - y.s);
    const stops = [{ s: 0, id: l.p1 }, ...cuts, { s: len, id: l.p2 }];
    for (let i = 0; i + 1 < stops.length; i++) {
      subEdges.push({ key: `${l.id}~${i}`, line: l, from: stops[i].id, to: stops[i + 1].id, s0: stops[i].s, s1: stops[i + 1].s });
    }
  }

  // ---- half-edges, sorted by angle around each vertex ----
  const outgoing = new Map<Id, HalfEdge[]>();
  const halfEdges = new Map<string, HalfEdge>();
  for (const e of subEdges) {
    for (const forward of [true, false]) {
      const from = forward ? e.from : e.to;
      const to = forward ? e.to : e.from;
      const a = s.points[from];
      const b = s.points[to];
      const he: HalfEdge = { key: `${e.key}:${forward ? 0 : 1}`, edge: e, from, to, forward, angle: Math.atan2(b.y - a.y, b.x - a.x) };
      halfEdges.set(he.key, he);
      if (!outgoing.has(from)) outgoing.set(from, []);
      outgoing.get(from)!.push(he);
    }
  }
  for (const list of outgoing.values()) list.sort((a, b) => a.angle - b.angle);
  const twinKey = (h: HalfEdge) => `${h.edge.key}:${h.forward ? 1 : 0}`;

  // ---- faces: walk with the face on the left (next = first edge clockwise from the twin) ----
  const faceArea = new Map<string, number>();
  const floors: Vec[][] = [];
  const visited = new Set<string>();
  for (const start of halfEdges.values()) {
    if (visited.has(start.key)) continue;
    const loop: HalfEdge[] = [];
    let h = start;
    for (let guard = 0; guard < 100000 && !visited.has(h.key); guard++) {
      visited.add(h.key);
      loop.push(h);
      const around = outgoing.get(h.to)!;
      const i = around.findIndex((x) => x.key === twinKey(h));
      h = around[(i - 1 + around.length) % around.length];
    }
    const ids = removeSpikes(loop.map((x) => x.from));
    const poly = ids.map((id) => s.points[id]);
    const area = ids.length >= 3 ? signedArea(poly) : 0;
    for (const x of loop) faceArea.set(x.key, area);
    if (area > MIN_AREA) floors.push(poly.map((p) => ({ x: p.x, y: p.y })));
  }

  // ---- which side is inside: decides wall kind and extent ----
  const extent = new Map<string, { kind: WallKind; thickness: number; lo: number; hi: number }>();
  for (const e of subEdges) {
    const leftInside = (faceArea.get(`${e.key}:0`) ?? 0) > MIN_AREA;
    const rightInside = (faceArea.get(`${e.key}:1`) ?? 0) > MIN_AREA;
    const kind: WallKind = leftInside !== rightInside ? "exterior" : "partition";
    const t = wallThickness(e.line, kind, settings);
    let lo: number;
    let hi: number;
    const align = e.line.align ?? (kind === "exterior" ? (leftInside ? "right" : "left") : "center");
    if (align === "left") [lo, hi] = [0, t];
    else if (align === "right") [lo, hi] = [-t, 0];
    else [lo, hi] = [-t / 2, t / 2];
    extent.set(e.key, { kind, thickness: t, lo, hi });
  }

  // ---- corners: intersect neighbouring wall faces around every vertex ----
  const corners = new Map<string, { lo?: Vec; hi?: Vec }>();
  const setCorner = (key: string, end: 0 | 1, side: "lo" | "hi", p: Vec) => {
    const k = `${key}:${end}`;
    if (!corners.has(k)) corners.set(k, {});
    corners.get(k)![side] = p;
  };

  for (const [vid, around] of outgoing) {
    const v = s.points[vid];
    const info = around.map((h) => {
      const ex = extent.get(h.edge.key)!;
      const end: 0 | 1 = h.forward ? 0 : 1;
      const dir = norm(sub(s.points[h.to], v));
      const n = perp(dir);
      // Offsets along the outgoing left normal. Leaving from the far end flips the normal.
      const leftOff = h.forward ? ex.hi : -ex.lo;
      const rightOff = h.forward ? ex.lo : -ex.hi;
      return {
        key: h.edge.key,
        end,
        dir,
        left: add(v, scale(n, leftOff)),
        right: add(v, scale(n, rightOff)),
        leftSide: (h.forward ? "hi" : "lo") as "lo" | "hi",
        rightSide: (h.forward ? "lo" : "hi") as "lo" | "hi",
        thickness: ex.thickness,
      };
    });
    if (info.length === 1) {
      const a = info[0];
      setCorner(a.key, a.end, a.leftSide, a.left);
      setCorner(a.key, a.end, a.rightSide, a.right);
      continue;
    }
    for (let i = 0; i < info.length; i++) {
      const a = info[i];
      const b = info[(i + 1) % info.length];
      // a's left face and b's right face both look into the wedge between them.
      let p = lineIntersection(a.left, a.dir, b.right, b.dir);
      const limit = 4 * Math.max(a.thickness, b.thickness, 1);
      if (p && dist(p, v) > limit) p = null;
      setCorner(a.key, a.end, a.leftSide, p ?? a.left);
      setCorner(b.key, b.end, b.rightSide, p ?? b.right);
    }
  }

  const runs: WallRun[] = subEdges.map((e) => {
    const ex = extent.get(e.key)!;
    const a = s.points[e.from];
    const b = s.points[e.to];
    const n = perp(norm(sub(b, a)));
    const c0 = corners.get(`${e.key}:0`) ?? {};
    const c1 = corners.get(`${e.key}:1`) ?? {};
    const footprint = [
      c0.lo ?? add(a, scale(n, ex.lo)),
      c1.lo ?? add(b, scale(n, ex.lo)),
      c1.hi ?? add(b, scale(n, ex.hi)),
      c0.hi ?? add(a, scale(n, ex.hi)),
    ];
    return { key: e.key, line: e.line.id, kind: ex.kind, thickness: ex.thickness, lo: ex.lo, hi: ex.hi, footprint, s0: e.s0, s1: e.s1 };
  });

  // ---- cut openings out of the runs ----
  const spansByLine = new Map<Id, { o: Opening; a: number; b: number }[]>();
  for (const o of Object.values(s.openings ?? {})) {
    const span = openingSpan(s, o);
    if (!span) continue;
    if (!spansByLine.has(o.line)) spansByLine.set(o.line, []);
    spansByLine.get(o.line)!.push({ o, a: span[0], b: span[1] });
  }

  const solids: WallSolid[] = [];
  const openings: OpeningGeometry[] = [];
  const placed = new Set<Id>();
  for (const r of runs) {
    const line = s.lines[r.line];
    const origin = s.points[line.p1];
    const dir = norm(sub(s.points[line.p2], origin));
    const normal = perp(dir);
    const spans = (spansByLine.get(r.line) ?? []).filter((sp) => sp.b > r.s0 && sp.a < r.s1).sort((x, y) => x.a - y.a);
    // Run ends keep their mitres: clip with ±∞ there.
    const lim = (v: number, end: number, inf: number) => (Math.abs(v - end) < 1e-9 ? inf : v);
    let cursor = r.s0;
    let part = 0;
    for (const sp of spans) {
      const a = Math.max(sp.a, r.s0);
      const b = Math.min(sp.b, r.s1);
      if (a > cursor) {
        const fp = clipSlab(r.footprint, origin, dir, lim(cursor, r.s0, -Infinity), a);
        if (fp.length >= 3) solids.push({ key: `${r.key}/${part++}`, line: r.line, kind: r.kind, footprint: fp });
      }
      if (!placed.has(sp.o.id)) {
        placed.add(sp.o.id);
        const fp = clipSlab(r.footprint, origin, dir, lim(a, r.s0, -Infinity), lim(b, r.s1, Infinity));
        openings.push({
          opening: sp.o,
          footprint: fp,
          a: add(origin, scale(dir, sp.a)),
          b: add(origin, scale(dir, sp.b)),
          dir,
          normal,
          lo: r.lo,
          hi: r.hi,
        });
      }
      cursor = Math.max(cursor, b);
    }
    if (cursor < r.s1) {
      const fp = clipSlab(r.footprint, origin, dir, lim(cursor, r.s0, -Infinity), Infinity);
      if (fp.length >= 3) solids.push({ key: `${r.key}/${part++}`, line: r.line, kind: r.kind, footprint: fp });
    }
  }

  return { runs, solids, openings, floors };
}
