// Material catalogue: decors for fronts, worktops, carcasses, plinths and handles.
// Textures are generated procedurally (see ui/textures.ts), so the catalogue is plain data.

export type Pattern = "solid" | "wood" | "marble" | "granite" | "concrete" | "fabric" | "rope";

export interface MaterialDef {
  id: string;
  name: string;
  pattern: Pattern;
  /** Base colour. */
  base: string;
  /** Grain / vein / speckle colour. */
  accent?: string;
  /** 0 = dead matt, 1 = high gloss. */
  gloss: number;
  metal?: boolean;
  /** See-through (glass): 0 = invisible, 1 = opaque. */
  opacity?: number;
  /** Size of one texture tile, mm. */
  tile?: number;
}

export const MATERIALS: MaterialDef[] = [
  { id: "white-matt", name: "Biały mat", pattern: "solid", base: "#f3f2ef", gloss: 0.12 },
  { id: "white-gloss", name: "Biały połysk", pattern: "solid", base: "#f7f7f5", gloss: 0.9 },
  { id: "light-grey", name: "Jasnoszary", pattern: "solid", base: "#cfd0cf", gloss: 0.15 },
  { id: "cashmere", name: "Kaszmir", pattern: "solid", base: "#d3c7b8", gloss: 0.15 },
  { id: "sage", name: "Szałwiowa zieleń", pattern: "solid", base: "#9ea890", gloss: 0.15 },
  { id: "navy", name: "Granat", pattern: "solid", base: "#2d3b52", gloss: 0.2 },
  { id: "graphite", name: "Grafit", pattern: "solid", base: "#3c3f44", gloss: 0.15 },
  { id: "black-matt", name: "Czarny mat", pattern: "solid", base: "#1d1e20", gloss: 0.1 },
  { id: "oak", name: "Dąb naturalny", pattern: "wood", base: "#c49a6c", accent: "#94673f", gloss: 0.2, tile: 1000 },
  { id: "oak-white", name: "Dąb bielony", pattern: "wood", base: "#ddd0bc", accent: "#b7a283", gloss: 0.15, tile: 1000 },
  { id: "walnut", name: "Orzech", pattern: "wood", base: "#6e4b33", accent: "#43291a", gloss: 0.25, tile: 1000 },
  { id: "ash-black", name: "Jesion czarny", pattern: "wood", base: "#2e2a27", accent: "#4f4741", gloss: 0.15, tile: 1000 },
  { id: "oak-sonoma", name: "Dąb sonoma", pattern: "wood", base: "#d6b685", accent: "#b48c5a", gloss: 0.15, tile: 1000 },
  { id: "oak-honey", name: "Dąb miodowy", pattern: "wood", base: "#c98d4c", accent: "#9a6430", gloss: 0.2, tile: 1000 },
  { id: "oak-smoked", name: "Dąb wędzony", pattern: "wood", base: "#5e4634", accent: "#3b2a1e", gloss: 0.2, tile: 1000 },
  { id: "oak-grey", name: "Dąb szary", pattern: "wood", base: "#a49d92", accent: "#7d766b", gloss: 0.15, tile: 1000 },
  { id: "beech", name: "Buk", pattern: "wood", base: "#dcb48c", accent: "#c08f63", gloss: 0.2, tile: 1000 },
  { id: "ash", name: "Jesion naturalny", pattern: "wood", base: "#e3d2b2", accent: "#bca37b", gloss: 0.15, tile: 1000 },
  { id: "cherry", name: "Wiśnia", pattern: "wood", base: "#a3613d", accent: "#73391f", gloss: 0.3, tile: 1000 },
  { id: "teak", name: "Tek", pattern: "wood", base: "#8f5f36", accent: "#62401f", gloss: 0.25, tile: 1000 },
  { id: "pine", name: "Sosna", pattern: "wood", base: "#e4c38e", accent: "#c4955a", gloss: 0.15, tile: 1000 },
  { id: "wenge", name: "Wenge", pattern: "wood", base: "#3f2d23", accent: "#1f1510", gloss: 0.2, tile: 1000 },
  { id: "marble-white", name: "Marmur biały", pattern: "marble", base: "#eeeeeb", accent: "#8f969c", gloss: 0.65, tile: 1600 },
  { id: "marble-black", name: "Marmur czarny", pattern: "marble", base: "#1e1f22", accent: "#d8d6d0", gloss: 0.65, tile: 1600 },
  { id: "granite", name: "Granit grafitowy", pattern: "granite", base: "#2f3133", accent: "#9a9c9e", gloss: 0.55, tile: 600 },
  { id: "quartz-white", name: "Konglomerat biały", pattern: "granite", base: "#efede8", accent: "#b9b6ae", gloss: 0.45, tile: 600 },
  { id: "concrete", name: "Beton", pattern: "concrete", base: "#a8a7a2", accent: "#7f7e79", gloss: 0.05, tile: 1500 },
  { id: "steel", name: "Stal szczotkowana", pattern: "solid", base: "#b8bcc0", gloss: 0.55, metal: true },
  { id: "aluminium", name: "Aluminium", pattern: "solid", base: "#c9cdd1", gloss: 0.5, metal: true },
  { id: "black-metal", name: "Czarny metal", pattern: "solid", base: "#26272a", gloss: 0.4, metal: true },
  { id: "brass", name: "Mosiądz", pattern: "solid", base: "#b9965a", gloss: 0.6, metal: true },
  { id: "red-gloss", name: "Czerwony połysk", pattern: "solid", base: "#b3202a", gloss: 0.85 },
  { id: "fabric-grey", name: "Tkanina szara", pattern: "fabric", base: "#8d8f93", accent: "#6f7175", gloss: 0.02, tile: 200 },
  { id: "fabric-light", name: "Tkanina jasnoszara", pattern: "fabric", base: "#c9c7c2", accent: "#aeaca6", gloss: 0.02, tile: 200 },
  { id: "boucle", name: "Bouclé kremowe", pattern: "fabric", base: "#e8e1d4", accent: "#cfc6b5", gloss: 0.02, tile: 120 },
  { id: "fabric-green", name: "Welur butelkowa zieleń", pattern: "fabric", base: "#2f4f3e", accent: "#22392d", gloss: 0.12, tile: 200 },
  { id: "fabric-navy", name: "Welur granatowy", pattern: "fabric", base: "#27344d", accent: "#1c263a", gloss: 0.12, tile: 200 },
  { id: "fabric-mustard", name: "Tkanina musztardowa", pattern: "fabric", base: "#c69a2e", accent: "#a47c1f", gloss: 0.02, tile: 200 },
  { id: "fabric-terracotta", name: "Tkanina terakota", pattern: "fabric", base: "#b5603f", accent: "#934a2e", gloss: 0.02, tile: 200 },
  { id: "fabric-pink", name: "Pudrowy róż", pattern: "fabric", base: "#d8b2ac", accent: "#bf9891", gloss: 0.02, tile: 200 },
  { id: "leather-cognac", name: "Skóra koniak", pattern: "solid", base: "#8a4b25", gloss: 0.4 },
  { id: "leather-black", name: "Skóra czarna", pattern: "solid", base: "#1f1d1c", gloss: 0.4 },
  { id: "sisal", name: "Sizal", pattern: "rope", base: "#cbb68b", accent: "#9c8558", gloss: 0.02, tile: 400 },
  { id: "linen-white", name: "Pościel biała", pattern: "fabric", base: "#f1efe9", accent: "#e1ddd3", gloss: 0.02, tile: 150 },
  { id: "linen-beige", name: "Len beżowy", pattern: "fabric", base: "#d9cbb4", accent: "#c3b399", gloss: 0.02, tile: 150 },
  { id: "linen-grey", name: "Len szary", pattern: "fabric", base: "#a9aaa6", accent: "#93948f", gloss: 0.02, tile: 150 },
  { id: "glass-clear", name: "Szkło bezbarwne", pattern: "solid", base: "#d6e6e4", gloss: 0.95, opacity: 0.28 },
  { id: "glass-smoked", name: "Szkło dymione", pattern: "solid", base: "#3f444a", gloss: 0.95, opacity: 0.6 },
  { id: "glass-frosted", name: "Szkło satynowe", pattern: "solid", base: "#e8ecec", gloss: 0.35, opacity: 0.75 },
];

const BY_ID = new Map(MATERIALS.map((m) => [m.id, m]));

export type Finish = "mat" | "polysk";
export const FINISH_LABELS: Record<Finish, string> = { mat: "mat", polysk: "połysk" };

/** A colour of the user's choosing: `color:#rrggbb:mat` or `color:#rrggbb:polysk`. */
export const customColor = (hex: string, finish: Finish = "mat") => `color:${hex.toLowerCase()}:${finish}`;

export function parseCustomColor(id: string | undefined): { hex: string; finish: Finish } | null {
  const m = id && /^color:(#[0-9a-f]{6}):(mat|polysk)$/.exec(id);
  return m ? { hex: m[1], finish: m[2] as Finish } : null;
}

export function materialDef(id: string | undefined): MaterialDef {
  const known = id && BY_ID.get(id);
  if (known) return known;
  const c = parseCustomColor(id);
  if (c) {
    const def: MaterialDef = { id: id!, name: `Kolor ${c.hex.toUpperCase()} (${FINISH_LABELS[c.finish]})`, pattern: "solid", base: c.hex, gloss: c.finish === "mat" ? 0.12 : 0.9 };
    BY_ID.set(def.id, def);
    return def;
  }
  return MATERIALS[0];
}

export const isMaterial = (id: unknown): id is string => typeof id === "string" && (BY_ID.has(id) || !!parseCustomColor(id));

export type MaterialSlot = "front" | "worktop" | "carcass" | "plinth" | "handle";

export const SLOT_LABELS: Record<MaterialSlot, string> = {
  front: "Fronty",
  worktop: "Blat",
  carcass: "Korpusy",
  plinth: "Cokół",
  handle: "Uchwyty",
};

const WOODS = ["oak", "oak-white", "oak-sonoma", "oak-honey", "oak-smoked", "oak-grey", "beech", "ash", "cherry", "teak", "pine", "walnut", "wenge", "ash-black"];
const FRONTS = ["white-matt", "white-gloss", "light-grey", "cashmere", "sage", "navy", "graphite", "black-matt", ...WOODS, "concrete"];

export const SLOT_CHOICES: Record<MaterialSlot, string[]> = {
  front: FRONTS,
  worktop: [...WOODS, "marble-white", "marble-black", "granite", "quartz-white", "concrete", "white-matt", "black-matt"],
  carcass: ["white-matt", "light-grey", "cashmere", "graphite", "black-matt", "oak", "oak-sonoma", "beech", "ash"],
  plinth: [...FRONTS, "aluminium", "steel"],
  handle: ["steel", "aluminium", "black-metal", "brass"],
};

/** Slots that also take a colour picked by the user. */
export const CUSTOM_COLOR_SLOTS: MaterialSlot[] = ["front", "worktop", "carcass", "plinth"];

/** Slat screens: woods and a few colours. */
export const SLAT_FINISHES = [...WOODS, "white-matt", "black-matt", "graphite"];

/** Sinks: steel or granite composite. */
export const SINK_FINISHES = ["steel", "granite", "black-matt", "graphite", "concrete", "quartz-white", "cashmere"];

/** Upholstery of sofas and armchairs. */
export const FABRICS = ["fabric-grey", "fabric-light", "boucle", "fabric-green", "fabric-navy", "fabric-mustard", "fabric-terracotta", "fabric-pink", "leather-cognac", "leather-black"];

/** Cat tree plush. */
export const PLUSH = ["fabric-light", "fabric-grey", "boucle", "fabric-mustard", "fabric-terracotta", "fabric-pink", "fabric-navy", "black-matt"];

/** Table tops. */
export const TABLE_TOPS = ["glass-clear", "glass-smoked", "glass-frosted", ...WOODS, "marble-white", "marble-black", "granite", "concrete", "white-matt", "black-matt", "brass"];

/** Glass decors. */
export const GLASSES = ["glass-clear", "glass-smoked", "glass-frosted"];

/** Duvets and bedding. */
export const BEDDING = ["linen-white", "linen-beige", "linen-grey", "fabric-light", "fabric-grey", "fabric-green", "fabric-navy", "fabric-mustard", "fabric-terracotta", "fabric-pink", "boucle"];

/** Bed frames: upholstery and wood. */
export const BED_FRAMES = [...FABRICS, ...WOODS, "white-matt", "black-matt", "graphite"];

/** Desk tops. */
export const DESK_TOPS = [...WOODS, "white-matt", "light-grey", "black-matt", "graphite", "concrete", "glass-smoked", "glass-frosted"];

/** TV and small appliance bodies. */
export const TV_FINISHES = ["black-matt", "graphite", "steel", "aluminium", "white-gloss"];

/** Legs and frames. */
export const LEG_FINISHES = ["black-metal", "brass", "steel", "aluminium", "oak", "walnut", "beech", "ash-black", "white-matt"];

/** Coffee machines. */
export const COFFEE_FINISHES = ["black-matt", "steel", "white-gloss", "red-gloss", "graphite", "cashmere", "black-metal"];

/** Finishes of free-standing appliances. */
export const APPLIANCE_FINISHES = ["steel", "white-gloss", "black-matt", "graphite", "black-metal", "cashmere"];

export type KitchenMaterials = Record<MaterialSlot, string>;

export const DEFAULT_MATERIALS: KitchenMaterials = {
  front: "white-matt",
  worktop: "oak",
  carcass: "white-matt",
  plinth: "graphite",
  handle: "steel",
};
