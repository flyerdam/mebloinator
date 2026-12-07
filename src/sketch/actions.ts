// Constraint tools: what can be applied to the current selection.
import { measure } from "./geometry";
import type { Constraint, Id, Sketch } from "./types";

export interface Selection {
  points: Id[];
  lines: Id[];
  constraints: Id[];
  openings: Id[];
  cabinets: Id[];
}

export const EMPTY_SELECTION: Selection = { points: [], lines: [], constraints: [], openings: [], cabinets: [] };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type ConstraintSpec = DistributiveOmit<Constraint, "id">;

export interface ConstraintTool {
  key: string;
  label: string;
  shortcut: string;
  /** What to select for this tool, shown as a tooltip. */
  hint: string;
  /** Creates a dimension whose value the user should type in right away. */
  dimension?: boolean;
  /** Constraints to add for this selection, or null when the selection does not fit. */
  build: (s: Sketch, sel: Selection) => ConstraintSpec[] | null;
}

const count = (sel: Selection) => ({ p: sel.points.length, l: sel.lines.length });

/** Constraints a tool would add for this selection; tools work on points and lines only. */
export function toolSpecs(tool: ConstraintTool, s: Sketch, sel: Selection): ConstraintSpec[] | null {
  if (sel.openings.length) return null;
  return tool.build(s, sel);
}

function withMeasured(s: Sketch, spec: ConstraintSpec): ConstraintSpec {
  if (!("value" in spec)) return spec;
  const v = measure(s, { ...spec, id: "_" } as Constraint);
  return { ...spec, value: Math.round((v ?? 0) * 10) / 10 } as ConstraintSpec;
}

export const CONSTRAINT_TOOLS: ConstraintTool[] = [
  {
    key: "horizontal",
    label: "Pozioma",
    shortcut: "H",
    hint: "Zaznacz ścianę/ściany albo 2 punkty",
    build: (_s, sel) => {
      const { p, l } = count(sel);
      if (l >= 1 && p === 0) return sel.lines.map((line) => ({ kind: "horizontal", line }));
      if (p === 2 && l === 0) return [{ kind: "horizontalPoints", p1: sel.points[0], p2: sel.points[1] }];
      return null;
    },
  },
  {
    key: "vertical",
    label: "Pionowa",
    shortcut: "V",
    hint: "Zaznacz ścianę/ściany albo 2 punkty",
    build: (_s, sel) => {
      const { p, l } = count(sel);
      if (l >= 1 && p === 0) return sel.lines.map((line) => ({ kind: "vertical", line }));
      if (p === 2 && l === 0) return [{ kind: "verticalPoints", p1: sel.points[0], p2: sel.points[1] }];
      return null;
    },
  },
  {
    key: "parallel",
    label: "Równoległe",
    shortcut: "P",
    hint: "Zaznacz 2 lub więcej ścian",
    build: (_s, sel) => {
      const { p, l } = count(sel);
      if (l < 2 || p > 0) return null;
      return sel.lines.slice(1).map((l2) => ({ kind: "parallel", l1: sel.lines[0], l2 }));
    },
  },
  {
    key: "perpendicular",
    label: "Prostopadłe",
    shortcut: "T",
    hint: "Zaznacz 2 ściany",
    build: (_s, sel) => {
      const { p, l } = count(sel);
      if (l !== 2 || p > 0) return null;
      return [{ kind: "perpendicular", l1: sel.lines[0], l2: sel.lines[1] }];
    },
  },
  {
    key: "equal",
    label: "Równe długości",
    shortcut: "E",
    hint: "Zaznacz 2 lub więcej ścian",
    build: (_s, sel) => {
      const { p, l } = count(sel);
      if (l < 2 || p > 0) return null;
      return sel.lines.slice(1).map((l2) => ({ kind: "equal", l1: sel.lines[0], l2 }));
    },
  },
  {
    key: "collinear",
    label: "Współliniowe",
    shortcut: "K",
    hint: "Zaznacz 2 ściany: będą leżeć na jednej prostej (np. wyrównanie lica ścianki z inną ścianą)",
    build: (_s, sel) => {
      const { p, l } = count(sel);
      if (l < 2 || p > 0) return null;
      return sel.lines.slice(1).map((l2) => ({ kind: "collinear", l1: sel.lines[0], l2 }));
    },
  },
  {
    key: "pointOnLine",
    label: "Punkt na prostej",
    shortcut: "O",
    hint: "Zaznacz punkt i ścianę",
    build: (_s, sel) => {
      const { p, l } = count(sel);
      if (p !== 1 || l !== 1) return null;
      return [{ kind: "pointOnLine", p: sel.points[0], line: sel.lines[0] }];
    },
  },
  {
    key: "midpoint",
    label: "Środek odcinka",
    shortcut: "M",
    hint: "Zaznacz punkt i ścianę",
    build: (_s, sel) => {
      const { p, l } = count(sel);
      if (p !== 1 || l !== 1) return null;
      return [{ kind: "midpoint", p: sel.points[0], line: sel.lines[0] }];
    },
  },
  {
    key: "symmetric",
    label: "Symetria",
    shortcut: "S",
    hint: "Zaznacz 2 punkty i oś (ścianę lub linię pomocniczą)",
    build: (_s, sel) => {
      const { p, l } = count(sel);
      if (p !== 2 || l !== 1) return null;
      return [{ kind: "symmetric", p1: sel.points[0], p2: sel.points[1], line: sel.lines[0] }];
    },
  },
  {
    key: "dimension",
    label: "Wymiar",
    shortcut: "D",
    hint: "1 ściana → długość · 2 punkty → odległość · punkt + ściana → odległość od ściany · 2 ściany → kąt",
    dimension: true,
    build: (s, sel) => {
      const { p, l } = count(sel);
      let spec: ConstraintSpec | null = null;
      if (l === 1 && p === 0) {
        const line = s.lines[sel.lines[0]];
        spec = { kind: "length", line: line.id, value: 0, driving: true };
      } else if (p === 2 && l === 0) {
        spec = { kind: "distance", p1: sel.points[0], p2: sel.points[1], value: 0, driving: true, offset: 0 };
      } else if (p === 1 && l === 1) {
        spec = { kind: "pointLineDistance", p: sel.points[0], line: sel.lines[0], value: 0, driving: true };
      } else if (l === 2 && p === 0) {
        spec = { kind: "angle", l1: sel.lines[0], l2: sel.lines[1], value: 0, driving: true };
      }
      return spec ? [withMeasured(s, spec)] : null;
    },
  },
  {
    key: "lock",
    label: "Zablokuj w układzie",
    shortcut: "L",
    hint: "Zaznacz punkt(y): zablokuje ich współrzędne X i Y",
    build: (s, sel) => {
      const { p, l } = count(sel);
      if (p < 1 || l > 0) return null;
      return sel.points.flatMap((id) => [
        withMeasured(s, { kind: "coordX", p: id, value: 0, driving: true }),
        withMeasured(s, { kind: "coordY", p: id, value: 0, driving: true }),
      ]);
    },
  },
  {
    key: "coordX",
    label: "Współrzędna X",
    shortcut: "X",
    hint: "Zaznacz 1 punkt: ustala jego odległość od osi Y",
    dimension: true,
    build: (s, sel) => {
      const { p, l } = count(sel);
      if (p !== 1 || l > 0) return null;
      return [withMeasured(s, { kind: "coordX", p: sel.points[0], value: 0, driving: true })];
    },
  },
  {
    key: "coordY",
    label: "Współrzędna Y",
    shortcut: "Y",
    hint: "Zaznacz 1 punkt: ustala jego odległość od osi X",
    dimension: true,
    build: (s, sel) => {
      const { p, l } = count(sel);
      if (p !== 1 || l > 0) return null;
      return [withMeasured(s, { kind: "coordY", p: sel.points[0], value: 0, driving: true })];
    },
  },
];

export const CONSTRAINT_LABELS: Record<Constraint["kind"], string> = {
  horizontal: "Pozioma",
  vertical: "Pionowa",
  horizontalPoints: "Punkty w poziomie",
  verticalPoints: "Punkty w pionie",
  parallel: "Równoległe",
  perpendicular: "Prostopadłe",
  equal: "Równe długości",
  collinear: "Współliniowe",
  pointOnLine: "Punkt na prostej",
  midpoint: "Środek odcinka",
  symmetric: "Symetria",
  length: "Długość",
  distance: "Odległość",
  pointLineDistance: "Odległość od ściany",
  coordX: "Współrzędna X",
  coordY: "Współrzędna Y",
  angle: "Kąt",
};
