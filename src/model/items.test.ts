import { describe, expect, it } from "vitest";
import { addPolygon, constrainedL } from "../sketch/examples";
import { emptySketch } from "../sketch/types";
import { cabinetTarget } from "./cabinetSnap";
import { CABINET_TEMPLATES, cabinetIssues, cabinetParts, DEFAULT_KITCHEN, frontLayout, isItem, type Cabinet } from "./cabinets";
import { newProject, parseProject, serializeProject, DEFAULT_ROOM_SETTINGS } from "./project";
import { buildRoomGeometry } from "./walls";

const make = (id: string, patch: Partial<Cabinet> = {}): Cabinet => {
  const t = CABINET_TEMPLATES.find((x) => x.id === id)!;
  return { id, ...t.make(DEFAULT_KITCHEN), place: { x: 0, y: 0, angle: 0 }, ...patch };
};

const finite = (c: Cabinet) =>
  cabinetParts(c, DEFAULT_KITCHEN).every((p) => [p.x, p.y, p.z, p.w, p.d, p.h].every(Number.isFinite) && (p.poly ?? []).every((v) => Number.isFinite(v.x) && Number.isFinite(v.y)));

describe("living room furniture, cat trees and coffee machines", () => {
  const ids = ["k-sofa3", "k-sofa2", "k-corner", "k-corner-big", "k-armchair", "t-coffee", "t-coffee-round", "t-coffee-nest", "t-side", "c-small", "c-tower", "c-extreme", "e-auto", "e-espresso", "e-cafe", "e-capsule", "e-drip"];

  it.each(ids)("%s builds finite parts inside its outline, without warnings", (id) => {
    const c = make(id);
    expect(isItem(c)).toBe(true);
    const parts = cabinetParts(c, DEFAULT_KITCHEN);
    expect(parts.length).toBeGreaterThanOrEqual(3);
    expect(finite(c)).toBe(true);
    const W2 = c.shape === "L" ? (c.width2 ?? c.width) : c.depth;
    for (const p of parts) {
      expect(p.x).toBeGreaterThanOrEqual(-1);
      expect(p.x + p.w).toBeLessThanOrEqual(c.width + 1);
      expect(p.y).toBeGreaterThanOrEqual(-1);
      // Portafilter handles stick out at the front; nothing else does.
      if (p.name !== "Rączka kolby") expect(p.y + p.d).toBeLessThanOrEqual(Math.max(c.depth, W2) + 1);
    }
    expect(cabinetIssues(c, DEFAULT_KITCHEN)).toEqual([]);
  });

  it("mirrors a corner sofa when the corner is on the right", () => {
    const left = cabinetParts(make("k-corner"), DEFAULT_KITCHEN);
    const right = cabinetParts(make("k-corner", { corner: "right" }), DEFAULT_KITCHEN);
    const c = make("k-corner");
    expect(right.length).toBe(left.length);
    left.forEach((p, i) => expect(right[i].x).toBeCloseTo(c.width - p.x - p.w));
  });

  it("builds an extreme cat tree up to the ceiling with houses, hammocks and beds", () => {
    const parts = cabinetParts(make("c-extreme"), DEFAULT_KITCHEN);
    const names = new Set(parts.map((p) => p.name));
    for (const n of ["Słupek z sizalu", "Domek – dach", "Hamak", "Legowisko", "Kładka", "Rozpórka sufitowa"]) expect(names).toContain(n);
    expect(Math.max(...parts.map((p) => p.z + p.h))).toBeCloseTo(2600);
  });

  it("puts coffee machines on the worktop", () => {
    const c = make("e-auto");
    expect(c.elevation).toBe(DEFAULT_KITCHEN.worktopHeight);
    expect(Math.min(...cabinetParts(c, DEFAULT_KITCHEN).map((p) => p.z))).toBeGreaterThanOrEqual(DEFAULT_KITCHEN.worktopHeight);
  });

  it("warns about a corner sofa with arms that are too short", () => {
    expect(cabinetIssues(make("k-corner", { width2: 1000 }), DEFAULT_KITCHEN).join()).toMatch(/Ramiona/);
  });
});

describe("free-standing cabinets", () => {
  it("splits a band into fronts side by side, with dividers", () => {
    const c = make("f-tv-legs");
    const fronts = frontLayout(c, DEFAULT_KITCHEN);
    expect(fronts).toHaveLength(4);
    expect(fronts.map((f) => f.handle)).toEqual(["right", "left", "right", "left"]);
    expect(cabinetParts(c, DEFAULT_KITCHEN).filter((p) => p.name === "Przegroda pionowa")).toHaveLength(3);
  });

  it("stands on legs in the body decor, with no plinth", () => {
    const parts = cabinetParts(make("f-tv-legs"), DEFAULT_KITCHEN);
    expect(parts.filter((p) => p.name === "Nóżka")).toHaveLength(6);
    expect(parts.some((p) => p.role === "plinth")).toBe(false);
    expect(parts.filter((p) => p.role === "carcass").every((p) => p.finish === "oak")).toBe(true);
  });

  it("gives display cabinet doors a frame and clear glass", () => {
    const parts = cabinetParts(make("f-vitrine"), DEFAULT_KITCHEN);
    expect(parts.filter((p) => p.finish === "clear")).toHaveLength(2);
    expect(parts.filter((p) => p.name === "Rama")).toHaveLength(8);
  });
});

describe("turnable pieces near walls", () => {
  const s = emptySketch();
  const { lines } = addPolygon(s, [
    [0, 0],
    [4000, 0],
    [4000, 3000],
    [0, 3000],
  ]);
  const room = buildRoomGeometry(s, DEFAULT_ROOM_SETTINGS);
  const base = { width: 1200, depth: 40, skip: null, cabinets: [], sketch: s, room, tolerance: 20, turnable: true };

  it("keeps a slat screen across the wall and butts its end against it", () => {
    // Screen turned 90°: it runs away from the bottom wall (y = 0).
    const t = cabinetTarget({ ...base, angle: Math.PI / 2, center: { x: 2000, y: 615 } });
    expect(t.attach).toBeUndefined();
    expect(t.snapped).toBe(true);
    expect(t.place.angle).toBeCloseTo(Math.PI / 2);
    // u = (0, 1), f = (1, 0): the screen spans y from place.y to place.y + 1200.
    expect(t.place.y).toBeCloseTo(0);
  });

  it("pushes it out of the wall instead of letting it stick in", () => {
    const t = cabinetTarget({ ...base, angle: Math.PI / 2, center: { x: 2000, y: 300 } });
    expect(t.place.y).toBeCloseTo(0);
  });

  it("still sticks to a wall it is parallel to", () => {
    const t = cabinetTarget({ ...base, angle: 0, center: { x: 2000, y: 100 } });
    expect(t.attach?.line).toBe(lines[0]);
  });

  it("leaves it alone in the middle of the room", () => {
    const t = cabinetTarget({ ...base, angle: Math.PI / 2, center: { x: 2000, y: 1500 } });
    expect(t.snapped).toBe(false);
    expect(t.place.y).toBeCloseTo(900);
  });
});

describe("files", () => {
  it("round-trips the new kinds, columns and glass", () => {
    const p = newProject("Salon", constrainedL());
    for (const id of ["f-vitrine", "k-corner", "c-extreme", "e-espresso", "t-coffee-nest"]) p.furniture.cabinets[id] = make(id);
    expect(parseProject(serializeProject(p))).toEqual(p);
  });

  it("repairs unknown styles and bad columns", () => {
    const p = newProject("Salon", constrainedL());
    p.furniture.cabinets.a = make("c-small", { id: "a", item: { style: "rakieta", finish: "nope" } });
    p.furniture.cabinets.b = make("f-tv-legs", { id: "b" });
    p.furniture.cabinets.b.sections[0].columns = 99;
    const back = parseProject(serializeProject(p));
    expect(back.furniture.cabinets.a.item?.style).toBe("small");
    expect(back.furniture.cabinets.b.sections[0].columns).toBeUndefined();
  });
});
