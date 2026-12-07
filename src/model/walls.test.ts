import { describe, expect, it } from "vitest";
import { addPolygon, constrainedL } from "../sketch/examples";
import { emptySketch, type Sketch } from "../sketch/types";
import { DEFAULT_ROOM_SETTINGS } from "./project";
import { buildRoomGeometry } from "./walls";

const settings = { ...DEFAULT_ROOM_SETTINGS, exteriorThickness: 200, partitionThickness: 100 };

function bbox(pts: { x: number; y: number }[]) {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

function rectangle(clockwise = false): Sketch {
  const s = emptySketch();
  const pts: [number, number][] = [[0, 0], [4000, 0], [4000, 3000], [0, 3000]];
  addPolygon(s, clockwise ? pts.reverse() : pts);
  return s;
}

describe("buildRoomGeometry", () => {
  it.each([false, true])("grows outer walls outwards (clockwise outline: %s)", (cw) => {
    const g = buildRoomGeometry(rectangle(cw), settings);
    expect(g.walls).toHaveLength(4);
    expect(g.walls.every((w) => w.kind === "exterior")).toBe(true);
    const all = bbox(g.walls.flatMap((w) => w.footprint));
    expect(all).toEqual({ x0: -200, x1: 4200, y0: -200, y1: 3200 });
    expect(g.floors).toHaveLength(1);
  });

  it("mitres outer corners so walls meet without gaps", () => {
    const g = buildRoomGeometry(rectangle(), settings);
    const corners = g.walls.flatMap((w) => w.footprint).map((p) => `${Math.round(p.x)},${Math.round(p.y)}`);
    expect(corners).toContain("-200,-200");
    expect(corners).toContain("4200,3200");
    // interior corners sit exactly on the drawn outline
    expect(corners).toContain("0,0");
    expect(corners).toContain("4000,3000");
  });

  it("handles the reflex corner of an L-shaped room", () => {
    const g = buildRoomGeometry(constrainedL(), settings);
    expect(g.walls.every((w) => w.kind === "exterior")).toBe(true);
    const all = bbox(g.walls.flatMap((w) => w.footprint));
    expect(all).toEqual({ x0: -200, x1: 5200, y0: -200, y1: 4200 });
    const corners = g.walls.flatMap((w) => w.footprint).map((p) => `${Math.round(p.x)},${Math.round(p.y)}`);
    expect(corners).toContain("2700,2700"); // outer mitre of the inner corner at (2500, 2500)
  });

  it("centres a partition that splits the room in two", () => {
    const s = rectangle();
    const ids = Object.keys(s.points);
    // join bottom edge midpoint to top edge midpoint through new points on those edges
    const lines = Object.values(s.lines);
    const bottom = lines.find((l) => s.points[l.p1].y === 0 && s.points[l.p2].y === 0)!;
    const top = lines.find((l) => s.points[l.p1].y === 3000 && s.points[l.p2].y === 3000)!;
    s.points.m1 = { id: "m1", x: 2000, y: 0 };
    s.points.m2 = { id: "m2", x: 2000, y: 3000 };
    s.lines[bottom.id] = { ...bottom, p2: "m1" };
    s.lines.b2 = { id: "b2", p1: "m1", p2: bottom.p2 };
    s.lines[top.id] = { ...top, p2: "m2" };
    s.lines.t2 = { id: "t2", p1: "m2", p2: top.p2 };
    s.lines.part = { id: "part", p1: "m1", p2: "m2" };
    expect(ids.length).toBe(4);
    const g = buildRoomGeometry(s, settings);
    const part = g.walls.find((w) => w.line === "part")!;
    expect(part.kind).toBe("partition");
    expect(part.lo).toBe(-50);
    expect(part.hi).toBe(50);
    expect(g.walls.filter((w) => w.kind === "exterior")).toHaveLength(6);
    expect(g.floors).toHaveLength(2);
  });

  it("treats a dangling wall stub inside the room as a partition and keeps one floor", () => {
    const s = rectangle();
    const corner = Object.values(s.points).find((p) => p.x === 0 && p.y === 0)!;
    s.points.tip = { id: "tip", x: 1500, y: 1500 };
    s.lines.stub = { id: "stub", p1: corner.id, p2: "tip" };
    const g = buildRoomGeometry(s, settings);
    expect(g.walls.find((w) => w.line === "stub")!.kind).toBe("partition");
    expect(g.walls.filter((w) => w.kind === "exterior")).toHaveLength(4);
    expect(g.floors).toHaveLength(1);
    expect(g.floors[0]).toHaveLength(4);
  });

  it("uses a per-wall thickness override", () => {
    const s = rectangle();
    const first = Object.values(s.lines)[0];
    first.thickness = 400;
    const g = buildRoomGeometry(s, settings);
    expect(g.walls.find((w) => w.line === first.id)!.thickness).toBe(400);
    expect(bbox(g.walls.flatMap((w) => w.footprint)).y0).toBe(-400);
  });

  it("ignores construction lines", () => {
    const s = rectangle();
    Object.values(s.lines)[0].construction = true;
    const g = buildRoomGeometry(s, settings);
    expect(g.walls).toHaveLength(3);
    expect(g.floors).toHaveLength(0);
  });
});
