// Building blocks shared by every furniture builder: parts (boxes / extruded plan polygons) and shapes.
import type { Vec } from "../sketch/geometry";

export type PartRole = "carcass" | "back" | "shelf" | "front" | "plinth" | "worktop" | "handle" | "appliance" | "item";

/** Fixed looks: black glass, printed rings, cast iron, clear glass; or any material id. */
export type PartFinish = "glass" | "mark" | "iron" | "clear" | (string & {});

/**
 * A board in cabinet-local coordinates: a box (x, y, z, w, d, h), or — when `poly` is set — that
 * plan polygon extruded from z to z + h (x/y/w/d are then its bounding box), minus `holes`.
 */
export interface Part {
  name: string;
  role: PartRole;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  poly?: Vec[];
  holes?: Vec[][];
  /** Overrides the material the role would get. */
  finish?: PartFinish;
}

export function polyPart(name: string, role: PartRole, poly: Vec[], z: number, h: number): Part {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { name, role, x, y, z, w: Math.max(...xs) - x, d: Math.max(...ys) - y, h, poly };
}

export function circle(cx: number, cy: number, r: number, n = 28): Vec[] {
  return Array.from({ length: n }, (_, i) => ({ x: cx + r * Math.cos((2 * Math.PI * i) / n), y: cy + r * Math.sin((2 * Math.PI * i) / n) }));
}

export function ellipse(cx: number, cy: number, rx: number, ry: number, n = 36): Vec[] {
  return Array.from({ length: n }, (_, i) => ({ x: cx + rx * Math.cos((2 * Math.PI * i) / n), y: cy + ry * Math.sin((2 * Math.PI * i) / n) }));
}

/** Axis-aligned rectangle in cabinet-local coordinates. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Rectangle as a polygon with rounded corners (radius r). */
export function roundRect(r: Rect, rad: number, n = 5): Vec[] {
  const out: Vec[] = [];
  const rr = Math.max(0, Math.min(rad, (r.x1 - r.x0) / 2, (r.y1 - r.y0) / 2));
  const corners: [number, number, number][] = [
    [r.x1 - rr, r.y0 + rr, -Math.PI / 2],
    [r.x1 - rr, r.y1 - rr, 0],
    [r.x0 + rr, r.y1 - rr, Math.PI / 2],
    [r.x0 + rr, r.y0 + rr, Math.PI],
  ];
  for (const [cx, cy, a0] of corners) {
    if (rr < 0.5) {
      out.push({ x: cx, y: cy });
      continue;
    }
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((Math.PI / 2) * i) / n;
      out.push({ x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a) });
    }
  }
  return out;
}

/** Collects parts, skipping degenerate ones. */
export class PartList {
  readonly parts: Part[] = [];
  box(name: string, role: PartRole, x: number, y: number, z: number, w: number, d: number, h: number, finish?: PartFinish) {
    if (w > 0.5 && d > 0.5 && h > 0.5) this.parts.push({ name, role, x, y, z, w, d, h, finish });
  }
  poly(name: string, role: PartRole, poly: Vec[], z: number, h: number, finish?: PartFinish, holes?: Vec[][]) {
    if (h <= 0.5) return;
    const p = polyPart(name, role, poly, z, h);
    if (finish) p.finish = finish;
    if (holes) p.holes = holes;
    this.parts.push(p);
  }
  /** Upright cylinder. */
  cyl(name: string, role: PartRole, cx: number, cy: number, r: number, z: number, h: number, finish?: PartFinish, n = 18) {
    this.poly(name, role, circle(cx, cy, r, n), z, h, finish);
  }
}
