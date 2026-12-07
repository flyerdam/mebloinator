// Room wizard: turns a few tape measurements into a fully constrained sketch.
import { addConstraint, addPolygon } from "../sketch/examples";
import { emptySketch, type OpeningKind, type Sketch } from "../sketch/types";
import { addOpening } from "./openings";

export type RoomShape = "rect" | "L" | "U";

type Dims = Record<string, number>;

export interface ShapeDef {
  name: string;
  /** Wall letters in drawing order (wall i runs from corner i+1 to corner i+2, numbered from 1). */
  walls: string[];
  /** Walls the user measures; the rest follow from right angles. */
  inputs: string[];
  defaults: Dims;
  /** Corner coordinates (interior outline, counter-clockwise from bottom-left). */
  corners: (d: Dims) => [number, number][];
  /** Problems with the measurements, in Polish (empty when fine). */
  validate: (d: Dims) => string[];
}

const pos = (d: Dims, keys: string[]) => keys.filter((k) => !(d[k] > 0)).map((k) => `Podaj długość ściany ${k}.`);

export const SHAPES: Record<RoomShape, ShapeDef> = {
  rect: {
    name: "Prostokąt",
    walls: ["A", "B", "C", "D"],
    inputs: ["A", "B"],
    defaults: { A: 4000, B: 3000 },
    corners: (d) => [
      [0, 0],
      [d.A, 0],
      [d.A, d.B],
      [0, d.B],
    ],
    validate: (d) => pos(d, ["A", "B"]),
  },
  L: {
    name: "Litera L",
    walls: ["A", "B", "C", "D", "E", "F"],
    inputs: ["A", "B", "E", "F"],
    defaults: { A: 5000, B: 2500, E: 2500, F: 4000 },
    corners: (d) => [
      [0, 0],
      [d.A, 0],
      [d.A, d.B],
      [d.E, d.B],
      [d.E, d.F],
      [0, d.F],
    ],
    validate: (d) => {
      const out = pos(d, ["A", "B", "E", "F"]);
      if (!out.length && d.E >= d.A) out.push("Ściana E musi być krótsza od A.");
      if (!out.length && d.B >= d.F) out.push("Ściana B musi być krótsza od F.");
      return out;
    },
  },
  U: {
    name: "Litera U",
    walls: ["A", "B", "C", "D", "E", "F", "G", "H"],
    inputs: ["A", "B", "C", "D", "G", "H"],
    defaults: { A: 5000, B: 4000, C: 1500, D: 2000, G: 1500, H: 4000 },
    corners: (d) => [
      [0, 0],
      [d.A, 0],
      [d.A, d.B],
      [d.A - d.C, d.B],
      [d.A - d.C, d.B - d.D],
      [d.G, d.B - d.D],
      [d.G, d.H],
      [0, d.H],
    ],
    validate: (d) => {
      const out = pos(d, ["A", "B", "C", "D", "G", "H"]);
      if (!out.length && d.C + d.G >= d.A) out.push("Ściany C i G razem muszą być krótsze od A.");
      if (!out.length && d.D >= d.B) out.push("Ściana D musi być krótsza od B.");
      if (!out.length && d.H <= d.B - d.D) out.push("Ściana H musi być dłuższa niż B − D.");
      return out;
    },
  },
};

/** Lengths of every wall for the given measurements (right-angled rooms). */
export function wallLengths(shape: RoomShape, d: Dims): Dims {
  const def = SHAPES[shape];
  const c = def.corners(d);
  const out: Dims = {};
  def.walls.forEach((w, i) => {
    const [x0, y0] = c[i];
    const [x1, y1] = c[(i + 1) % c.length];
    out[w] = Math.hypot(x1 - x0, y1 - y0);
  });
  return out;
}

export interface WizardOpening {
  kind: OpeningKind;
  /** Wall letter. */
  wall: string;
  /** Distance from the wall's start corner, mm. */
  offset: number;
  width: number;
  height: number;
  sill: number;
}

export interface WizardSpec {
  shape: RoomShape;
  dims: Dims;
  /** All corners are right angles. If false (rectangle only), all four walls and a diagonal are used. */
  square: boolean;
  /** Rectangle, not square: lengths of C and D and the diagonal from corner 1 to corner 3. */
  diagonal?: number;
  openings: WizardOpening[];
}

/** Problems with the whole spec (Polish), empty when it can be built. */
export function validateSpec(spec: WizardSpec): string[] {
  const out = SHAPES[spec.shape].validate(spec.dims);
  if (out.length) return out;
  if (!spec.square && spec.shape === "rect") {
    const { A, B, C, D } = spec.dims;
    if (!(C > 0) || !(D > 0)) out.push("Podaj długości wszystkich czterech ścian.");
    else if (!(spec.diagonal && spec.diagonal > 0)) out.push("Podaj długość przekątnej.");
    else {
      // Both triangles of the quadrilateral must exist.
      const tri = (a: number, b: number, c: number) => a + b > c && a + c > b && b + c > a;
      if (!tri(A, B, spec.diagonal) || !tri(C, D, spec.diagonal)) out.push("Ta przekątna nie pasuje do długości ścian – sprawdź pomiary.");
    }
  }
  const lengths = spec.square || spec.shape !== "rect" ? wallLengths(spec.shape, spec.dims) : spec.dims;
  spec.openings.forEach((o, i) => {
    const len = lengths[o.wall];
    const what = `${o.kind === "door" ? "Drzwi" : "Okno"} ${i + 1}`;
    if (!(o.width > 0)) out.push(`${what}: podaj szerokość.`);
    else if (o.offset < 0 || o.offset + o.width > (len ?? 0) + 0.5) out.push(`${what}: nie mieści się na ścianie ${o.wall} (${Math.round(len ?? 0)} mm).`);
  });
  return out;
}

/** Build the constrained sketch: interior outline, dimensions, and openings. */
export function buildRoomSketch(spec: WizardSpec): Sketch {
  const s = emptySketch();
  const def = SHAPES[spec.shape];
  const irregular = spec.shape === "rect" && !spec.square;
  const { pts, lines } = addPolygon(s, def.corners(spec.dims));
  addConstraint(s, { kind: "coordX", p: pts[0], value: 0, driving: true });
  addConstraint(s, { kind: "coordY", p: pts[0], value: 0, driving: true });
  if (irregular) {
    // Four walls + one diagonal fix a quadrilateral; wall A stays horizontal.
    addConstraint(s, { kind: "horizontal", line: lines[0] });
    def.walls.forEach((w, i) => addConstraint(s, { kind: "length", line: lines[i], value: spec.dims[w], driving: true }));
    addConstraint(s, { kind: "distance", p1: pts[0], p2: pts[2], value: spec.diagonal!, driving: true, offset: 0 });
  } else {
    lines.forEach((l, i) => addConstraint(s, { kind: i % 2 === 0 ? "horizontal" : "vertical", line: l }));
    for (const w of def.inputs) addConstraint(s, { kind: "length", line: lines[def.walls.indexOf(w)], value: spec.dims[w], driving: true });
  }
  for (const o of spec.openings) {
    const line = lines[def.walls.indexOf(o.wall)];
    addOpening(s, { kind: o.kind, line, offset: o.offset, width: o.width, height: o.height, sill: o.kind === "door" ? 0 : o.sill });
  }
  return s;
}
