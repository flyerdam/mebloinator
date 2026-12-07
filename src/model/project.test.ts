import { describe, expect, it } from "vitest";
import { constrainedL } from "../sketch/examples";
import { CABINET_TEMPLATES, DEFAULT_KITCHEN } from "./cabinets";
import { newProject, parseProject, ProjectFormatError, serializeProject } from "./project";

describe("project files", () => {
  it("round-trips a project through JSON", () => {
    const p = newProject("Moja kuchnia", constrainedL());
    p.room.settings.height = 2750;
    Object.values(p.room.sketch.lines)[0].thickness = 400;
    const back = parseProject(serializeProject(p));
    expect(back).toEqual(p);
  });

  it("round-trips cabinets and kitchen settings", () => {
    const p = newProject("Kuchnia", constrainedL());
    const line = Object.keys(p.room.sketch.lines)[0];
    p.furniture.kitchen.worktopHeight = 920;
    p.furniture.cabinets.c1 = { id: "c1", ...CABINET_TEMPLATES[0].make(DEFAULT_KITCHEN), place: { x: 0, y: 0, angle: 0 }, attach: { line, side: 1, offset: 200 } };
    expect(parseProject(serializeProject(p))).toEqual(p);
  });

  it("opens version 1 files without furniture", () => {
    const p = newProject("Stary", constrainedL()) as unknown as Record<string, unknown>;
    p.version = 1;
    delete p.furniture;
    const back = parseProject(JSON.stringify(p));
    expect(back.version).toBe(2);
    expect(back.furniture.cabinets).toEqual({});
    expect(back.furniture.kitchen).toEqual(DEFAULT_KITCHEN);
  });

  it("rejects a broken cabinet", () => {
    const p = newProject("x", constrainedL()) as unknown as { furniture: { cabinets: Record<string, unknown> } };
    p.furniture.cabinets.c1 = { id: "c1", kind: "sofa" };
    expect(() => parseProject(JSON.stringify(p))).toThrow(/szafka/);
  });

  it("fills in missing settings with defaults", () => {
    const p = newProject("x", constrainedL()) as unknown as { room: { settings: Record<string, unknown> } };
    p.room.settings = { height: 2400 };
    const back = parseProject(JSON.stringify(p));
    expect(back.room.settings.height).toBe(2400);
    expect(back.room.settings.exteriorThickness).toBeGreaterThan(0);
  });

  it.each([
    ["not json", "{oops"],
    ["foreign file", JSON.stringify({ hello: 1 })],
    ["future version", JSON.stringify({ format: "mebloinator", version: 99 })],
    ["line to missing point", JSON.stringify({ format: "mebloinator", version: 1, room: { settings: {}, sketch: { points: {}, lines: { l: { id: "l", p1: "a", p2: "b" } }, constraints: {} } } })],
  ])("rejects %s with a readable error", (_name, text) => {
    expect(() => parseProject(text)).toThrow(ProjectFormatError);
  });
});

describe("appliances and colours in files", () => {
  it("round-trips appliances, hobs and custom colours", () => {
    const p = newProject("AGD", constrainedL());
    const t = (id: string) => CABINET_TEMPLATES.find((x) => x.id === id)!.make(DEFAULT_KITCHEN);
    p.furniture.cabinets.f = { id: "f", ...t("a-fridge-sbs"), place: { x: 0, y: 0, angle: 0 } };
    p.furniture.cabinets.h = { id: "h", ...t("b-hob"), place: { x: 1000, y: 0, angle: 0 } };
    p.furniture.kitchen.materials.front = "color:#5a7d6c:polysk";
    const back = parseProject(serializeProject(p));
    expect(back.furniture.cabinets.f.appliance).toEqual({ finish: "steel", freezer: "side", hinge: "right", hob: undefined });
    expect(back.furniture.cabinets.h.hob).toBe("induction");
    expect(back.furniture.kitchen.materials.front).toBe("color:#5a7d6c:polysk");
  });

  it("drops unknown hob types and broken colours", () => {
    const p = newProject("AGD", constrainedL());
    p.furniture.cabinets.h = { id: "h", ...CABINET_TEMPLATES[0].make(DEFAULT_KITCHEN), place: { x: 0, y: 0, angle: 0 }, hob: "plasma" as never };
    p.furniture.kitchen.materials.front = "color:red:mat";
    const back = parseProject(serializeProject(p));
    expect(back.furniture.cabinets.h.hob).toBeUndefined();
    expect(back.furniture.kitchen.materials.front).toBe("white-matt");
  });
});

describe("hoods, slats and dishwashers in files", () => {
  it("round-trips them", () => {
    const p = newProject("Inne", constrainedL());
    const t = (id: string) => CABINET_TEMPLATES.find((x) => x.id === id)!.make(DEFAULT_KITCHEN);
    p.furniture.cabinets.h = { id: "h", ...t("a-hood-island"), place: { x: 0, y: 0, angle: 0 } };
    p.furniture.cabinets.s = { id: "s", ...t("s-panel"), place: { x: 0, y: 0, angle: 0 } };
    p.furniture.cabinets.d = { id: "d", ...t("b-dw45"), place: { x: 0, y: 0, angle: 0 } };
    const back = parseProject(serializeProject(p));
    expect(back.furniture.cabinets.h.appliance?.hood).toBe("island");
    expect(back.furniture.cabinets.s.slats).toEqual({ width: 30, gap: 15, finish: "oak", backing: "black-matt", rails: undefined });
    expect(back.furniture.cabinets.d.sections[0].type).toBe("dishwasher");
  });
});
