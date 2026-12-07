import { describe, expect, it } from "vitest";
import { addPolygon } from "../sketch/examples";
import { emptySketch } from "../sketch/types";
import { autoCorner, cabinetTarget } from "./cabinetSnap";
import { CABINET_TEMPLATES, DEFAULT_KITCHEN, type Cabinet } from "./cabinets";
import { DEFAULT_ROOM_SETTINGS } from "./project";
import { buildRoomGeometry } from "./walls";

const s = emptySketch();
const { lines } = addPolygon(s, [
  [0, 0],
  [4000, 0],
  [4000, 3000],
  [0, 3000],
]);
const room = buildRoomGeometry(s, DEFAULT_ROOM_SETTINGS);
const existing: Cabinet = {
  id: "a",
  ...CABINET_TEMPLATES[0].make(DEFAULT_KITCHEN),
  place: { x: 0, y: 0, angle: 0 },
  attach: { line: lines[0], side: 1, offset: 1000 },
};
const q = { width: 600, depth: 560, angle: 0, skip: null, cabinets: [existing], sketch: s, room, tolerance: 80 };

describe("cabinetTarget", () => {
  it("sticks a cabinet to the wall it is dragged near", () => {
    const t = cabinetTarget({ ...q, cabinets: [], center: { x: 1003, y: 300 } });
    expect(t.attach).toEqual({ line: lines[0], side: 1, offset: 700 });
  });

  it("snaps the edge to a neighbouring cabinet", () => {
    const t = cabinetTarget({ ...q, center: { x: 1950, y: 280 } });
    expect(t.attach?.offset).toBeCloseTo(1600);
    expect(t.snapped).toBe(true);
  });

  it("snaps into the corner and onto the perpendicular wall", () => {
    const t = cabinetTarget({ ...q, cabinets: [], center: { x: 3740, y: 1500 } });
    expect(t.attach?.line).toBe(lines[1]);
  });

  it("stays free in the middle of the room", () => {
    const t = cabinetTarget({ ...q, center: { x: 2000, y: 1500 } });
    expect(t.attach).toBeUndefined();
    expect(t.place.x).toBeCloseTo(1700);
    expect(t.place.y).toBeCloseTo(1780);
  });

  it("turns a corner unit towards the nearer wall end", () => {
    // bottom wall runs (0,0)→(4000,0) with the room on its left: seen from the room, x = 0 is on the right
    expect(autoCorner({ line: lines[0], side: 1, offset: 0 }, 900, s)).toBe("right");
    expect(autoCorner({ line: lines[0], side: 1, offset: 3100 }, 900, s)).toBe("left");
  });
});
