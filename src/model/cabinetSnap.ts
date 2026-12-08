// Where a cabinet goes when it is placed or dragged: against the nearest wall face, with its
// edges snapping to wall ends, neighbouring cabinets and window/door jambs.
import { add, dist, dot, norm, perp, pointInPolygon, scale, sub, type Vec } from "../sketch/geometry";
import type { Id, Sketch } from "../sketch/types";
import { cabinetPose, cabinetTop, footprint, frontExtra, toPlan, wallSnapStops, type Cabinet, type KitchenSettings, type Placement, type WallAttachment } from "./cabinets";
import type { RoomGeometry } from "./walls";

export interface CabinetTarget {
  attach?: WallAttachment;
  place: Placement;
  /** Edge snapped to something (for feedback). */
  snapped: boolean;
}

export interface TargetQuery {
  width: number;
  depth: number;
  /** Desired centre of the cabinet's plan rectangle. */
  center: Vec;
  /** Width direction used when the cabinet ends up free-standing, radians. */
  angle: number;
  /** The cabinet being moved (ignored as a snap target). */
  skip: Id | null;
  cabinets: Cabinet[];
  sketch: Sketch;
  room: RoomGeometry;
  /** Snap distance, mm. */
  tolerance: number;
  /** How far in front of a wall face the centre may be and still stick to it, mm. */
  reach?: number;
  /**
   * Keeps its orientation (slat screens, sofas, tables): it only sticks to walls it is parallel to;
   * turned across a wall, its end butts against the wall face instead.
   */
  turnable?: boolean;
}

export function cabinetTarget(q: TargetQuery): CabinetTarget {
  const reach = q.reach ?? 350;
  const u = { x: Math.cos(q.angle), y: Math.sin(q.angle) };
  let best: { attach: WallAttachment; score: number } | null = null;
  for (const run of q.room.runs) {
    const l = q.sketch.lines[run.line];
    if (!l) continue;
    const a = q.sketch.points[l.p1];
    const d = norm(sub(q.sketch.points[l.p2], a));
    const n = perp(d);
    if (q.turnable && Math.abs(dot(u, d)) < 0.7) continue;
    const s = dot(sub(q.center, a), d);
    if (s < run.s0 - q.width / 2 || s > run.s1 + q.width / 2) continue;
    const v = dot(sub(q.center, a), n);
    // Outer walls only have one room side; partitions have two.
    const sides: (1 | -1)[] = run.lo >= -0.5 ? [-1] : run.hi <= 0.5 ? [1] : [1, -1];
    for (const side of sides) {
      const face = side > 0 ? run.hi : run.lo;
      const out = (v - face) * side; // distance of the centre in front of the face
      if (out < -(run.hi - run.lo) - 50 || out > q.depth + reach) continue;
      const score = Math.abs(out - q.depth / 2);
      if (!best || score < best.score) best = { attach: { line: run.line, side, offset: s - q.width / 2 }, score };
    }
  }
  const f = { x: u.y, y: -u.x };
  const placeAt = (c: Vec) => ({
    x: c.x - (u.x * q.width) / 2 - (f.x * q.depth) / 2,
    y: c.y - (u.y * q.width) / 2 - (f.y * q.depth) / 2,
    angle: q.angle,
  });
  const free = (): CabinetTarget => ({ place: placeAt(q.center), snapped: false });
  if (!best) return q.turnable ? butt(q, u, f, placeAt) : free();

  const { attach } = best;
  const stops = wallSnapStops(q.cabinets, q.sketch, q.room, attach.line, attach.side, q.skip);
  let shift = 0;
  let bestD = q.tolerance;
  for (const stop of stops) {
    for (const edge of [attach.offset, attach.offset + q.width]) {
      const dd = Math.abs(stop - edge);
      if (dd < bestD) [bestD, shift] = [dd, stop - edge];
    }
  }
  const snapped = bestD < q.tolerance;
  const offset = snapped ? attach.offset + shift : Math.round(attach.offset / 10) * 10;
  return { attach: { ...attach, offset }, place: free().place, snapped };
}

/** Corner units turn the corner at the wall end they are nearest to. */
export function autoCorner(attach: WallAttachment, width: number, sketch: Sketch): "left" | "right" {
  const l = sketch.lines[attach.line];
  if (!l) return "left";
  const len = dist(sketch.points[l.p1], sketch.points[l.p2]);
  const nearHigh = len - (attach.offset + width) < attach.offset;
  // With the room on the line's left the cabinet's left end (seen from the front) is the far end.
  const leftAtHigh = attach.side > 0;
  return nearHigh === leftAtHigh ? "left" : "right";
}

/**
 * A free piece turned across walls: pushed out of any wall face it reaches into and pulled onto a
 * face it nearly touches (at most two faces that are not parallel, i.e. into a corner).
 */
function butt(q: TargetQuery, u: Vec, f: Vec, placeAt: (c: Vec) => Placement): CabinetTarget {
  let center = q.center;
  const snapDist = Math.max(q.tolerance * 1.5, 30);
  const used: Vec[] = [];
  let snapped = false;
  for (let pass = 0; pass < 2; pass++) {
    const corners = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ].map(([a, b]) => add(center, add(scale(u, a * q.width), scale(f, b * q.depth))));
    let pick: { shift: Vec; score: number; normal: Vec } | null = null;
    for (const run of q.room.runs) {
      const l = q.sketch.lines[run.line];
      if (!l) continue;
      const a = q.sketch.points[l.p1];
      const d = norm(sub(q.sketch.points[l.p2], a));
      const n = perp(d);
      if (used.some((m) => Math.abs(dot(m, n)) > 0.9)) continue;
      const along = corners.map((c) => dot(sub(c, a), d));
      if (Math.max(...along) < run.s0 || Math.min(...along) > run.s1) continue;
      const sides: (1 | -1)[] = run.lo >= -0.5 ? [-1] : run.hi <= 0.5 ? [1] : [1, -1];
      for (const side of sides) {
        const face = side > 0 ? run.hi : run.lo;
        const centreOut = (dot(sub(center, a), n) - face) * side;
        if (centreOut <= 0) continue; // the centre is behind this face: another room side
        const out = Math.min(...corners.map((c) => (dot(sub(c, a), n) - face) * side));
        if (out > snapDist) continue;
        const score = Math.abs(out);
        if (!pick || score < pick.score) pick = { shift: scale(n, -out * side), score, normal: n };
      }
    }
    if (!pick) break;
    center = add(center, pick.shift);
    used.push(pick.normal);
    snapped = true;
  }
  return { place: placeAt(center), snapped };
}

/** Things that stand on other furniture: coffee machines, microwaves, TVs on a stand or feet. */
export const sitsOnTop = (c: Cabinet) => c.kind === "coffee" || c.kind === "microwave" || (c.kind === "tv" && c.item?.style !== "wall");

/** Kinds with a flat top something can stand on (wall and tall units are out of reach). */
const SURFACES = new Set<Cabinet["kind"]>(["base", "free", "fridge", "table", "desk"]);

/**
 * Top of the furniture under the centre of `c`, mm above the floor, or null when nothing is there.
 * With several (a base unit under a table…) the one nearest the current elevation wins.
 */
export function surfaceBelow(c: Cabinet, cabinets: Cabinet[], sketch: Sketch, room: RoomGeometry, k: KitchenSettings): number | null {
  const centre = toPlan(cabinetPose(c, sketch, room), c.width / 2, c.depth / 2);
  let best: number | null = null;
  for (const o of cabinets) {
    if (o.id === c.id || !SURFACES.has(o.kind)) continue;
    if (!pointInPolygon(centre, footprint(o, cabinetPose(o, sketch, room), frontExtra(o, k)))) continue;
    const top = o.kind === "base" || o.kind === "free" ? cabinetTop(o, k) : o.elevation + o.height;
    if (best === null || Math.abs(top - c.elevation) < Math.abs(best - c.elevation)) best = top;
  }
  return best;
}
