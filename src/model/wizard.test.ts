import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GcsWrapper, init_planegcs_module } from "@salusoft89/planegcs";
import { SketchSolver } from "../sketch/solver";
import { DEFAULT_ROOM_SETTINGS } from "./project";
import { buildRoomGeometry } from "./walls";
import { buildRoomSketch, SHAPES, validateSpec, wallLengths, type RoomShape, type WizardSpec } from "./wizard";

let solver: SketchSolver;
beforeAll(async () => {
  const mod = await init_planegcs_module();
  solver = new SketchSolver(new GcsWrapper(new mod.GcsSystem()));
});
afterAll(() => solver.dispose());

describe("room wizard", () => {
  it.each(["rect", "L", "U"] as RoomShape[])("builds a fully constrained %s room", (shape) => {
    const spec: WizardSpec = { shape, dims: { ...SHAPES[shape].defaults }, square: true, openings: [] };
    expect(validateSpec(spec)).toEqual([]);
    const s = buildRoomSketch(spec);
    const r = solver.solve(s);
    expect(r.ok).toBe(true);
    expect(r.dof).toBe(0);
    expect(buildRoomGeometry(s, DEFAULT_ROOM_SETTINGS).floors).toHaveLength(1);
  });

  it("computes dependent walls of an L room", () => {
    expect(wallLengths("L", { A: 5000, B: 2500, E: 2000, F: 4000 })).toMatchObject({ C: 3000, D: 1500 });
  });

  it("builds an out-of-square rectangle from four walls and a diagonal", () => {
    const spec: WizardSpec = { shape: "rect", dims: { A: 4000, B: 3000, C: 4020, D: 2990 }, diagonal: 5030, square: false, openings: [] };
    expect(validateSpec(spec)).toEqual([]);
    const s = buildRoomSketch(spec);
    const r = solver.solve(s);
    expect(r.ok).toBe(true);
    expect(r.dof).toBe(0);
    const ids = Object.keys(s.points);
    const p0 = r.points[ids[0]];
    const p2 = r.points[ids[2]];
    expect(Math.hypot(p2.x - p0.x, p2.y - p0.y)).toBeCloseTo(5030, 3);
  });

  it("places doors and windows and keeps the sketch fully constrained", () => {
    const spec: WizardSpec = {
      shape: "rect",
      dims: { A: 4000, B: 3000 },
      square: true,
      openings: [
        { kind: "door", wall: "A", offset: 200, width: 900, height: 2050, sill: 0 },
        { kind: "window", wall: "C", offset: 1400, width: 1200, height: 1400, sill: 850 },
      ],
    };
    expect(validateSpec(spec)).toEqual([]);
    const s = buildRoomSketch(spec);
    const r = solver.solve(s);
    expect(r.ok).toBe(true);
    expect(r.dof).toBe(0);
    for (const [id, p] of Object.entries(r.points)) Object.assign(s.points[id], p);
    const g = buildRoomGeometry(s, DEFAULT_ROOM_SETTINGS);
    expect(g.openings).toHaveLength(2);
  });

  it("rejects an opening that does not fit on its wall", () => {
    const spec: WizardSpec = {
      shape: "rect",
      dims: { A: 4000, B: 3000 },
      square: true,
      openings: [{ kind: "window", wall: "B", offset: 2500, width: 1200, height: 1400, sill: 850 }],
    };
    expect(validateSpec(spec)[0]).toMatch(/nie mieści się/);
  });

  it("rejects impossible L measurements", () => {
    expect(validateSpec({ shape: "L", dims: { A: 3000, B: 2500, E: 3500, F: 4000 }, square: true, openings: [] })[0]).toMatch(/E musi/);
  });
});
