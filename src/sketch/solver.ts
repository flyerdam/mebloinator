// Bridge between our sketch model and the planegcs (FreeCAD) constraint solver.
import { Algorithm, DebugMode, GcsWrapper, SolveStatus, type SketchPrimitive } from "@salusoft89/planegcs";
import type { Constraint, Id, Sketch } from "./types";

export interface SolveResult {
  /** Solved without conflicts or redundancy. */
  ok: boolean;
  status: number;
  /** Solved point positions (only meaningful when ok). */
  points: Record<Id, { x: number; y: number }>;
  /** Remaining degrees of freedom. */
  dof: number;
  /** Constraint ids that contradict each other. */
  conflicting: Id[];
  /** Constraint ids that follow from other constraints. */
  redundant: Id[];
}

/** Pull a point towards a target without making it a hard constraint (used for dragging). */
export interface DragTarget {
  point: Id;
  x: number;
  y: number;
}

const DEG = Math.PI / 180;

function toPrimitives(s: Sketch, c: Constraint): SketchPrimitive[] {
  if (c.kind === "collinear") {
    // Same infinite line: parallel, and one end of l2 lies on l1.
    return [
      { id: c.id, type: "parallel", l1_id: c.l1, l2_id: c.l2 },
      { id: `${c.id}#on`, type: "point_on_line_pl", p_id: s.lines[c.l2].p1, l_id: c.l1 },
    ];
  }
  const prim = toPrimitive(s, c);
  return prim ? [prim] : [];
}

function toPrimitive(s: Sketch, c: Exclude<Constraint, { kind: "collinear" }>): SketchPrimitive | null {
  const id = c.id;
  switch (c.kind) {
    case "horizontal":
      return { id, type: "horizontal_l", l_id: c.line };
    case "vertical":
      return { id, type: "vertical_l", l_id: c.line };
    case "horizontalPoints":
      return { id, type: "horizontal_pp", p1_id: c.p1, p2_id: c.p2 };
    case "verticalPoints":
      return { id, type: "vertical_pp", p1_id: c.p1, p2_id: c.p2 };
    case "parallel":
      return { id, type: "parallel", l1_id: c.l1, l2_id: c.l2 };
    case "perpendicular":
      return { id, type: "perpendicular_ll", l1_id: c.l1, l2_id: c.l2 };
    case "equal":
      return { id, type: "equal_length", l1_id: c.l1, l2_id: c.l2 };
    case "pointOnLine":
      return { id, type: "point_on_line_pl", p_id: c.p, l_id: c.line };
    case "midpoint": {
      const l = s.lines[c.line];
      return { id, type: "p2p_symmetric_ppp", p1_id: l.p1, p2_id: l.p2, p_id: c.p };
    }
    case "symmetric":
      return { id, type: "p2p_symmetric_ppl", p1_id: c.p1, p2_id: c.p2, l_id: c.line };
  }
  // Dimensional constraints: reference (non-driving) ones are measured in JS, not solved.
  if (!c.driving) return null;
  switch (c.kind) {
    case "length": {
      const l = s.lines[c.line];
      return { id, type: "p2p_distance", p1_id: l.p1, p2_id: l.p2, distance: c.value };
    }
    case "distance":
      return { id, type: "p2p_distance", p1_id: c.p1, p2_id: c.p2, distance: c.value };
    case "pointLineDistance":
      return { id, type: "p2l_distance", p_id: c.p, l_id: c.line, distance: c.value };
    case "coordX":
      return { id, type: "coordinate_x", p_id: c.p, x: c.value };
    case "coordY":
      return { id, type: "coordinate_y", p_id: c.p, y: c.value };
    case "angle":
      return { id, type: "l2l_angle_ll", l1_id: c.l1, l2_id: c.l2, angle: c.value * DEG };
  }
}

export class SketchSolver {
  constructor(private readonly w: GcsWrapper) {
    w.debug_mode = DebugMode.NoDebug;
  }

  private load(s: Sketch, extra: SketchPrimitive[] = []) {
    const prims: SketchPrimitive[] = [];
    for (const p of Object.values(s.points)) prims.push({ id: p.id, type: "point", x: p.x, y: p.y, fixed: false });
    for (const l of Object.values(s.lines)) prims.push({ id: l.id, type: "line", p1_id: l.p1, p2_id: l.p2 });
    for (const c of Object.values(s.constraints)) prims.push(...toPrimitives(s, c));
    this.w.clear_data();
    this.w.push_primitives_and_params([...prims, ...extra]);
  }

  private readPoints(): Record<Id, { x: number; y: number }> {
    const out: Record<Id, { x: number; y: number }> = {};
    for (const p of this.w.sketch_index.get_primitives()) {
      if (p.type === "point") out[p.id] = { x: p.x, y: p.y };
    }
    return out;
  }

  /** Solve the sketch; optionally drag some points towards targets (soft constraints). */
  solve(s: Sketch, drag: DragTarget[] = []): SolveResult {
    const extra: SketchPrimitive[] = drag.flatMap((d, i) => [
      { id: `__drag${i}x`, type: "coordinate_x", p_id: d.point, x: d.x, temporary: true },
      { id: `__drag${i}y`, type: "coordinate_y", p_id: d.point, y: d.y, temporary: true },
    ]);
    this.load(s, extra);
    const status = this.w.solve(Algorithm.DogLeg);
    const base = (ids: string[]) => [...new Set(ids.map((id) => id.split("#")[0]))];
    const conflicting = base(this.w.get_gcs_conflicting_constraints());
    const redundant = base(this.w.get_gcs_redundant_constraints());
    const solved = status === SolveStatus.Success || status === SolveStatus.Converged;
    const ok = solved && conflicting.length === 0 && redundant.length === 0;
    let points: SolveResult["points"] = {};
    if (solved) {
      this.w.apply_solution();
      points = this.readPoints();
    }
    return { ok, status, points, dof: this.w.gcs.dof(), conflicting, redundant };
  }

  /**
   * Which points can still move. Each point is nudged along X and along Y with a soft
   * constraint; if it follows, it has a remaining degree of freedom.
   */
  freePoints(s: Sketch, dof: number): Set<Id> {
    const free = new Set<Id>();
    if (dof <= 0) return free;
    const NUDGE = 100; // mm
    for (const p of Object.values(s.points)) {
      for (const [dx, dy] of [[NUDGE, 0], [0, NUDGE]] as const) {
        const r = this.solve(s, [{ point: p.id, x: p.x + dx, y: p.y + dy }]);
        const q = r.points[p.id];
        if (q && Math.hypot(q.x - p.x, q.y - p.y) > 0.5) {
          free.add(p.id);
          break;
        }
      }
    }
    return free;
  }

  dispose() {
    this.w.destroy_gcs_module();
  }
}
