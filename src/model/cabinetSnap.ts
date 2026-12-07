// Where a cabinet goes when it is placed or dragged: against the nearest wall face, with its
// edges snapping to wall ends, neighbouring cabinets and window/door jambs.
import { dist, dot, norm, perp, sub, type Vec } from "../sketch/geometry";
import type { Id, Sketch } from "../sketch/types";
import { wallSnapStops, type Cabinet, type Placement, type WallAttachment } from "./cabinets";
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
}

export function cabinetTarget(q: TargetQuery): CabinetTarget {
  const reach = q.reach ?? 350;
  let best: { attach: WallAttachment; score: number } | null = null;
  for (const run of q.room.runs) {
    const l = q.sketch.lines[run.line];
    if (!l) continue;
    const a = q.sketch.points[l.p1];
    const d = norm(sub(q.sketch.points[l.p2], a));
    const n = perp(d);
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
  const free = (): CabinetTarget => {
    const u = { x: Math.cos(q.angle), y: Math.sin(q.angle) };
    const f = { x: u.y, y: -u.x };
    return {
      place: {
        x: q.center.x - (u.x * q.width) / 2 - (f.x * q.depth) / 2,
        y: q.center.y - (u.y * q.width) / 2 - (f.y * q.depth) / 2,
        angle: q.angle,
      },
      snapped: false,
    };
  };
  if (!best) return free();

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
