import { describe, expect, it } from "vitest";
import { addPolygon } from "../sketch/examples";
import { emptySketch } from "../sketch/types";
import {
  CABINET_TEMPLATES,
  DEFAULT_KITCHEN,
  cabinetIssues,
  cabinetParts,
  cabinetPose,
  cabinetTop,
  carcass,
  elevationFronts,
  footprint,
  frontLayout,
  frontRuns,
  sectionHeights,
  sinkLayout,
  slatPositions,
  wallSnapStops,
  type Cabinet,
} from "./cabinets";
import { DEFAULT_ROOM_SETTINGS } from "./project";
import { buildRoomGeometry } from "./walls";

const k = DEFAULT_KITCHEN;

function make(id: string, attach?: Cabinet["attach"]): Cabinet {
  const t = CABINET_TEMPLATES.find((x) => x.id === id)!;
  return { id, ...t.make(k), place: { x: 0, y: 0, angle: 0 }, attach };
}

const round = (v: { x: number; y: number }) => `${Math.round(v.x)},${Math.round(v.y)}`;

describe("cabinet parts", () => {
  it("makes a base cabinet reach the worktop height", () => {
    const c = make("b-door");
    expect(carcass(c, k)).toEqual({ z0: 100, h: 762 });
    expect(cabinetTop(c, k)).toBe(900);
    const top = Math.max(...cabinetParts(c, k).map((p) => p.z + p.h));
    expect(top).toBe(900);
  });

  it("shares leftover height between automatic sections", () => {
    expect(sectionHeights([{ type: "drawer" }, { type: "drawer" }, { type: "drawer", height: 150 }], 750)).toEqual([300, 300, 150]);
    expect(sectionHeights([{ type: "door", height: 300 }, { type: "door", height: 300 }], 700)).toEqual([300, 400]);
  });

  it("lays out fronts with gaps inside the carcass outline", () => {
    const c = make("b-drawers3");
    const fronts = frontLayout(c, k);
    expect(fronts).toHaveLength(3);
    const { z0, h } = carcass(c, k);
    for (const f of fronts) {
      expect(f.x).toBeCloseTo(k.frontGap / 2);
      expect(f.w).toBeCloseTo(c.width - k.frontGap);
      expect(f.z).toBeGreaterThanOrEqual(z0);
      expect(f.z + f.h).toBeLessThanOrEqual(z0 + h);
    }
    // stacked bottom-up without overlaps
    for (let i = 1; i < fronts.length; i++) expect(fronts[i].z).toBeCloseTo(fronts[i - 1].z + fronts[i - 1].h + k.frontGap);
  });

  it("splits a two-door front into two leaves with handles in the middle", () => {
    const fronts = frontLayout(make("b-door2"), k);
    expect(fronts.map((f) => f.handle)).toEqual(["right", "left"]);
    expect(fronts[0].w + fronts[1].w + 2 * k.frontGap).toBeCloseTo(800);
  });

  it("keeps every carcass panel inside the cabinet box", () => {
    for (const t of CABINET_TEMPLATES.filter((x) => !x.id.includes("corner"))) {
      const c = make(t.id);
      const { z0, h } = carcass(c, k);
      for (const p of cabinetParts(c, k).filter((p) => p.role === "carcass" || p.role === "shelf" || p.role === "back")) {
        expect(p.x).toBeGreaterThanOrEqual(-0.01);
        expect(p.x + p.w).toBeLessThanOrEqual(c.width + 0.01);
        expect(p.y + p.d).toBeLessThanOrEqual(c.depth + 0.01);
        expect(p.z).toBeGreaterThanOrEqual(z0 - 0.01);
        expect(p.z + p.h).toBeLessThanOrEqual(z0 + h + 0.01);
      }
      expect(cabinetIssues(c, k)).toEqual([]);
    }
  });

  it("reports sections that do not fit", () => {
    const c = make("b-door");
    c.sections = [{ type: "drawer", height: 500 }, { type: "drawer", height: 500 }];
    expect(cabinetIssues(c, k)[0]).toMatch(/nie mieszczą się/);
  });
});

describe("cabinet placement", () => {
  // 4000 × 3000 room, counter-clockwise: the bottom wall runs (0,0)→(4000,0) with the room on its left.
  const s = emptySketch();
  const { lines } = addPolygon(s, [
    [0, 0],
    [4000, 0],
    [4000, 3000],
    [0, 3000],
  ]);
  const room = buildRoomGeometry(s, DEFAULT_ROOM_SETTINGS);

  it("stands a cabinet against the inner face of an outer wall, facing the room", () => {
    const c = make("b-door", { line: lines[0], side: 1, offset: 1000 });
    const pose = cabinetPose(c, s, room);
    expect(footprint(c, pose).map(round).sort()).toEqual(["1000,0", "1000,560", "1600,0", "1600,560"].sort());
    // the front faces into the room (+y), and the cabinet's left (seen from the front) is at x = 1600
    expect(round(pose.f)).toBe("0,1");
    expect(round(pose.o)).toBe("1600,0");
  });

  it("stands on the outer face when side is -1", () => {
    const c = make("b-door", { line: lines[0], side: -1, offset: 1000 });
    const fp = footprint(c, cabinetPose(c, s, room)).map(round).sort();
    expect(fp).toEqual(["1000,-250", "1000,-810", "1600,-250", "1600,-810"].sort());
  });

  it("follows the wall direction (top wall runs right to left)", () => {
    const c = make("b-door", { line: lines[2], side: 1, offset: 0 });
    // top wall runs (4000,3000)→(0,3000); its left normal points down into the room
    const fp = footprint(c, cabinetPose(c, s, room)).map(round).sort();
    expect(fp).toEqual(["3400,2440", "3400,3000", "4000,2440", "4000,3000"].sort());
  });

  it("offers wall ends and neighbouring cabinet edges as snap stops", () => {
    const a = make("b-door", { line: lines[0], side: 1, offset: 1000 });
    a.id = "a";
    const stops = wallSnapStops([a], s, room, lines[0], 1, null).map(Math.round);
    expect(stops).toContain(0);
    expect(stops).toContain(4000);
    expect(stops).toContain(1000);
    expect(stops).toContain(1600);
  });
});

describe("corner cabinets", () => {
  const bbox = (pts: { x: number; y: number }[]) => {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
  };

  it.each(["b-corner-l", "b-corner-d"])("keeps the panels of %s inside the outline, worktop included", (id) => {
    const c = make(id);
    expect(cabinetIssues(c, k)).toEqual([]);
    const pose = { o: { x: 0, y: 0 }, u: { x: 1, y: 0 }, f: { x: 0, y: 1 } };
    const [x0, y0, x1, y1] = bbox(footprint(c, pose, k.frontThickness + k.worktopOverhang));
    for (const p of cabinetParts(c, k)) {
      expect(p.x).toBeGreaterThanOrEqual(x0 - 0.01);
      expect(p.y).toBeGreaterThanOrEqual(y0 - 0.01);
      expect(p.x + p.w).toBeLessThanOrEqual(x1 + 30);
      expect(p.y + p.d).toBeLessThanOrEqual(y1 + 30);
    }
    const worktop = cabinetParts(c, k).find((p) => p.role === "worktop")!;
    expect(worktop.poly).toBeDefined();
    expect(Math.max(...cabinetParts(c, k).map((p) => p.z + p.h))).toBe(900);
  });

  it("gives an L unit two fronts facing into the corner", () => {
    const c = make("b-corner-l");
    const runs = frontRuns(c, k);
    expect(runs).toHaveLength(2);
    expect(runs.map((r) => Math.round(r.len))).toEqual([900 - 560, 900 - 560 - 18]);
    expect(elevationFronts(c, k).rects).toHaveLength(2);
  });

  it("cuts the corner of a diagonal unit with one slanted front", () => {
    const c = make("b-corner-d");
    const runs = frontRuns(c, k);
    expect(runs).toHaveLength(1);
    expect(runs[0].len).toBeCloseTo(Math.hypot(340, 340));
    const front = cabinetParts(c, k).find((p) => p.role === "front")!;
    expect(front.poly).toHaveLength(4);
  });

  it("mirrors a corner unit to the right", () => {
    const left = make("b-corner-l");
    const right = { ...left, corner: "right" as const };
    const pose = { o: { x: 0, y: 0 }, u: { x: 1, y: 0 }, f: { x: 0, y: 1 } };
    const l = footprint(left, pose).map(round).sort();
    const r = footprint(right, pose).map(round).sort();
    expect(l).toContain("0,900");
    expect(r).toContain("900,900");
    expect(r).not.toContain("0,900");
    // panels stay inside the cabinet's width after mirroring
    for (const p of cabinetParts(right, k)) expect(p.x).toBeGreaterThanOrEqual(-0.01);
    // the side arm's front now faces left (-x)
    expect(frontRuns(right, k).some((run) => run.n.x === -1)).toBe(true);
  });
});

describe("hobs and free-standing appliances", () => {
  it("puts a hob on top of the worktop of a base cabinet", () => {
    const cab = { ...make("b-hob"), hob: "induction" as const, hobWidth: 600 };
    const parts = cabinetParts(cab, k);
    const glass = parts.find((p) => p.name === "Płyta indukcyjna")!;
    expect(glass.z).toBe(k.worktopHeight);
    expect(Math.round(glass.w)).toBe(590);
    // Four printed zones on a 60 cm hob.
    expect(parts.filter((p) => p.name === "Pole grzewcze")).toHaveLength(4);
  });

  it("gives a gas hob burners and pan supports, and no hob to wall cabinets", () => {
    const gas = cabinetParts({ ...make("b-door"), hob: "gas" as const, hobWidth: 750 }, k);
    expect(gas.filter((p) => p.name === "Palnik")).toHaveLength(5);
    expect(gas.some((p) => p.name === "Ruszt" && p.holes)).toBe(true);
    expect(cabinetParts({ ...make("w-door"), hob: "gas" as const }, k).some((p) => p.name === "Palnik")).toBe(false);
  });

  it("warns when the hob is wider than the cabinet", () => {
    expect(cabinetIssues({ ...make("b-open"), hob: "ceramic" as const, hobWidth: 600 }, k).join()).toMatch(/szersza/);
  });

  it("builds a fridge standing on the floor, doors at its front", () => {
    const f = make("a-fridge");
    expect(carcass(f, k)).toEqual({ z0: 0, h: f.height });
    expect(cabinetTop(f, k)).toBe(f.height);
    const doors = cabinetParts(f, k).filter((p) => p.role === "front");
    expect(doors.map((d) => d.name).sort()).toEqual(["Drzwi lodówki", "Drzwi zamrażarki"]);
    for (const d of doors) expect(d.y + d.d).toBe(f.depth);
    expect(Math.max(...doors.map((d) => d.z + d.h))).toBe(f.height);
    expect(cabinetIssues(f, k)).toEqual([]);
  });

  it("splits a side-by-side fridge vertically", () => {
    const doors = cabinetParts(make("a-fridge-sbs"), k).filter((p) => p.role === "front");
    expect(doors).toHaveLength(2);
    expect(doors[0].z).toBe(doors[1].z);
    expect(doors[0].w + doors[1].w).toBeLessThan(910);
  });

  it("builds a cooker with an oven door, knobs and its hob on top", () => {
    const c = make("a-cooker-gas");
    expect(c.height).toBe(k.worktopHeight - 50);
    const parts = cabinetParts(c, k);
    expect(parts.some((p) => p.name === "Drzwi piekarnika" && p.finish === "glass")).toBe(true);
    expect(parts.filter((p) => p.name === "Pokrętło")).toHaveLength(6);
    expect(parts.filter((p) => p.name === "Palnik")).toHaveLength(4);
    const top = Math.max(...parts.filter((p) => p.name === "Płyta gazowa").map((p) => p.z));
    expect(top).toBe(c.height - 6);
  });

  it("does not add front thickness in front of an appliance", () => {
    const f = make("a-fridge");
    const pose = cabinetPose(f, emptySketch(), buildRoomGeometry(emptySketch(), DEFAULT_ROOM_SETTINGS));
    const ys = footprint(f, pose).map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(f.depth);
  });
});

describe("sinks", () => {
  it("cuts the worktop for the bowls and hangs them below it", () => {
    const cab = make("b-sink");
    const parts = cabinetParts(cab, k);
    const top = parts.find((p) => p.role === "worktop")!;
    expect(top.holes).toHaveLength(1);
    const bowl = parts.find((p) => p.name === "Komora – ścianki")!;
    expect(bowl.z + bowl.h).toBe(k.worktopHeight);
    expect(bowl.z).toBeLessThan(k.worktopHeight - 150);
    expect(parts.filter((p) => p.name === "Ociekacz").length).toBeGreaterThan(3);
    expect(parts.some((p) => p.name === "Bateria")).toBe(true);
    // No front rail through the bowl.
    expect(parts.some((p) => p.name === "Trawers przedni")).toBe(false);
  });

  it("lays out double and 1.5 bowls inside the rim, mirrored by side", () => {
    const at = (type: "double" | "oneHalf", side: "left" | "right") => sinkLayout({ type, side, finish: "steel", cx: 400, cy: 300, w: 800, d: 500 });
    const d = at("double", "left");
    expect(d.bowls).toHaveLength(2);
    for (const b of d.bowls) {
      expect(b.x0).toBeGreaterThanOrEqual(d.rim.x0);
      expect(b.x1).toBeLessThanOrEqual(d.rim.x1);
    }
    const l = at("oneHalf", "left");
    const r = at("oneHalf", "right");
    expect(l.bowls[0].x1 - l.bowls[0].x0).toBeGreaterThan(l.bowls[1].x1 - l.bowls[1].x0);
    expect(l.bowls[0].x0 + r.bowls[0].x1).toBeCloseTo(800);
  });

  it("warns about a too wide sink and a drawer under it", () => {
    const cab: Cabinet = { ...make("b-drawers3"), sink: "drainer", sinkWidth: 780 };
    const issues = cabinetIssues(cab, k).join(" ");
    expect(issues).toMatch(/szerszy/);
    expect(issues).toMatch(/szuflada/);
  });
});

describe("dishwasher, hoods and slats", () => {
  it("builds a 45 and a 60 dishwasher unit without a carcass, under the worktop", () => {
    for (const [id, w] of [["b-dw45", 450], ["b-dw60", 600]] as const) {
      const cab = make(id);
      expect(cab.width).toBe(w);
      const parts = cabinetParts(cab, k);
      expect(parts.some((p) => p.role === "carcass" || p.role === "back")).toBe(false);
      const front = parts.find((p) => p.name === "Front zmywarki")!;
      expect(front.z).toBeGreaterThanOrEqual(k.plinthHeight);
      expect(parts.some((p) => p.role === "worktop")).toBe(true);
      expect(cabinetIssues(cab, k)).toEqual([]);
    }
  });

  it("warns when the dishwasher niche is the wrong size", () => {
    const cab = { ...make("b-dw60"), width: 550 };
    expect(cabinetIssues(cab, k).join()).toMatch(/45 cm/);
    const low = cabinetIssues(make("b-dw60"), { ...k, worktopHeight: 850 }).join();
    expect(low).toMatch(/pod blatem/i);
  });

  it("hangs a chimney hood 650 mm above the worktop with its chimney against the wall", () => {
    const h = make("a-hood");
    expect(h.elevation).toBe(k.worktopHeight + 650);
    expect(cabinetTop(h, k)).toBe(2600);
    const parts = cabinetParts(h, k);
    const chimney = parts.find((p) => p.name === "Komin")!;
    expect(chimney.y).toBe(0);
    expect(chimney.z + chimney.h).toBe(2600);
    const island = cabinetParts(make("a-hood-island"), k).find((p) => p.name === "Komin")!;
    expect(island.y).toBeGreaterThan(0);
  });

  it("spreads slats evenly with a slat at both ends", () => {
    const s = make("s-screen");
    const xs = slatPositions(s);
    expect(xs[0]).toBe(0);
    expect(xs[xs.length - 1] + 40).toBeCloseTo(s.width);
    const gaps = xs.slice(1).map((x, i) => x - xs[i] - 40);
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0]);
    expect(gaps[0]).toBeGreaterThanOrEqual(30);
    const parts = cabinetParts(s, k);
    expect(parts.filter((p) => p.name === "Lamela")).toHaveLength(xs.length);
    expect(cabinetParts(make("s-panel"), k).some((p) => p.name === "Płyta tylna")).toBe(true);
    expect(cabinetParts(make("s-screen-rails"), k).some((p) => p.name === "Listwa górna")).toBe(true);
  });
});
