import { describe, expect, it } from "vitest";
import { constrainedL } from "../sketch/examples";
import { newProject, parseProject, ProjectFormatError, serializeProject } from "./project";

describe("project files", () => {
  it("round-trips a project through JSON", () => {
    const p = newProject("Moja kuchnia", constrainedL());
    p.room.settings.height = 2750;
    Object.values(p.room.sketch.lines)[0].thickness = 400;
    const back = parseProject(serializeProject(p));
    expect(back).toEqual(p);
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
