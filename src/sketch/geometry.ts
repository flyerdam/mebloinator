import type { Constraint, Id, Sketch, SketchLine } from "./types";

export interface Vec {
  x: number;
  y: number;
}

export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const scale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
export const len = (a: Vec): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec): number => len(sub(a, b));
export const norm = (a: Vec): Vec => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
/** Left-hand normal (rotate +90°). */
export const perp = (a: Vec): Vec => ({ x: -a.y, y: a.x });
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec, b: Vec): number => a.x * b.y - a.y * b.x;
export const mid = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function lineEnds(s: Sketch, l: SketchLine): [Vec, Vec] {
  return [s.points[l.p1], s.points[l.p2]];
}

export function lineLength(s: Sketch, lineId: Id): number {
  const l = s.lines[lineId];
  const [a, b] = lineEnds(s, l);
  return dist(a, b);
}

/** Distance from point p to the infinite line through a, b. */
export function pointLineDistance(p: Vec, a: Vec, b: Vec): number {
  const d = sub(b, a);
  const l = len(d);
  if (l < 1e-9) return dist(p, a);
  return Math.abs(cross(d, sub(p, a))) / l;
}

/** Distance from point p to segment a–b, plus the parameter t of the closest point. */
export function pointSegmentDistance(p: Vec, a: Vec, b: Vec): { d: number; t: number } {
  const d = sub(b, a);
  const l2 = dot(d, d);
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / l2));
  return { d: dist(p, add(a, scale(d, t))), t };
}

/** Signed angle from direction of l1 to direction of l2, in degrees, range (-180, 180]. */
export function lineAngleDeg(s: Sketch, l1: Id, l2: Id): number {
  const [a1, b1] = lineEnds(s, s.lines[l1]);
  const [a2, b2] = lineEnds(s, s.lines[l2]);
  const d1 = sub(b1, a1);
  const d2 = sub(b2, a2);
  return (Math.atan2(cross(d1, d2), dot(d1, d2)) * 180) / Math.PI;
}

/** Current measured value of a dimensional constraint (what the geometry shows right now). */
export function measure(s: Sketch, c: Constraint): number | undefined {
  switch (c.kind) {
    case "length":
      return lineLength(s, c.line);
    case "distance":
      return dist(s.points[c.p1], s.points[c.p2]);
    case "pointLineDistance": {
      const [a, b] = lineEnds(s, s.lines[c.line]);
      return pointLineDistance(s.points[c.p], a, b);
    }
    case "coordX":
      return s.points[c.p].x;
    case "coordY":
      return s.points[c.p].y;
    case "angle":
      return lineAngleDeg(s, c.l1, c.l2);
    default:
      return undefined;
  }
}

export function sketchCentroid(s: Sketch): Vec {
  const pts = Object.values(s.points);
  if (pts.length === 0) return { x: 0, y: 0 };
  const c = pts.reduce((acc, p) => add(acc, p), { x: 0, y: 0 });
  return scale(c, 1 / pts.length);
}

export function pointInPolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
