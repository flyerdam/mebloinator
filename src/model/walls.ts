// Turns the room sketch (interior outline + partition lines) into solid walls and floor areas.
//
// The sketch is treated as a planar graph. Tracing its faces tells, for every wall line, which
// side is inside the room. Outer walls grow outwards from the drawn (interior) line, so drawn
// dimensions stay what you measure with a tape inside the room. Partitions are centred.
import { add, cross, dist, norm, perp, scale, sub, type Vec } from "../sketch/geometry";
import type { Id, Sketch, SketchLine } from "../sketch/types";
import type { RoomSettings } from "./project";

export type WallKind = "exterior" | "partition";

export interface WallSolid {
  line: Id;
  kind: WallKind;
  thickness: number;
  /** Extent of the wall across its line, as offsets along the left normal of p1→p2. */
  lo: number;
  hi: number;
  /** Footprint: [p1 lo side, p2 lo side, p2 hi side, p1 hi side]. */
  footprint: Vec[];
}

export interface RoomGeometry {
  walls: WallSolid[];
  /** Enclosed areas (room interiors), as polygons. */
  floors: Vec[][];
}

interface HalfEdge {
  key: string;
  line: SketchLine;
  from: Id;
  to: Id;
  angle: number;
}

/** Minimum enclosed area that counts as a room, mm² (filters numerical noise). */
const MIN_AREA = 1;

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
        // remove the duplicate neighbour too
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

export function wallThickness(line: SketchLine, kind: WallKind, settings: RoomSettings): number {
  return line.thickness ?? (kind === "exterior" ? settings.exteriorThickness : settings.partitionThickness);
}

export function buildRoomGeometry(s: Sketch, settings: RoomSettings): RoomGeometry {
  const lines = Object.values(s.lines).filter(
    (l) => !l.construction && l.p1 !== l.p2 && s.points[l.p1] && s.points[l.p2] && dist(s.points[l.p1], s.points[l.p2]) > 1e-6,
  );

  // ---- half-edges, sorted by angle around each vertex ----
  const outgoing = new Map<Id, HalfEdge[]>();
  const halfEdges = new Map<string, HalfEdge>();
  for (const l of lines) {
    for (const [from, to, dir] of [[l.p1, l.p2, 0], [l.p2, l.p1, 1]] as const) {
      const a = s.points[from];
      const b = s.points[to];
      const he: HalfEdge = { key: `${l.id}:${dir}`, line: l, from, to, angle: Math.atan2(b.y - a.y, b.x - a.x) };
      halfEdges.set(he.key, he);
      if (!outgoing.has(from)) outgoing.set(from, []);
      outgoing.get(from)!.push(he);
    }
  }
  for (const list of outgoing.values()) list.sort((a, b) => a.angle - b.angle);

  const twinKey = (h: HalfEdge) => `${h.line.id}:${h.key.endsWith(":0") ? 1 : 0}`;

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
  const extent = new Map<Id, { kind: WallKind; thickness: number; lo: number; hi: number }>();
  for (const l of lines) {
    const leftInside = (faceArea.get(`${l.id}:0`) ?? 0) > MIN_AREA;
    const rightInside = (faceArea.get(`${l.id}:1`) ?? 0) > MIN_AREA;
    const kind: WallKind = leftInside !== rightInside ? "exterior" : "partition";
    const t = wallThickness(l, kind, settings);
    if (kind === "exterior") extent.set(l.id, leftInside ? { kind, thickness: t, lo: -t, hi: 0 } : { kind, thickness: t, lo: 0, hi: t });
    else extent.set(l.id, { kind, thickness: t, lo: -t / 2, hi: t / 2 });
  }

  // ---- corners: intersect neighbouring wall faces around every vertex ----
  // corners.get(`${line}:${end}`) = { lo, hi } points at that end (end 0 = p1, 1 = p2)
  const corners = new Map<string, { lo?: Vec; hi?: Vec }>();
  const setCorner = (line: Id, end: 0 | 1, side: "lo" | "hi", p: Vec) => {
    const k = `${line}:${end}`;
    if (!corners.has(k)) corners.set(k, {});
    corners.get(k)![side] = p;
  };

  for (const [vid, around] of outgoing) {
    const v = s.points[vid];
    // For each outgoing wall: direction, left/right boundary lines (in outgoing orientation).
    const info = around.map((h) => {
      const ex = extent.get(h.line.id)!;
      const end: 0 | 1 = h.line.p1 === vid ? 0 : 1;
      const dir = norm(sub(s.points[h.to], v));
      const n = perp(dir);
      // Offsets along the outgoing left normal. At p2 the normal flips, so lo/hi swap and negate.
      const leftOff = end === 0 ? ex.hi : -ex.lo;
      const rightOff = end === 0 ? ex.lo : -ex.hi;
      return {
        h,
        end,
        dir,
        left: add(v, scale(n, leftOff)),
        right: add(v, scale(n, rightOff)),
        // which stored side each boundary corresponds to
        leftSide: (end === 0 ? "hi" : "lo") as "lo" | "hi",
        rightSide: (end === 0 ? "lo" : "hi") as "lo" | "hi",
        thickness: ex.thickness,
      };
    });
    if (info.length === 1) {
      const a = info[0];
      setCorner(a.h.line.id, a.end, a.leftSide, a.left);
      setCorner(a.h.line.id, a.end, a.rightSide, a.right);
      continue;
    }
    for (let i = 0; i < info.length; i++) {
      const a = info[i];
      const b = info[(i + 1) % info.length];
      // a's left face and b's right face both look into the wedge between them.
      let p = lineIntersection(a.left, a.dir, b.right, b.dir);
      const limit = 4 * Math.max(a.thickness, b.thickness, 1);
      if (p && dist(p, v) > limit) p = null;
      setCorner(a.h.line.id, a.end, a.leftSide, p ?? a.left);
      setCorner(b.h.line.id, b.end, b.rightSide, p ?? b.right);
    }
  }

  const walls: WallSolid[] = lines.map((l) => {
    const ex = extent.get(l.id)!;
    const a = s.points[l.p1];
    const b = s.points[l.p2];
    const n = perp(norm(sub(b, a)));
    const c0 = corners.get(`${l.id}:0`) ?? {};
    const c1 = corners.get(`${l.id}:1`) ?? {};
    const footprint = [
      c0.lo ?? add(a, scale(n, ex.lo)),
      c1.lo ?? add(b, scale(n, ex.lo)),
      c1.hi ?? add(b, scale(n, ex.hi)),
      c0.hi ?? add(a, scale(n, ex.hi)),
    ];
    return { line: l.id, kind: ex.kind, thickness: ex.thickness, lo: ex.lo, hi: ex.hi, footprint };
  });

  return { walls, floors };
}
