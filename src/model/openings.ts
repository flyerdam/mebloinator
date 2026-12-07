// Creating doors and windows as constrained sketch geometry.
import { add, dist, norm, scale, sub } from "../sketch/geometry";
import { newId, type Id, type Opening, type OpeningKind, type Sketch } from "../sketch/types";

export const OPENING_DEFAULTS: Record<OpeningKind, { width: number; height: number; sill: number }> = {
  door: { width: 900, height: 2050, sill: 0 },
  window: { width: 1200, height: 1400, sill: 850 },
};

export const OPENING_LABELS: Record<OpeningKind, string> = { door: "Drzwi", window: "Okno" };

export interface OpeningSpec {
  kind: OpeningKind;
  line: Id;
  /** Distance from the wall start (line.p1) to the near edge of the opening, mm. */
  offset: number;
  width?: number;
  height?: number;
  sill?: number;
}

/**
 * Add a door/window to a wall: two points on the wall line, tied to it with point-on-line
 * constraints, plus driving dimensions for its width and its distance from the wall start.
 */
export function addOpening(s: Sketch, spec: OpeningSpec): Id {
  const d = OPENING_DEFAULTS[spec.kind];
  const width = spec.width ?? d.width;
  const line = s.lines[spec.line];
  const a = s.points[line.p1];
  const dir = norm(sub(s.points[line.p2], a));
  const p1 = newId("p");
  const p2 = newId("p");
  s.points[p1] = { id: p1, ...add(a, scale(dir, spec.offset)) };
  s.points[p2] = { id: p2, ...add(a, scale(dir, spec.offset + width)) };
  const on1 = newId("c");
  const on2 = newId("c");
  const widthDim = newId("c");
  const offsetDim = newId("c");
  s.constraints[on1] = { id: on1, kind: "pointOnLine", p: p1, line: line.id };
  s.constraints[on2] = { id: on2, kind: "pointOnLine", p: p2, line: line.id };
  s.constraints[widthDim] = { id: widthDim, kind: "distance", p1, p2, value: width, driving: true, offset: 0 };
  s.constraints[offsetDim] = { id: offsetDim, kind: "distance", p1: line.p1, p2: p1, value: spec.offset, driving: true, offset: 0 };
  const id = newId("o");
  const o: Opening = {
    id,
    kind: spec.kind,
    line: line.id,
    p1,
    p2,
    widthDim,
    offsetDim,
    height: spec.height ?? d.height,
    sill: spec.kind === "door" ? 0 : (spec.sill ?? d.sill),
  };
  if (spec.kind === "door") {
    o.hinge = "p1";
    o.swing = 1;
  }
  s.openings[id] = o;
  return id;
}

/** Remove an opening together with its points and the constraints that use them. */
export function removeOpening(s: Sketch, id: Id) {
  const o = s.openings[id];
  if (!o) return;
  delete s.openings[id];
  delete s.points[o.p1];
  delete s.points[o.p2];
  for (const c of Object.values(s.constraints)) {
    const refs = c as unknown as Record<string, unknown>;
    if ([refs.p, refs.p1, refs.p2].some((p) => p === o.p1 || p === o.p2)) delete s.constraints[c.id];
  }
}

/** Points that belong to openings (they are not wall corners). */
export function openingPoints(s: Sketch): Set<Id> {
  const out = new Set<Id>();
  for (const o of Object.values(s.openings)) out.add(o.p1).add(o.p2);
  return out;
}

/** Current width and distance-from-wall-start of an opening, measured from geometry. */
export function openingMeasure(s: Sketch, o: Opening) {
  const line = s.lines[o.line];
  return { width: dist(s.points[o.p1], s.points[o.p2]), offset: dist(s.points[line.p1], s.points[o.p1]) };
}
