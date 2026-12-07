// Project document: what gets saved to a file / local storage.
import { emptySketch, type Sketch } from "../sketch/types";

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
  version: 1;
  name: string;
  room: Room;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  height: 2600,
  exteriorThickness: 250,
  partitionThickness: 120,
};

export function newProject(name = "Nowy projekt", sketch: Sketch = emptySketch()): Project {
  return { format: "mebloinator", version: 1, name, room: { sketch, settings: { ...DEFAULT_ROOM_SETTINGS } } };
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
  if (data.version !== 1) throw new ProjectFormatError(`Nieobsługiwana wersja pliku: ${String(data.version)}.`);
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
  return {
    format: "mebloinator",
    version: 1,
    name: typeof data.name === "string" && data.name.trim() ? data.name : "Projekt",
    room: { sketch: sk as unknown as Sketch, settings },
  };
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
