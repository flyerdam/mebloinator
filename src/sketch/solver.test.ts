import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GcsWrapper, init_planegcs_module } from "@salusoft89/planegcs";
import { SketchSolver } from "./solver";
import { addConstraint, constrainedL, freeRectangle } from "./examples";
import { cloneSketch, type Sketch } from "./types";

let solver: SketchSolver;
beforeAll(async () => {
  const mod = await init_planegcs_module();
  solver = new SketchSolver(new GcsWrapper(new mod.GcsSystem()));
});
afterAll(() => solver.dispose());

const lineIds = (s: Sketch) => Object.keys(s.lines);
const pointIds = (s: Sketch) => Object.keys(s.points);

describe("SketchSolver", () => {
  it("reports 8 DOF for a free rectangle and every point as free", () => {
    const s = freeRectangle();
    const r = solver.solve(s);
    expect(r.ok).toBe(true);
    expect(r.dof).toBe(8);
    expect(solver.freePoints(s, r.dof).size).toBe(4);
  });

  it("solves the constrained L to exact dimensions with 0 DOF", () => {
    const s = constrainedL();
    const r = solver.solve(s);
    expect(r.ok).toBe(true);
    expect(r.dof).toBe(0);
    const [p0, p1, p2] = pointIds(s).map((id) => r.points[id]);
    expect(p0.x).toBeCloseTo(0);
    expect(p1.x).toBeCloseTo(5000);
    expect(p2.y).toBeCloseTo(2500);
  });

  it("detects a conflicting dimension", () => {
    const s = constrainedL();
    // Bottom wall is 5000; force the opposite (top-right + top-left) chain to disagree.
    const top = lineIds(s)[4];
    addConstraint(s, { kind: "length", line: top, value: 3000, driving: true });
    const r = solver.solve(s);
    expect(r.ok).toBe(false);
    expect(r.conflicting.length).toBeGreaterThan(0);
  });

  it("detects a redundant constraint", () => {
    const s = constrainedL();
    const [w0, , w2] = lineIds(s);
    addConstraint(s, { kind: "parallel", l1: w0, l2: w2 });
    const r = solver.solve(s);
    expect(r.ok).toBe(false);
    expect(r.redundant.length).toBe(1);
  });

  it("drags a free point while keeping horizontal/vertical walls", () => {
    const s = freeRectangle();
    lineIds(s).forEach((l, i) => addConstraint(s, { kind: i % 2 ? "vertical" : "horizontal", line: l }));
    const settled = cloneSketch(s);
    const first = solver.solve(settled);
    for (const [id, p] of Object.entries(first.points)) Object.assign(settled.points[id], p);
    const corner = pointIds(settled)[2];
    const r = solver.solve(settled, [{ point: corner, x: 6000, y: 4000 }]);
    expect(r.points[corner].x).toBeCloseTo(6000, 0);
    expect(r.points[corner].y).toBeCloseTo(4000, 0);
    const [p0, p1] = pointIds(settled).map((id) => r.points[id]);
    expect(p1.y).toBeCloseTo(p0.y, 3);
  });

  it("does not move a fully constrained point when dragged", () => {
    const s = constrainedL();
    const corner = pointIds(s)[3];
    const before = { ...s.points[corner] };
    const r = solver.solve(s, [{ point: corner, x: 9000, y: 9000 }]);
    expect(r.points[corner].x).toBeCloseTo(before.x, 3);
    expect(r.points[corner].y).toBeCloseTo(before.y, 3);
  });

  it("supports midpoint, symmetry, point-on-line and angle", () => {
    const s = freeRectangle();
    const [w0, w1, w2] = lineIds(s);
    const [p0, p1] = pointIds(s);
    for (const [id, x, y] of [["qm", 1000, 500], ["qs", 800, 4000], ["qo", 2000, 700]] as const)
      s.points[id] = { id, x, y };
    addConstraint(s, { kind: "angle", l1: w0, l2: w1, value: 90, driving: true });
    addConstraint(s, { kind: "midpoint", p: "qm", line: w0 });
    addConstraint(s, { kind: "symmetric", p1: p0, p2: "qs", line: w2 });
    addConstraint(s, { kind: "pointOnLine", p: "qo", line: w0 });
    const r = solver.solve(s);
    expect(r.ok).toBe(true);
    const P = r.points;
    expect(P.qm.x).toBeCloseTo((P[p0].x + P[p1].x) / 2, 3);
    expect(P.qm.y).toBeCloseTo((P[p0].y + P[p1].y) / 2, 3);
    const d0 = { x: P[p1].x - P[p0].x, y: P[p1].y - P[p0].y };
    const crossO = d0.x * (P.qo.y - P[p0].y) - d0.y * (P.qo.x - P[p0].x);
    expect(Math.abs(crossO)).toBeLessThan(1e-3);
    const [a1, b1] = [P[s.lines[w1].p1], P[s.lines[w1].p2]];
    const d1 = { x: b1.x - a1.x, y: b1.y - a1.y };
    expect(Math.abs(d0.x * d1.x + d0.y * d1.y)).toBeLessThan(1e-3);
  });
});
