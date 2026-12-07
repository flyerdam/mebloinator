import { emptySketch, newId, type Constraint, type Sketch } from "./types";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type ConstraintSpec = DistributiveOmit<Constraint, "id">;

/** Closed polygon of walls through the given corners. Returns point and line ids in order. */
export function addPolygon(s: Sketch, corners: [number, number][]) {
  const pts = corners.map(([x, y]) => {
    const id = newId("p");
    s.points[id] = { id, x, y };
    return id;
  });
  const lines = pts.map((p, i) => {
    const id = newId("l");
    s.lines[id] = { id, p1: p, p2: pts[(i + 1) % pts.length] };
    return id;
  });
  return { pts, lines };
}

export function addConstraint(s: Sketch, spec: ConstraintSpec) {
  const id = newId("c");
  s.constraints[id] = { ...spec, id } as Constraint;
  return id;
}

/** Rectangle with only its corners joined: 8 degrees of freedom, fun to drag around. */
export function freeRectangle(): Sketch {
  const s = emptySketch();
  addPolygon(s, [
    [0, 0],
    [4000, 300],
    [4300, 3200],
    [-200, 3000],
  ]);
  return s;
}

/** L-shaped kitchen, fully constrained (0 degrees of freedom). */
export function constrainedL(): Sketch {
  const s = emptySketch();
  const { pts, lines } = addPolygon(s, [
    [0, 0],
    [5000, 0],
    [5000, 2500],
    [2500, 2500],
    [2500, 4000],
    [0, 4000],
  ]);
  lines.forEach((l, i) => addConstraint(s, { kind: i % 2 === 0 ? "horizontal" : "vertical", line: l }));
  addConstraint(s, { kind: "coordX", p: pts[0], value: 0, driving: true });
  addConstraint(s, { kind: "coordY", p: pts[0], value: 0, driving: true });
  addConstraint(s, { kind: "length", line: lines[0], value: 5000, driving: true });
  addConstraint(s, { kind: "length", line: lines[1], value: 2500, driving: true });
  addConstraint(s, { kind: "length", line: lines[2], value: 2500, driving: true });
  addConstraint(s, { kind: "length", line: lines[5], value: 4000, driving: true });
  return s;
}

export const EXAMPLES: { name: string; make: () => Sketch }[] = [
  { name: "Prostokąt bez wiązań", make: freeRectangle },
  { name: "Kuchnia L – w pełni związana", make: constrainedL },
  { name: "Pusty szkic", make: emptySketch },
];
