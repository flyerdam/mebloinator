// Domain model of a parametric room sketch.
// Units: millimetres. World axes: X to the right, Y up (CAD convention).

export type Id = string;

export interface SketchPoint {
  id: Id;
  x: number;
  y: number;
}

export interface SketchLine {
  id: Id;
  p1: Id;
  p2: Id;
  /** Construction (helper) line: takes part in constraints, is not a wall. */
  construction?: boolean;
  /** Wall thickness override, mm (otherwise the room default for its wall type). */
  thickness?: number;
}

interface Base {
  id: Id;
}

/** Constraints that carry a numeric value. `driving: false` = reference (measurement only). */
interface Dimensional extends Base {
  value: number;
  driving: boolean;
  /** Where the dimension line sits: signed perpendicular offset in screen pixels. */
  offset?: number;
}

export type Constraint =
  | (Base & { kind: "horizontal"; line: Id })
  | (Base & { kind: "vertical"; line: Id })
  | (Base & { kind: "horizontalPoints"; p1: Id; p2: Id })
  | (Base & { kind: "verticalPoints"; p1: Id; p2: Id })
  | (Base & { kind: "parallel"; l1: Id; l2: Id })
  | (Base & { kind: "perpendicular"; l1: Id; l2: Id })
  | (Base & { kind: "equal"; l1: Id; l2: Id })
  | (Base & { kind: "pointOnLine"; p: Id; line: Id })
  | (Base & { kind: "midpoint"; p: Id; line: Id })
  | (Base & { kind: "symmetric"; p1: Id; p2: Id; line: Id })
  | (Dimensional & { kind: "length"; line: Id })
  | (Dimensional & { kind: "distance"; p1: Id; p2: Id })
  | (Dimensional & { kind: "pointLineDistance"; p: Id; line: Id })
  | (Dimensional & { kind: "coordX"; p: Id })
  | (Dimensional & { kind: "coordY"; p: Id })
  /** Signed angle from l1 to l2 in degrees. */
  | (Dimensional & { kind: "angle"; l1: Id; l2: Id });

export type ConstraintKind = Constraint["kind"];
export type DimensionalConstraint = Extract<Constraint, { value: number }>;

export interface Sketch {
  points: Record<Id, SketchPoint>;
  lines: Record<Id, SketchLine>;
  constraints: Record<Id, Constraint>;
}

export function isDimensional(c: Constraint): c is DimensionalConstraint {
  return "value" in c;
}

export function emptySketch(): Sketch {
  return { points: {}, lines: {}, constraints: {} };
}

export function cloneSketch(s: Sketch): Sketch {
  return structuredClone(s);
}

let counter = 0;
export function newId(prefix: string): Id {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}`;
}

/** Ids of points and lines a constraint refers to. */
export function constraintRefs(c: Constraint): { points: Id[]; lines: Id[] } {
  switch (c.kind) {
    case "horizontal":
    case "vertical":
    case "length":
      return { points: [], lines: [c.line] };
    case "horizontalPoints":
    case "verticalPoints":
    case "distance":
      return { points: [c.p1, c.p2], lines: [] };
    case "parallel":
    case "perpendicular":
    case "equal":
    case "angle":
      return { points: [], lines: [c.l1, c.l2] };
    case "pointOnLine":
    case "midpoint":
    case "pointLineDistance":
      return { points: [c.p], lines: [c.line] };
    case "symmetric":
      return { points: [c.p1, c.p2], lines: [c.line] };
    case "coordX":
    case "coordY":
      return { points: [c.p], lines: [] };
  }
}
