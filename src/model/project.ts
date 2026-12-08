// Project document: what gets saved to a file / local storage.
import { emptySketch, type Sketch } from "../sketch/types";
import { DEFAULT_KITCHEN, emptyFurniture, ITEM_KINDS, ITEM_STYLES, type Cabinet, type FreezerLayout, type Furniture, type HobType, type HoodStyle, type KitchenSettings } from "./cabinets";
import { isMaterial, type MaterialSlot } from "./materials";

export interface RoomSettings {
  /** Floor-to-ceiling height, mm. */
  height: number;
  /** Default thickness of outer walls (built outwards from the drawn interior outline), mm. */
  exteriorThickness: number;
  /** Default thickness of partition walls (centred on the drawn line), mm. */
  partitionThickness: number;
}

export interface Room {
  sketch: Sketch;
  settings: RoomSettings;
}

export interface Project {
  format: "mebloinator";
  version: 2;
  name: string;
  room: Room;
  furniture: Furniture;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  height: 2600,
  exteriorThickness: 250,
  partitionThickness: 120,
};

export function newProject(name = "Nowy projekt", sketch: Sketch = emptySketch()): Project {
  return { format: "mebloinator", version: 2, name, room: { sketch, settings: { ...DEFAULT_ROOM_SETTINGS } }, furniture: emptyFurniture() };
}

export class ProjectFormatError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Parse and validate a project file. Throws ProjectFormatError with a user-facing (Polish) message. */
export function parseProject(text: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ProjectFormatError("Plik nie jest poprawnym plikiem JSON.");
  }
  if (!isObj(data) || data.format !== "mebloinator") throw new ProjectFormatError("To nie jest plik projektu Mebloinatora.");
  if (data.version !== 1 && data.version !== 2) throw new ProjectFormatError(`Nieobsługiwana wersja pliku: ${String(data.version)}.`);
  const room = data.room;
  if (!isObj(room) || !isObj(room.sketch) || !isObj(room.settings)) throw new ProjectFormatError("Brak danych pomieszczenia w pliku.");
  const sk = room.sketch;
  if (!isObj(sk.points) || !isObj(sk.lines) || !isObj(sk.constraints)) throw new ProjectFormatError("Uszkodzony szkic pomieszczenia.");
  for (const p of Object.values(sk.points)) {
    if (!isObj(p) || typeof p.id !== "string" || !isNum(p.x) || !isNum(p.y)) throw new ProjectFormatError("Uszkodzony punkt w szkicu.");
  }
  for (const l of Object.values(sk.lines)) {
    if (!isObj(l) || typeof l.p1 !== "string" || typeof l.p2 !== "string" || !(l.p1 in sk.points) || !(l.p2 in sk.points))
      throw new ProjectFormatError("Uszkodzona ściana w szkicu.");
  }
  const st = room.settings;
  const settings: RoomSettings = {
    height: isNum(st.height) ? st.height : DEFAULT_ROOM_SETTINGS.height,
    exteriorThickness: isNum(st.exteriorThickness) ? st.exteriorThickness : DEFAULT_ROOM_SETTINGS.exteriorThickness,
    partitionThickness: isNum(st.partitionThickness) ? st.partitionThickness : DEFAULT_ROOM_SETTINGS.partitionThickness,
  };
  (sk as Record<string, unknown>).openings ??= {};
  return {
    format: "mebloinator",
    version: 2,
    name: typeof data.name === "string" && data.name.trim() ? data.name : "Projekt",
    room: { sketch: sk as unknown as Sketch, settings },
    furniture: parseFurniture(data.furniture),
  };
}

const KINDS: string[] = ["base", "wall", "tall", "free", "fridge", "cooker", "hood", "slats", ...ITEM_KINDS];
const HOODS = ["chimney", "island", "slim"];
const HOBS = ["induction", "ceramic", "gas"];
const SINKS = ["single", "drainer", "oneHalf", "double"];
const FREEZERS = ["bottom", "top", "none", "side"];
const SECTIONS = ["door", "drawer", "flap", "open", "oven", "microwave", "dishwasher"];

function parseFurniture(data: unknown): Furniture {
  const out = emptyFurniture();
  if (data === undefined) return out; // version 1 files have no furniture
  if (!isObj(data) || !isObj(data.cabinets)) throw new ProjectFormatError("Uszkodzona lista mebli w pliku.");
  if (isObj(data.kitchen)) {
    const kd = data.kitchen;
    for (const key of Object.keys(DEFAULT_KITCHEN) as (keyof KitchenSettings)[]) {
      const def = DEFAULT_KITCHEN[key];
      if (typeof def === "number" && isNum(kd[key])) (out.kitchen as unknown as Record<string, unknown>)[key] = kd[key];
    }
    if (kd.handle === "bar" || kd.handle === "none") out.kitchen.handle = kd.handle;
    if (isObj(kd.materials)) {
      for (const slot of Object.keys(out.kitchen.materials) as MaterialSlot[]) {
        const id = kd.materials[slot];
        if (isMaterial(id)) out.kitchen.materials[slot] = id;
      }
    }
  }
  for (const [id, c] of Object.entries(data.cabinets)) {
    const ok =
      isObj(c) &&
      c.id === id &&
      typeof c.kind === "string" &&
      KINDS.includes(c.kind) &&
      ["width", "depth", "height", "elevation"].every((k) => isNum(c[k]) && (c[k] as number) >= 0) &&
      Array.isArray(c.sections) &&
      c.sections.every((sec) => isObj(sec) && typeof sec.type === "string" && SECTIONS.includes(sec.type)) &&
      (c.shape === undefined || c.shape === "box" || c.shape === "L" || c.shape === "diagonal") &&
      isObj(c.place) &&
      isNum(c.place.x) &&
      isNum(c.place.y) &&
      isNum(c.place.angle);
    if (!ok) throw new ProjectFormatError("Uszkodzona szafka w pliku.");
    const cab = c as unknown as Cabinet;
    out.cabinets[id] = { ...cab, name: typeof cab.name === "string" ? cab.name : "Szafka", worktop: cab.worktop !== false };
    const cc = out.cabinets[id];
    if (cab.frontMaterial !== undefined && !isMaterial(cab.frontMaterial)) delete cc.frontMaterial;
    if (cc.hob !== undefined && !HOBS.includes(cc.hob)) delete cc.hob;
    if (cc.hobWidth !== undefined && !isNum(cc.hobWidth)) delete cc.hobWidth;
    if (cc.sink !== undefined && !SINKS.includes(cc.sink)) delete cc.sink;
    if (cc.sinkWidth !== undefined && !isNum(cc.sinkWidth)) delete cc.sinkWidth;
    if (cc.sinkFinish !== undefined && !isMaterial(cc.sinkFinish)) delete cc.sinkFinish;
    if (cc.sinkSide !== undefined && cc.sinkSide !== "left" && cc.sinkSide !== "right") delete cc.sinkSide;
    cc.sections = cc.sections.map((sec) => {
      const out = { ...sec };
      if (out.columns !== undefined && !(isNum(out.columns) && out.columns >= 1 && out.columns <= 8)) delete out.columns;
      if (out.glass !== undefined && out.glass !== true) delete out.glass;
      return out;
    });
    if (cc.kind in ITEM_STYLES) {
      const styles = ITEM_STYLES[cc.kind as keyof typeof ITEM_STYLES];
      const it: Record<string, unknown> = isObj(cc.item) ? cc.item : {};
      cc.item = {
        style: typeof it.style === "string" && it.style in styles ? it.style : Object.keys(styles)[0],
        finish: isMaterial(it.finish) ? it.finish : "oak",
        accent: isMaterial(it.accent) ? it.accent : undefined,
      };
    } else delete cc.item;
    if (cc.width2 !== undefined && !isNum(cc.width2)) delete cc.width2;
    if (cc.corner !== undefined && cc.corner !== "left" && cc.corner !== "right") delete cc.corner;
    if (cc.kind === "slats") {
      const sl: Record<string, unknown> = isObj(cc.slats) ? cc.slats : {};
      cc.slats = {
        width: isNum(sl.width) && sl.width > 0 ? sl.width : 40,
        gap: isNum(sl.gap) && sl.gap >= 0 ? sl.gap : 30,
        finish: isMaterial(sl.finish) ? sl.finish : "oak",
        backing: isMaterial(sl.backing) ? sl.backing : undefined,
        rails: sl.rails === true ? true : undefined,
      };
    } else delete cc.slats;
    if (cc.kind === "fridge" || cc.kind === "cooker" || cc.kind === "hood") {
      const a: Record<string, unknown> = isObj(cc.appliance) ? cc.appliance : {};
      cc.appliance = {
        finish: isMaterial(a.finish) ? a.finish : "steel",
        freezer: typeof a.freezer === "string" && FREEZERS.includes(a.freezer) ? (a.freezer as FreezerLayout) : undefined,
        hinge: a.hinge === "left" || a.hinge === "right" ? a.hinge : undefined,
        hob: typeof a.hob === "string" && HOBS.includes(a.hob) ? (a.hob as HobType) : undefined,
        hood: typeof a.hood === "string" && HOODS.includes(a.hood) ? (a.hood as HoodStyle) : undefined,
      };
    } else delete cc.appliance;
  }
  return out;
}

export function serializeProject(p: Project): string {
  return JSON.stringify(p, null, 2);
}

const STORAGE_KEY = "mebloinator.project";

export function saveToStorage(p: Project) {
  try {
    localStorage.setItem(STORAGE_KEY, serializeProject(p));
  } catch {
    // Storage full or disabled: autosave is best-effort.
  }
}

export function loadFromStorage(): Project | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    return text ? parseProject(text) : null;
  } catch {
    return null;
  }
}
