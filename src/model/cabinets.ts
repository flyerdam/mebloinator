// Parametric kitchen cabinets: a few numbers and a list of front sections become real panels.
//
// Cabinet-local coordinates (mm): x runs along the width, from the cabinet's left side as seen
// from the front; y runs from the back (y = 0) towards the front; z is height above the floor.
import { add, dist, dot, norm, perp, scale, sub, type Vec } from "../sketch/geometry";
import type { Id, Sketch } from "../sketch/types";
import { itemIssues, itemParts, ITEM_TEMPLATES } from "./items";
import { DEFAULT_MATERIALS, type KitchenMaterials } from "./materials";
import { circle, polyPart, roundRect, type Part, type PartFinish, type PartRole, type Rect } from "./parts";
import type { RoomGeometry } from "./walls";

export { circle, roundRect, type Part, type PartFinish, type PartRole, type Rect } from "./parts";

/**
 * `free`: a free-standing cabinet with its own height (TV units, display cabinets).
 * `sofa`, `table`, `cattree`, `coffee`, `tv`, `bed`, `desk`, `microwave`: furniture and small appliances built by `items.ts`.
 */
export type CabinetKind = "base" | "wall" | "tall" | "free" | "fridge" | "cooker" | "hood" | "slats" | "sofa" | "table" | "cattree" | "coffee" | "tv" | "bed" | "desk" | "microwave";
export const ITEM_KINDS = ["sofa", "table", "cattree", "coffee", "tv", "bed", "desk", "microwave"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export type HoodStyle = "chimney" | "island" | "slim";
export type HobType = "induction" | "ceramic" | "gas";
export type FreezerLayout = "bottom" | "top" | "none" | "side";
export type SinkType = "single" | "drainer" | "oneHalf" | "double";

/** Free-standing appliances (fridge, cooker): their own look instead of cabinet fronts. */
export interface ApplianceOptions {
  /** Body and door finish (material id). */
  finish: string;
  /** Fridge: where the freezer is. */
  freezer?: FreezerLayout;
  /** Fridge: hinge side of the (main) door, as seen from the front. */
  hinge?: "left" | "right";
  /** Cooker: hob on top. */
  hob?: HobType;
  /** Hood: wall chimney, island (hangs from the ceiling) or slim under-cabinet. */
  hood?: HoodStyle;
}

/** A screen or wall cladding of vertical slats (lamele). Cabinet depth = slat depth, height = slat length. */
export interface SlatOptions {
  /** Slat width along the screen, mm. */
  width: number;
  /** Gap between slats, mm. */
  gap: number;
  finish: string;
  /** Board behind the slats (wall panels, e.g. black felt); none for a see-through screen. */
  backing?: string;
  /** Top and bottom rails tying the slats together. */
  rails?: boolean;
}
export type SectionType = "door" | "drawer" | "flap" | "open" | "oven" | "microwave" | "dishwasher";
/** Built-in appliances behind a front band: no shelves, no columns, no dividers. */
export const isBuiltIn = (t: SectionType) => t === "oven" || t === "microwave";

/** One horizontal band of the front, listed from the bottom up. */
export interface FrontSection {
  type: SectionType;
  /** Band height in mm; undefined shares the leftover height equally with other automatic bands. */
  height?: number;
  /** Doors: one or two leaves. */
  doors?: 1 | 2;
  /** Single door: the side its hinges are on, as seen from the front. */
  hinge?: "left" | "right";
  /** Shelves inside this band (doors, flaps, open). */
  shelves?: number;
  /** Fronts side by side across the width, with dividers between them (straight cabinets). */
  columns?: number;
  /** Doors and flaps: glass panes in a frame (display cabinets). */
  glass?: boolean;
}

/**
 * Look of free-standing pieces. `style` depends on the kind (see ITEM_STYLES); `finish` is the main
 * material (upholstery, table top, plush, body), `accent` the second one (legs, frame).
 * Free-standing cabinets use `style` for how they stand and `finish` for the body decor.
 */
export interface ItemOptions {
  style: string;
  finish: string;
  accent?: string;
}

export const ITEM_STYLES: Record<ItemKind | "free", Record<string, string>> = {
  free: { legs: "Na nóżkach", plinth: "Na cokole", hang: "Wisząca" },
  sofa: { modern: "Nowoczesna", classic: "Klasyczna" },
  table: { rect: "Prostokątny z półką", round: "Okrągły na kolumnie", oval: "Owalny / okrągły na nóżkach", nest: "Dwa stoliki (zestaw)" },
  cattree: { small: "Mały", tower: "Wieża", extreme: "Ekstremalny do sufitu" },
  coffee: { auto: "Automatyczny", espresso: "Kolbowy", capsule: "Kapsułkowy", drip: "Przelewowy" },
  tv: { wall: "Na ścianie", stand: "Na stopie", feet: "Na nóżkach" },
  bed: { upholstered: "Tapicerowane", wood: "Drewniane", low: "Niskie (japońskie)" },
  desk: { frame: "Na stelażu", pedestal: "Z kontenerkiem", legs: "Klasyczne z szufladą" },
  microwave: { digital: "Z wyświetlaczem", knobs: "Z pokrętłami" },
};
export const isItem = (cab: Pick<Cabinet, "kind">): cab is Cabinet & { kind: ItemKind } => (ITEM_KINDS as readonly string[]).includes(cab.kind);
/** Kinds that keep their orientation instead of turning to face a wall they are dragged to. */
export const isTurnable = (cab: Pick<Cabinet, "kind">) => cab.kind === "slats" || cab.kind === "sofa" || cab.kind === "table" || cab.kind === "cattree";

/** Free position: back-left corner (as seen from the front) and the width direction, radians. */
export interface Placement {
  x: number;
  y: number;
  angle: number;
}

/** Glued to a wall face: follows the wall when the room changes. */
export interface WallAttachment {
  line: Id;
  /** Which side of the line the cabinet stands on: +1 = left of p1→p2, -1 = right. */
  side: 1 | -1;
  /** Along the line from p1 to the cabinet end nearest p1, mm. */
  offset: number;
}

export type CabinetShape = "box" | "L" | "diagonal";

export interface Cabinet {
  id: Id;
  name: string;
  kind: CabinetKind;
  /** Straight box (default) or a corner unit. */
  shape?: CabinetShape;
  /** Along the main wall. */
  width: number;
  /** Corner units: length of the second arm, along the other wall (measured from the main wall's face). */
  width2?: number;
  /** Corner units: which end (seen from the front) turns the corner. */
  corner?: "left" | "right";
  depth: number;
  /** Carcass height. Base cabinets take theirs from the worktop height (see carcass()). */
  height: number;
  /** Wall cabinets: bottom edge above the floor. Base and tall stand on the plinth. */
  elevation: number;
  sections: FrontSection[];
  /** Base cabinets: covered by the worktop. */
  worktop: boolean;
  /** Front decor of this cabinet, instead of the kitchen's. */
  frontMaterial?: string;
  /** Base cabinets: built-in hob set into the worktop. */
  hob?: HobType;
  /** Hob width, mm (300, 450, 600, 750, 900). */
  hobWidth?: number;
  /** Base cabinets: sink set into the worktop. */
  sink?: SinkType;
  /** Sink width (outer rim), mm. */
  sinkWidth?: number;
  /** Sink material id (steel, granite composite…). */
  sinkFinish?: string;
  /** Which side the (main) bowl is on, seen from the front; the drainer takes the other. */
  sinkSide?: "left" | "right";
  /** Fridges, cookers and hoods. */
  appliance?: ApplianceOptions;
  /** Slat screens and panels. */
  slats?: SlatOptions;
  /** Free-standing cabinets, sofas, tables, cat trees, coffee machines. */
  item?: ItemOptions;
  place: Placement;
  attach?: WallAttachment;
}

export interface KitchenSettings {
  worktopHeight: number;
  worktopThickness: number;
  /** How far the worktop sticks out past the fronts. */
  worktopOverhang: number;
  plinthHeight: number;
  plinthSetback: number;
  board: number;
  back: number;
  frontThickness: number;
  frontGap: number;
  /** Default bottom edge of wall cabinets. */
  wallBottom: number;
  /** Bar handles, or handle-less fronts (push-to-open / routed grip). */
  handle: "bar" | "none";
  /** Decors used across the kitchen. */
  materials: KitchenMaterials;
}

export const DEFAULT_KITCHEN: KitchenSettings = {
  worktopHeight: 900,
  worktopThickness: 38,
  worktopOverhang: 20,
  plinthHeight: 100,
  plinthSetback: 50,
  board: 18,
  back: 3,
  frontThickness: 18,
  frontGap: 3,
  wallBottom: 1450,
  handle: "bar",
  materials: { ...DEFAULT_MATERIALS },
};

export interface Furniture {
  cabinets: Record<Id, Cabinet>;
  kitchen: KitchenSettings;
}

export const emptyFurniture = (): Furniture => ({ cabinets: {}, kitchen: structuredClone(DEFAULT_KITCHEN) });

export const KIND_LABELS: Record<CabinetKind, string> = {
  base: "Dolna",
  wall: "Górna",
  tall: "Słupek",
  free: "Wolnostojąca",
  fridge: "Lodówka",
  cooker: "Kuchenka",
  hood: "Okap",
  slats: "Lamele",
  sofa: "Kanapa",
  table: "Stolik",
  cattree: "Drapak",
  coffee: "Ekspres",
  tv: "Telewizor",
  bed: "Łóżko",
  desk: "Biurko",
  microwave: "Mikrofala",
};
export const HOOD_LABELS: Record<HoodStyle, string> = { chimney: "Kominowy", island: "Wyspowy", slim: "Podszafkowy" };
export const HOB_LABELS: Record<HobType, string> = { induction: "Indukcyjna", ceramic: "Ceramiczna", gas: "Gazowa" };
export const FREEZER_LABELS: Record<FreezerLayout, string> = { bottom: "Zamrażarka na dole", top: "Zamrażarka u góry", none: "Bez zamrażarki", side: "Side by side" };
export const HOB_WIDTHS = [300, 450, 600, 750, 900];
export const SINK_LABELS: Record<SinkType, string> = { single: "1 komora", drainer: "z ociekaczem", oneHalf: "1,5 komory", double: "2 komory" };
/** Usual rim width of each sink type, mm. */
export const SINK_DEFAULT_WIDTH: Record<SinkType, number> = { single: 500, drainer: 780, oneHalf: 600, double: 800 };

export const isAppliance = (cab: Pick<Cabinet, "kind">) => cab.kind === "fridge" || cab.kind === "cooker" || cab.kind === "hood";
/** A real cabinet (carcass + fronts), as opposed to appliances and slat screens. */
export const isCabinetBox = (cab: Pick<Cabinet, "kind">) => cab.kind === "base" || cab.kind === "wall" || cab.kind === "tall" || cab.kind === "free";
export const hasDishwasher = (cab: Cabinet) => cab.sections.some((s) => s.type === "dishwasher");

/**
 * Built-in dishwashers: 45 cm (448 mm appliance) and 60 cm (598 mm) wide, niche 815–875 mm high
 * under the worktop and at least 550 mm deep.
 */
export const DISHWASHER = { widths: [450, 600], minHeight: 815, maxHeight: 875, minDepth: 550 };
export const SECTION_LABELS: Record<SectionType, string> = {
  door: "Drzwi",
  drawer: "Szuflada",
  flap: "Klapa",
  open: "Otwarta półka",
  oven: "Piekarnik",
  microwave: "Mikrofala",
  dishwasher: "Zmywarka (front)",
};

/** Bottom and height of the carcass (the box, without plinth and worktop). */
export function carcass(cab: Cabinet, k: KitchenSettings): { z0: number; h: number } {
  if (!isCabinetBox(cab)) return { z0: cab.elevation, h: cab.height };
  if (cab.kind === "wall" || cab.kind === "free") return { z0: cab.elevation, h: cab.height };
  if (cab.kind === "tall") return { z0: k.plinthHeight, h: cab.height };
  return { z0: k.plinthHeight, h: Math.max(100, k.worktopHeight - k.worktopThickness - k.plinthHeight) };
}

/** Top edge of the whole cabinet, mm above the floor. */
export function cabinetTop(cab: Cabinet, k: KitchenSettings): number {
  const c = carcass(cab, k);
  return c.z0 + c.h + (cab.kind === "base" && cab.worktop ? k.worktopThickness : 0);
}

/** Heights of the front sections (bottom up), filling the carcass height. */
export function sectionHeights(sections: FrontSection[], total: number): number[] {
  if (!sections.length) return [];
  const fixed = sections.reduce((a, s) => a + (s.height ?? 0), 0);
  const autos = sections.filter((s) => s.height === undefined).length;
  if (!autos) {
    // No automatic band: the top one absorbs the difference.
    const out = sections.map((s) => s.height!);
    out[out.length - 1] = Math.max(0, out[out.length - 1] + total - fixed);
    return out;
  }
  const auto = Math.max(0, (total - fixed) / autos);
  return sections.map((s) => s.height ?? auto);
}

/** Problems with a cabinet's numbers, in Polish (empty when fine). */
export function cabinetIssues(cab: Cabinet, k: KitchenSettings): string[] {
  const out: string[] = [];
  if (isItem(cab)) return itemIssues(cab);
  if (cab.kind === "slats") {
    const sl = cab.slats;
    if (sl && sl.width + sl.gap > cab.width) out.push("Ścianka jest węższa niż jedna lamela z odstępem.");
    return out;
  }
  if (cab.kind === "hood") {
    if (cab.width < 300 || cab.depth < 150) out.push("Okap ma nierealne wymiary.");
    return out;
  }
  if (isAppliance(cab)) {
    if (cab.width < 300 || cab.depth < 300 || cab.height < 400) out.push("Urządzenie ma nierealne wymiary.");
    return out;
  }
  if (hasDishwasher(cab)) {
    const under = k.worktopHeight - k.worktopThickness;
    if (!DISHWASHER.widths.some((w) => Math.abs(cab.width - w) <= 2))
      out.push("Zmywarki do zabudowy mają 45 cm (nisza 450 mm) albo 60 cm (nisza 600 mm) szerokości.");
    if (under < DISHWASHER.minHeight || under > DISHWASHER.maxHeight)
      out.push(`Pod blatem jest ${Math.round(under)} mm; zmywarka potrzebuje ${DISHWASHER.minHeight}–${DISHWASHER.maxHeight} mm (zmień wysokość blatu lub cokołu).`);
    if (cab.depth < DISHWASHER.minDepth) out.push(`Wnęka zmywarki musi mieć co najmniej ${DISHWASHER.minDepth} mm głębokości.`);
    if (cab.sections.length > 1) out.push("Zmywarka zajmuje całą wysokość – usuń pozostałe sekcje.");
    if (cab.sink || cab.hob) out.push("Nad zmywarką nie montuje się zlewu ani płyty.");
  }
  const { h } = carcass(cab, k);
  const fixed = cab.sections.reduce((a, s) => a + (s.height ?? 0), 0);
  const autos = cab.sections.filter((s) => s.height === undefined).length;
  if (fixed > h + 0.5 || (autos && fixed > h - 60 * autos)) out.push(`Sekcje frontu nie mieszczą się w wysokości korpusu (${Math.round(h)} mm).`);
  if (cab.width < 2 * k.board + 50) out.push("Szafka jest za wąska.");
  if (isCorner(cab) && (cab.width < cab.depth + 150 || armLength(cab) < cab.depth + 150))
    out.push(`Ramiona szafki narożnej muszą być dłuższe niż głębokość + 150 mm (${Math.round(cab.depth + 150)} mm).`);
  if (cab.sink && (cab.sinkWidth ?? SINK_DEFAULT_WIDTH[cab.sink]) > cab.width + 10) out.push("Zlewozmywak jest szerszy niż szafka – zajdzie na sąsiednią.");
  if (cab.sink && cab.sections[cab.sections.length - 1]?.type === "drawer") out.push("Pod zlewozmywakiem nie zmieści się górna szuflada – komora wchodzi ok. 200 mm w szafkę.");
  if (cab.hob && (cab.hobWidth ?? 600) > cab.width + 10) out.push("Płyta grzewcza jest szersza niż szafka – zajdzie na sąsiednią.");
  if (cab.hob && cab.sections.some((s) => s.type === "drawer") && cab.sections[cab.sections.length - 1]?.type === "drawer" && (cab.sections[cab.sections.length - 1].height ?? 999) < 120)
    out.push("Pod płytą zostaw co najmniej 120 mm wolnego miejsca (górna szuflada jest za niska).");
  return out;
}

export interface FrontRect {
  section: number;
  type: SectionType;
  /** Rectangle on the front plane: x along the front run from its start, z above the floor. */
  x: number;
  z: number;
  w: number;
  h: number;
  /** Where the handle goes on this front (door leaves: the opening edge). */
  handle: "left" | "right" | "top" | "bottom" | "none";
  /** Glass pane in a frame. */
  glass?: boolean;
}

/** Number of fronts side by side in a band (1–8). */
export const sectionColumns = (s: FrontSection) => Math.max(1, Math.min(8, Math.round(s.columns ?? 1)));

/** Fronts of a band layout over a run `width` mm long (gaps already taken off). */
function layoutFronts(sections: FrontSection[], width: number, z0: number, h: number, g: number): FrontRect[] {
  const heights = sectionHeights(sections, h);
  const out: FrontRect[] = [];
  let z = z0;
  sections.forEach((s, i) => {
    const sh = heights[i];
    const fz = z + g / 2;
    const fh = sh - g;
    z += sh;
    if (fh <= 1 || s.type === "open" || width <= g + 1) return;
    const cols = sectionColumns(s);
    const cw = width / cols;
    const glass = s.glass && (s.type === "door" || s.type === "flap") ? true : undefined;
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      if (s.type === "door" && (s.doors ?? 1) === 2) {
        const w = (cw - g) / 2 - g / 2;
        out.push({ section: i, type: s.type, x: x0 + g / 2, z: fz, w, h: fh, handle: "right", glass });
        out.push({ section: i, type: s.type, x: x0 + cw / 2 + g / 2, z: fz, w, h: fh, handle: "left", glass });
        continue;
      }
      // Side by side single doors open in pairs.
      const hinge = cols > 1 ? (c % 2 === 0 ? "left" : "right") : (s.hinge ?? "left");
      const handle: FrontRect["handle"] =
        s.type === "door" ? (hinge === "left" ? "right" : "left") : s.type === "flap" ? "bottom" : s.type === "drawer" || s.type === "oven" || s.type === "dishwasher" ? "top" : "none";
      out.push({ section: i, type: s.type, x: x0 + g / 2, z: fz, w: cw - g, h: fh, handle, glass });
    }
  });
  return out;
}

/** The visible front panels of a straight cabinet. */
export function frontLayout(cab: Cabinet, k: KitchenSettings): FrontRect[] {
  const { z0, h } = carcass(cab, k);
  return layoutFronts(cab.sections, cab.width, z0, h, k.frontGap);
}

/** A straight stretch of front: starts at `p`, runs along `dir` (left to right seen from the front), faces `n`. */
export interface FrontRun {
  p: Vec;
  dir: Vec;
  n: Vec;
  len: number;
  /** Sections as they apply to this run (corner units force single leaves). */
  sections: FrontSection[];
}

export const isCorner = (cab: Cabinet) => cab.shape === "L" || cab.shape === "diagonal";
export const armLength = (cab: Cabinet) => cab.width2 ?? cab.width;

/** Front runs in the cabinet's unmirrored frame (corner units are built with the corner on the left). */
function rawFrontRuns(cab: Cabinet, k: KitchenSettings): FrontRun[] {
  const W = cab.width;
  const D = cab.depth;
  const W2 = armLength(cab);
  if (cab.shape === "L") {
    const ft = k.frontThickness;
    // Bifold-style: the side leaf hinges on the end panel, the main leaf opens from the outer edge.
    const single = (hinge: "left" | "right") => cab.sections.map((s) => (s.type === "door" ? { ...s, doors: 1 as const, hinge, columns: undefined } : { ...s, columns: undefined }));
    return [
      { p: { x: D, y: W2 }, dir: { x: 0, y: -1 }, n: { x: 1, y: 0 }, len: W2 - D, sections: single("left") },
      { p: { x: D + ft, y: D }, dir: { x: 1, y: 0 }, n: { x: 0, y: 1 }, len: W - D - ft, sections: single("left") },
    ];
  }
  if (cab.shape === "diagonal") {
    const a = { x: D, y: W2 };
    const b = { x: W, y: D };
    const len = dist(a, b);
    const dir = norm(sub(b, a));
    return [{ p: a, dir, n: { x: -dir.y, y: dir.x }, len, sections: cab.sections.map((s) => ({ ...s, columns: undefined })) }];
  }
  return [{ p: { x: 0, y: D }, dir: { x: 1, y: 0 }, n: { x: 0, y: 1 }, len: W, sections: cab.sections }];
}

const mirrorX = (W: number) => (v: Vec): Vec => ({ x: W - v.x, y: v.y });
const mirrored = (cab: Cabinet) => isCorner(cab) && cab.corner === "right";

/** Front runs in cabinet-local coordinates. */
export function frontRuns(cab: Cabinet, k: KitchenSettings): FrontRun[] {
  const runs = rawFrontRuns(cab, k);
  if (!mirrored(cab)) return runs;
  const m = mirrorX(cab.width);
  // Mirroring flips left/right, so each run is walked from its other end.
  return runs.map((r) => ({ ...r, p: m(add(r.p, scale(r.dir, r.len))), dir: { x: r.dir.x, y: -r.dir.y }, n: { x: -r.n.x, y: r.n.y } })).reverse();
}

/** All front panels unfolded into one elevation (runs side by side), for drawings. */
export function elevationFronts(cab: Cabinet, k: KitchenSettings): { width: number; rects: FrontRect[] } {
  const { z0, h } = carcass(cab, k);
  let at = 0;
  const rects: FrontRect[] = [];
  for (const r of frontRuns(cab, k)) {
    for (const f of layoutFronts(r.sections, r.len, z0, h, k.frontGap)) rects.push({ ...f, x: f.x + at });
    at += r.len;
  }
  return { width: at, rects };
}

/** A panel standing on the segment a→b, `thick` mm towards `n`. Axis-aligned ones become boxes. */
function slab(name: string, role: PartRole, a: Vec, b: Vec, n: Vec, thick: number, z: number, h: number): Part {
  const poly = [a, b, add(b, scale(n, thick)), add(a, scale(n, thick))];
  const part = polyPart(name, role, poly, z, h);
  const axis = Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6;
  if (axis) delete part.poly;
  return part;
}

/** Plan outline in local coordinates; `e` mm extra in front of the fronts' base line. */
function localOutline(cab: Cabinet, e: number): Vec[] {
  const W = cab.width;
  const D = cab.depth;
  const W2 = armLength(cab);
  let poly: Vec[];
  if (cab.shape === "L")
    poly = [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: D + e },
      { x: D + e, y: D + e },
      { x: D + e, y: W2 },
      { x: 0, y: W2 },
    ];
  else if (cab.shape === "diagonal") {
    // The cut edge moved outwards by e, clipped to the two arm ends.
    const n = norm({ x: W2 - D, y: W - D });
    poly = [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: D + e / n.y },
      { x: D + e / n.x, y: W2 },
      { x: 0, y: W2 },
    ];
  } else
    poly = [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: D + e },
      { x: 0, y: D + e },
    ];
  return mirrored(cab) ? poly.map(mirrorX(W)).reverse() : poly;
}

/** Inner horizontal board (bottom, top, shelf) of a corner unit, `back` mm short of the front. */
function cornerBoard(cab: Cabinet, k: KitchenSettings, setback: number): Vec[] {
  const { board: t, back: bt } = k;
  const W = cab.width;
  const D = cab.depth - setback;
  const W2 = armLength(cab);
  if (cab.shape === "L")
    return [
      { x: bt, y: bt },
      { x: W - t, y: bt },
      { x: W - t, y: D },
      { x: D, y: D },
      { x: D, y: W2 - t },
      { x: bt, y: W2 - t },
    ];
  return [
    { x: bt, y: bt },
    { x: W - t, y: bt },
    { x: W - t, y: D },
    { x: D, y: W2 - t },
    { x: bt, y: W2 - t },
  ];
}

/** Fronts and handles over the given runs. */
function frontParts(cab: Cabinet, k: KitchenSettings, runs: FrontRun[], push: (p: Part) => void) {
  const { z0, h } = carcass(cab, k);
  const ft = k.frontThickness;
  for (const r of runs) {
    const at = (s: number, out: number): Vec => add(add(r.p, scale(r.dir, s)), scale(r.n, out));
    for (const f of layoutFronts(r.sections, r.len, z0, h, k.frontGap)) {
      if (f.type === "microwave") {
        // Black glass door: window on the left, control strip on the right, no handle.
        const cw = Math.min(140, f.w * 0.28);
        push(slab("Front mikrofali", "appliance", at(f.x, 0), at(f.x + f.w, 0), r.n, 22, f.z, f.h));
        push({ ...slab("Okno mikrofali", "appliance", at(f.x + 40, 22), at(f.x + f.w - cw - 30, 22), r.n, 1, f.z + 45, f.h - 90), finish: "graphite" });
        push(slab("Panel sterowania", "handle", at(f.x + f.w - cw, 22), at(f.x + f.w - 15, 22), r.n, 2, f.z + 15, f.h - 30));
        continue;
      }
      if (f.type === "oven") {
        push(slab("Front piekarnika", "appliance", at(f.x, 0), at(f.x + f.w, 0), r.n, 22, f.z, f.h));
        push(slab("Uchwyt piekarnika", "handle", at(f.x + 60, 22), at(f.x + f.w - 60, 22), r.n, 25, f.z + f.h - 70, 16));
        continue;
      }
      if (f.glass) {
        // Frame in the front decor around a clear pane.
        const fw = Math.min(60, f.w / 4, f.h / 4);
        push(slab("Rama", "front", at(f.x, 0), at(f.x + fw, 0), r.n, ft, f.z, f.h));
        push(slab("Rama", "front", at(f.x + f.w - fw, 0), at(f.x + f.w, 0), r.n, ft, f.z, f.h));
        push(slab("Rama", "front", at(f.x + fw, 0), at(f.x + f.w - fw, 0), r.n, ft, f.z, fw));
        push(slab("Rama", "front", at(f.x + fw, 0), at(f.x + f.w - fw, 0), r.n, ft, f.z + f.h - fw, fw));
        push({ ...slab("Szyba", "front", at(f.x + fw, ft / 2 - 2), at(f.x + f.w - fw, ft / 2 - 2), r.n, 4, f.z + fw, f.h - 2 * fw), finish: "clear" });
      } else
        push(slab(f.type === "drawer" ? "Front szuflady" : f.type === "dishwasher" ? "Front zmywarki" : `Front – ${SECTION_LABELS[f.type].toLowerCase()}`, "front", at(f.x, 0), at(f.x + f.w, 0), r.n, ft, f.z, f.h));
      if (k.handle === "none") continue;
      const hl = Math.min(160, Math.max(40, f.w - 80));
      if (f.handle === "top" || f.handle === "bottom") {
        const hz = f.handle === "top" ? f.z + f.h - 40 - 12 : f.z + 40;
        const s0 = f.x + (f.w - hl) / 2;
        push(slab("Uchwyt", "handle", at(s0, ft), at(s0 + hl, ft), r.n, 25, hz, 12));
      } else if (f.handle === "left" || f.handle === "right") {
        const vl = Math.min(160, Math.max(40, f.h - 80));
        const hs = f.handle === "left" ? f.x + 30 : f.x + f.w - 30 - 12;
        const hz = cab.kind === "wall" ? f.z + 40 : cab.kind === "base" ? f.z + f.h - 40 - vl : f.z + Math.min(f.h - 40 - vl, 1000 - f.z);
        push(slab("Uchwyt", "handle", at(hs, ft), at(hs + 12, ft), r.n, 25, Math.max(f.z + 20, hz), vl));
      }
    }
  }
}

/** Every panel of the cabinet: carcass, back, shelves, fronts, handles, plinth and worktop. */
export function cabinetParts(cab: Cabinet, k: KitchenSettings): Part[] {
  if (isItem(cab)) return itemParts(cab);
  if (cab.kind === "slats") return slatParts(cab);
  if (cab.kind === "hood") return hoodParts(cab);
  if (isAppliance(cab)) return applianceParts(cab);
  if (hasDishwasher(cab)) return dishwasherParts(cab, k);
  if (isCorner(cab)) return cornerParts(cab, k);
  const { z0, h } = carcass(cab, k);
  const W = cab.width;
  const D = cab.depth;
  const t = k.board;
  const bt = k.back;
  const top = z0 + h;
  const parts: Part[] = [];
  const p = (name: string, role: PartRole, x: number, y: number, z: number, w: number, d: number, hh: number) => {
    if (w > 0.5 && d > 0.5 && hh > 0.5) parts.push({ name, role, x, y, z, w, d, h: hh });
  };

  p("Plecy", "back", 0, 0, z0, W, bt, h);
  p("Bok lewy", "carcass", 0, bt, z0, t, D - bt, h);
  p("Bok prawy", "carcass", W - t, bt, z0, t, D - bt, h);
  p("Wieniec dolny", "carcass", t, bt, z0, W - 2 * t, D - bt, t);
  if (cab.kind === "base") {
    // Under a worktop two rails are enough.
    if (!cab.sink) p("Trawers przedni", "carcass", t, D - 100, top - t, W - 2 * t, 100, t);
    p("Trawers tylny", "carcass", t, bt, top - t, W - 2 * t, 100, t);
  } else p("Wieniec górny", "carcass", t, bt, top - t, W - 2 * t, D - bt, t);

  // Bands: shelves inside, dividers between bands that are not both drawers.
  const heights = sectionHeights(cab.sections, h);
  let z = z0;
  cab.sections.forEach((s, i) => {
    const sh = heights[i];
    const n = s.type === "drawer" || isBuiltIn(s.type) ? 0 : Math.max(0, Math.round(s.shelves ?? 0));
    for (let j = 1; j <= n; j++) p(`Półka`, "shelf", t, bt, z + (sh * j) / (n + 1) - t / 2, W - 2 * t, D - bt - 20, t);
    const cols = isBuiltIn(s.type) || s.type === "dishwasher" ? 1 : sectionColumns(s);
    for (let j = 1; j < cols; j++) p("Przegroda pionowa", "carcass", (j * W) / cols - t / 2, bt, z, t, D - bt, sh);
    if (s.type === "drawer") {
      // Simple drawer box behind each front.
      const bh = Math.max(60, Math.min(sh - 60, 160));
      for (let j = 0; j < cols; j++) {
        const x0 = (j * W) / cols + (j ? t / 2 : t) + 13;
        const x1 = ((j + 1) * W) / cols - (j < cols - 1 ? t / 2 : t) - 13;
        p("Szuflada – dno", "shelf", x0, bt + 20, z + 30, x1 - x0, D - bt - 40, 12);
        p("Szuflada – tył", "shelf", x0, bt + 20, z + 30, x1 - x0, 12, bh);
      }
    }
    if (s.type === "oven") p("Piekarnik", "appliance", t, D - 540, z + 2, W - 2 * t, 540, sh - 4);
    if (s.type === "microwave") p("Mikrofala", "appliance", t, Math.max(bt, D - 400), z + 2, W - 2 * t, Math.min(400, D - bt), sh - 4);
    const next = cab.sections[i + 1];
    z += sh;
    if (next && !(s.type === "drawer" && next.type === "drawer") && !isBuiltIn(s.type) && !isBuiltIn(next.type))
      p("Przegroda", "carcass", t, bt, z - t / 2, W - 2 * t, D - bt, t);
  });

  frontParts(cab, k, frontRuns(cab, k), (part) => parts.push(part));

  const ft = k.frontThickness;
  if (cab.kind !== "wall" && z0 > 0 && (cab.kind !== "free" || freeMount(cab) === "plinth")) p("Cokół", "plinth", 0, D - k.plinthSetback - 16, 0, W, 16, z0);
  if (cab.kind === "free") return freeStandingFinish(cab, parts, z0);
  const sink = sinkPlacement(cab, k);
  if (sink) {
    // The worktop gets cut-outs for the bowls, which hang below it.
    const lay = sinkLayout(sink);
    const wt: Vec[] = [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: D + ft + k.worktopOverhang },
      { x: 0, y: D + ft + k.worktopOverhang },
    ];
    parts.push({ ...polyPart("Blat", "worktop", wt, top, k.worktopThickness), holes: lay.bowls.map((b) => roundRect(b, 0)) });
    parts.push(...sinkParts(sink, lay, top + k.worktopThickness));
  } else if (cab.kind === "base" && cab.worktop) p("Blat", "worktop", 0, 0, top, W, D + ft + k.worktopOverhang, k.worktopThickness);
  const hob = hobPlacement(cab, k);
  if (hob) parts.push(...hobParts(hob, top + (cab.worktop ? k.worktopThickness : 0)));
  return parts;
}

/** Corner units (L or cut-corner), built with the corner on the left and mirrored if needed. */
function cornerParts(cab: Cabinet, k: KitchenSettings): Part[] {
  const { z0, h } = carcass(cab, k);
  const W = cab.width;
  const D = cab.depth;
  const W2 = armLength(cab);
  const t = k.board;
  const bt = k.back;
  const top = z0 + h;
  const parts: Part[] = [];
  const box = (name: string, role: PartRole, x: number, y: number, z: number, w: number, d: number, hh: number) => {
    if (w > 0.5 && d > 0.5 && hh > 0.5) parts.push({ name, role, x, y, z, w, d, h: hh });
  };
  const board = (name: string, role: PartRole, poly: Vec[], z: number, hh: number) => parts.push(polyPart(name, role, poly, z, hh));

  box("Plecy", "back", 0, 0, z0, W, bt, h);
  box("Plecy boczne", "back", 0, bt, z0, bt, W2 - bt, h);
  box("Bok", "carcass", W - t, bt, z0, t, D - bt, h);
  box("Bok", "carcass", bt, W2 - t, z0, D - bt, t, h);
  board("Wieniec dolny", "carcass", cornerBoard(cab, k, 0), z0, t);
  board("Wieniec górny", "carcass", cornerBoard(cab, k, 0), top - t, t);

  const heights = sectionHeights(cab.sections, h);
  let z = z0;
  cab.sections.forEach((s, i) => {
    const sh = heights[i];
    const n = s.type === "drawer" ? 0 : Math.max(0, Math.round(s.shelves ?? 0));
    for (let j = 1; j <= n; j++) board("Półka", "shelf", cornerBoard(cab, k, 20), z + (sh * j) / (n + 1) - t / 2, t);
    z += sh;
    if (cab.sections[i + 1]) board("Przegroda", "carcass", cornerBoard(cab, k, 0), z - t / 2, t);
  });

  frontParts(cab, k, rawFrontRuns(cab, k), (part) => parts.push(part));

  const ft = k.frontThickness;
  const sb = k.plinthSetback;
  if (cab.kind !== "wall" && z0 > 0) {
    if (cab.shape === "L") {
      box("Cokół", "plinth", D - sb - 16, D - sb - 16, 0, W - (D - sb - 16), 16, z0);
      box("Cokół", "plinth", D - sb - 16, D - sb, 0, 16, W2 - (D - sb), z0);
    } else {
      const run = rawFrontRuns(cab, k)[0];
      const back = scale(run.n, -sb);
      parts.push(slab("Cokół", "plinth", add(run.p, back), add(add(run.p, scale(run.dir, run.len)), back), run.n, -16, 0, z0));
    }
  }
  if (cab.kind === "base" && cab.worktop) {
    const e = ft + k.worktopOverhang;
    board("Blat", "worktop", localOutline({ ...cab, corner: "left" }, e), top, k.worktopThickness);
  }
  return mirrored(cab) ? parts.map((p) => mirrorPart(p, W)) : parts;
}

function mirrorPart(p: Part, W: number): Part {
  if (p.poly) return { ...p, x: W - p.x - p.w, poly: p.poly.map(mirrorX(W)).reverse() };
  return { ...p, x: W - p.x - p.w };
}

// ---- free-standing cabinets ----

export type FreeMount = "legs" | "plinth" | "hang";
export const freeMount = (cab: Cabinet): FreeMount => {
  const s = cab.item?.style;
  return s === "plinth" || s === "hang" ? s : "legs";
};

/** Living-room furniture is one decor throughout; legs carry it when it stands on them. */
function freeStandingFinish(cab: Cabinet, parts: Part[], z0: number): Part[] {
  const body = cab.item?.finish;
  // Shelves and the back show through glass doors and open niches, so they match too.
  if (body) for (const p of parts) if ((p.role === "carcass" || p.role === "plinth" || p.role === "shelf" || p.role === "back") && !p.finish) p.finish = body;
  if (freeMount(cab) === "legs" && z0 > 0) {
    const legs = cab.item?.accent ?? "black-metal";
    const xs = cab.width > 1400 ? [45, cab.width / 2, cab.width - 45] : [45, cab.width - 45];
    for (const x of xs) for (const y of [45, cab.depth - 45]) parts.push({ ...polyPart("Nóżka", "item", circle(x, y, 16, 14), 0, z0), finish: legs });
  }
  return parts;
}

// ---- dishwasher, hoods, slats ----

/** Integrated dishwasher: no carcass, the appliance stands in the niche behind a decor front. */
function dishwasherParts(cab: Cabinet, k: KitchenSettings): Part[] {
  const { z0, h } = carcass(cab, k);
  const W = cab.width;
  const D = cab.depth;
  const top = z0 + h;
  const parts: Part[] = [];
  const box = (name: string, role: PartRole, x: number, y: number, z: number, w: number, d: number, hh: number, finish?: PartFinish) => {
    if (w > 0.5 && d > 0.5 && hh > 0.5) parts.push({ name, role, x, y, z, w, d, h: hh, finish });
  };
  // 448 / 598 mm appliance in a 450 / 600 mm niche.
  const aw = W - 2;
  box("Zmywarka", "appliance", 1, 20, z0 - 20, aw, D - 30, h + 15, "steel");
  box("Zmywarka – panel", "appliance", 1, D - 12, top - 60, aw, 2, 55, "iron");
  frontParts(cab, k, frontRuns(cab, k), (part) => parts.push(part));
  if (z0 > 0) box("Cokół", "plinth", 0, D - k.plinthSetback - 16, 0, W, 16, z0);
  if (cab.worktop) box("Blat", "worktop", 0, 0, top, W, D + k.frontThickness + k.worktopOverhang, k.worktopThickness);
  return parts;
}

/** Hood: canopy with filters and lights, plus a chimney (wall or island). */
function hoodParts(cab: Cabinet): Part[] {
  const W = cab.width;
  const D = cab.depth;
  const H = cab.height;
  const z0 = cab.elevation;
  const a = cab.appliance ?? { finish: "steel" };
  const f = a.finish;
  const style = a.hood ?? "chimney";
  const parts: Part[] = [];
  const box = (name: string, x: number, y: number, z: number, w: number, d: number, hh: number, finish: PartFinish) => {
    if (w > 0.5 && d > 0.5 && hh > 0.5) parts.push({ name, role: "appliance", x, y, z, w, d, h: hh, finish });
  };
  if (style === "slim") {
    const body = Math.min(H, 180);
    box("Okap", 0, 0, z0 + 40, W, D - 20, body - 40, f);
    box("Wysuw okapu", 0, D - 20, z0, W, 20, 45, f);
    box("Filtr", 40, 30, z0 + 39, W - 80, D - 90, 1, "iron");
    return parts;
  }
  const canopy = 80;
  box("Okap", 0, 0, z0, W, D, canopy, f);
  box("Filtr", 40, 40, z0 - 1, W - 80, D - 110, 1, "iron");
  for (const x of [W * 0.25, W * 0.75]) parts.push({ ...polyPart("Oświetlenie", "appliance", circle(x, D - 45, 18, 14), z0 - 1.5, 1.5), finish: "mark" });
  box("Panel sterowania", W / 2 - 80, D - 2, z0 + 25, 160, 3, 30, "glass");
  const cw = Math.min(300, W * 0.45);
  const cd = Math.min(260, D * 0.55);
  const cy = style === "island" ? (D - cd) / 2 : 0;
  box("Komin", (W - cw) / 2, cy, z0 + canopy, cw, cd, H - canopy, f);
  return parts;
}

/** Vertical slats spread evenly over the width, optional rails and backing board. */
export function slatPositions(cab: Cabinet): number[] {
  const sl = cab.slats ?? { width: 40, gap: 30, finish: "oak" };
  const n = Math.max(1, Math.floor((cab.width + sl.gap) / (sl.width + sl.gap)));
  // The leftover is shared by the gaps, so both ends finish with a slat.
  const gap = n > 1 ? (cab.width - n * sl.width) / (n - 1) : 0;
  return Array.from({ length: n }, (_, i) => (n > 1 ? i * (sl.width + gap) : (cab.width - sl.width) / 2));
}

function slatParts(cab: Cabinet): Part[] {
  const sl = cab.slats ?? { width: 40, gap: 30, finish: "oak" };
  const D = cab.depth;
  const z0 = cab.elevation;
  const parts: Part[] = [];
  const backing = sl.backing ? 10 : 0;
  if (sl.backing) parts.push({ name: "Płyta tylna", role: "back", x: 0, y: 0, z: z0, w: cab.width, d: backing, h: cab.height, finish: sl.backing });
  const rail = sl.rails ? 40 : 0;
  for (const x of slatPositions(cab))
    parts.push({ name: "Lamela", role: "front", x, y: backing, z: z0 + rail, w: Math.min(sl.width, cab.width), d: D - backing, h: cab.height - 2 * rail, finish: sl.finish });
  if (rail) {
    parts.push({ name: "Listwa dolna", role: "front", x: 0, y: backing, z: z0, w: cab.width, d: D - backing, h: rail, finish: sl.finish });
    parts.push({ name: "Listwa górna", role: "front", x: 0, y: backing, z: z0 + cab.height - rail, w: cab.width, d: D - backing, h: rail, finish: sl.finish });
  }
  return parts;
}

// ---- hobs and free-standing appliances ----

/** A cooking zone / burner, in hob coordinates: centred, y towards the front. */
export interface Burner {
  x: number;
  y: number;
  r: number;
}

export interface HobPlacement {
  type: HobType;
  /** Centre in cabinet-local coordinates. */
  cx: number;
  cy: number;
  w: number;
  d: number;
}

/** Where a hob sits on a cabinet (local coordinates), or null if it has none. */
export function hobPlacement(cab: Cabinet, k: KitchenSettings): HobPlacement | null {
  if (cab.kind === "cooker") {
    const type = cab.appliance?.hob ?? "gas";
    return { type, cx: cab.width / 2, cy: (cab.depth - 40) / 2, w: cab.width - 20, d: cab.depth - 90 };
  }
  if (cab.kind !== "base" || !cab.hob || isCorner(cab)) return null;
  const hw = (cab.hobWidth ?? 600) - 10;
  const top = cab.depth + (cab.worktop ? k.frontThickness + k.worktopOverhang : k.frontThickness);
  return { type: cab.hob, cx: cab.width / 2, cy: top / 2 + 15, w: hw, d: 510 };
}

/** Cooking zones of a hob `w` × `d` mm. */
export function hobBurners(w: number, d: number): Burner[] {
  const fy = d * 0.22;
  if (w < 400) return [{ x: 0, y: fy, r: 80 }, { x: 0, y: -fy, r: 100 }];
  if (w < 680) {
    const fx = w * 0.25;
    return [
      { x: -fx, y: fy, r: 100 },
      { x: fx, y: fy, r: 72 },
      { x: -fx, y: -fy, r: 80 },
      { x: fx, y: -fy, r: 100 },
    ];
  }
  const fx = w * 0.33;
  return [
    { x: -fx, y: fy, r: 90 },
    { x: fx, y: fy, r: 72 },
    { x: -fx, y: -fy, r: 80 },
    { x: fx, y: -fy, r: 90 },
    { x: 0, y: 0, r: 125 },
  ];
}

/** Glass top with printed zones, or a steel top with burners and cast-iron pan supports. */
function hobParts(hob: HobPlacement, z: number): Part[] {
  const parts: Part[] = [];
  const { cx, cy, w, d } = hob;
  const rect = (x0: number, y0: number, x1: number, y1: number): Vec[] => [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  const at = (b: Burner) => ({ x: cx + b.x, y: cy + b.y });
  const burners = hobBurners(w, d);
  if (hob.type === "gas") {
    parts.push({ ...polyPart("Płyta gazowa", "appliance", rect(cx - w / 2, cy - d / 2, cx + w / 2, cy + d / 2), z, 4), finish: "steel" });
    for (const b of burners) {
      const c = at(b);
      const s = b.r * 0.55;
      parts.push({ ...polyPart("Palnik", "appliance", circle(c.x, c.y, s, 20), z + 4, 14), finish: "aluminium" });
      parts.push({ ...polyPart("Nakrywka palnika", "appliance", circle(c.x, c.y, s * 0.72, 20), z + 18, 6), finish: "iron" });
      // Pan support: a ring with four fingers, standing on the plate.
      const ro = b.r + 12;
      parts.push({ ...polyPart("Ruszt", "appliance", circle(c.x, c.y, ro, 24), z + 22, 8), holes: [circle(c.x, c.y, ro - 9, 24)], finish: "iron" });
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = { x: c.x + dx * (s + 8), y: c.y + dy * (s + 8) };
        const e = { x: c.x + dx * ro, y: c.y + dy * ro };
        const n = { x: dy * 4, y: dx * 4 };
        parts.push({ ...polyPart("Ruszt", "appliance", [add(a, n), add(e, n), sub(e, n), sub(a, n)], z + 4, 26), finish: "iron" });
      }
    }
    return parts;
  }
  parts.push({ ...polyPart(hob.type === "induction" ? "Płyta indukcyjna" : "Płyta ceramiczna", "appliance", rect(cx - w / 2, cy - d / 2, cx + w / 2, cy + d / 2), z, 6), finish: "glass" });
  for (const b of burners) {
    const c = at(b);
    parts.push({ ...polyPart("Pole grzewcze", "appliance", circle(c.x, c.y, b.r), z + 6, 0.8), holes: [circle(c.x, c.y, b.r - 4)], finish: "mark" });
    if (hob.type === "ceramic") parts.push({ ...polyPart("Pole grzewcze", "appliance", circle(c.x, c.y, b.r * 0.55), z + 6, 0.8), holes: [circle(c.x, c.y, b.r * 0.55 - 3)], finish: "mark" });
  }
  // Touch controls.
  parts.push({ ...polyPart("Panel dotykowy", "appliance", rect(cx - 90, cy + d / 2 - 45, cx + 90, cy + d / 2 - 25), z + 6, 0.8), finish: "mark" });
  return parts;
}

// ---- sinks ----

export interface SinkPlacement {
  type: SinkType;
  finish: string;
  side: "left" | "right";
  /** Centre in cabinet-local coordinates. */
  cx: number;
  cy: number;
  w: number;
  d: number;
}

export interface SinkLayout {
  rim: Rect;
  bowls: Rect[];
  drainer?: Rect;
  /** Tap position (behind the main bowl). */
  tap: Vec;
  /** Plug holes. */
  drains: Vec[];
}

export function sinkPlacement(cab: Cabinet, k: KitchenSettings): SinkPlacement | null {
  if (cab.kind !== "base" || !cab.sink || !cab.worktop || isCorner(cab)) return null;
  const top = cab.depth + k.frontThickness + k.worktopOverhang;
  return {
    type: cab.sink,
    finish: cab.sinkFinish ?? "steel",
    side: cab.sinkSide ?? "left",
    cx: cab.width / 2,
    cy: top / 2 + 15,
    w: cab.sinkWidth ?? SINK_DEFAULT_WIDTH[cab.sink],
    d: 500,
  };
}

/** Bowls, drainer and tap of a sink. */
export function sinkLayout(s: SinkPlacement): SinkLayout {
  const rim = { x0: s.cx - s.w / 2, y0: s.cy - s.d / 2, x1: s.cx + s.w / 2, y1: s.cy + s.d / 2 };
  const m = 35;
  const y0 = rim.y0 + 75; // room for the tap behind the bowls
  const y1 = rim.y1 - m;
  const inner = { x0: rim.x0 + m, x1: rim.x1 - m };
  const iw = inner.x1 - inner.x0;
  const bowls: Rect[] = [];
  let drainer: Rect | undefined;
  const left = s.side === "left";
  // Bowls laid out from the main-bowl side; mirrored for the right.
  const span = (a: number, b: number): Rect => (left ? { x0: inner.x0 + a, y0, x1: inner.x0 + b, y1 } : { x0: inner.x1 - b, y0, x1: inner.x1 - a, y1 });
  switch (s.type) {
    case "single":
      bowls.push(span(0, iw));
      break;
    case "drainer": {
      const bw = Math.min(iw * 0.52, 440);
      bowls.push(span(0, bw));
      drainer = span(bw + 30, iw);
      break;
    }
    case "oneHalf": {
      const bw = iw * 0.62;
      bowls.push(span(0, bw), { ...span(bw + 30, iw), y0: y0 + 40 });
      break;
    }
    case "double": {
      const bw = (iw - 30) / 2;
      bowls.push(span(0, bw), span(bw + 30, iw));
      break;
    }
  }
  const main = bowls[0];
  const tap = { x: (main.x0 + main.x1) / 2, y: rim.y0 + 38 };
  const drains = bowls.map((b) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 + 20 }));
  return { rim, bowls, drainer, tap, drains };
}

const SINK_DEPTH = 190;

/** Rim, bowls hanging below the worktop, drainer ribs and a tap. */
function sinkParts(s: SinkPlacement, lay: SinkLayout, z: number): Part[] {
  const parts: Part[] = [];
  const f = s.finish;
  const steel = f === "steel";
  const rim = steel ? 1.5 : 6;
  parts.push({ ...polyPart("Zlewozmywak", "appliance", roundRect(lay.rim, 20), z, rim), holes: lay.bowls.map((b) => roundRect(b, steel ? 12 : 25)), finish: f });
  const wall = steel ? 1.5 : 10;
  for (const b of lay.bowls) {
    const bottom = z - SINK_DEPTH;
    parts.push({ ...polyPart("Komora – dno", "appliance", roundRect(b, steel ? 12 : 25), bottom, wall), finish: f });
    const ring = roundRect(b, steel ? 12 : 25);
    const inner = roundRect({ x0: b.x0 + wall, y0: b.y0 + wall, x1: b.x1 - wall, y1: b.y1 - wall }, Math.max(0, (steel ? 12 : 25) - wall));
    parts.push({ ...polyPart("Komora – ścianki", "appliance", ring, bottom, SINK_DEPTH), holes: [inner], finish: f });
  }
  for (const d of lay.drains) parts.push({ ...polyPart("Odpływ", "appliance", circle(d.x, d.y, 42, 20), z - SINK_DEPTH + wall, 1.5), finish: steel ? "aluminium" : "iron" });
  if (lay.drainer) {
    const dr = lay.drainer;
    // Grooves of the drainer, running towards the bowl.
    for (let y = dr.y0 + 30; y < dr.y1 - 20; y += 38)
      parts.push({ ...polyPart("Ociekacz", "appliance", roundRect({ x0: dr.x0 + 20, y0: y, x1: dr.x1 - 20, y1: y + 8 }, 4), z + rim, 1), finish: steel ? "aluminium" : "iron" });
  }
  // Tap: column, spout reaching over the bowl.
  const tapFinish = steel ? "steel" : /black|granite|graphite|ash/.test(f) ? "black-metal" : "steel";
  const t = lay.tap;
  parts.push({ ...polyPart("Bateria", "appliance", circle(t.x, t.y, 25, 18), z + rim, 70), finish: tapFinish });
  parts.push({ ...polyPart("Bateria", "appliance", circle(t.x, t.y, 13, 14), z + rim + 70, 230), finish: tapFinish });
  parts.push({ ...polyPart("Wylewka", "appliance", [{ x: t.x - 12, y: t.y }, { x: t.x + 12, y: t.y }, { x: t.x + 12, y: t.y + 200 }, { x: t.x - 12, y: t.y + 200 }], z + rim + 290, 22), finish: tapFinish });
  parts.push({ ...polyPart("Wylewka", "appliance", circle(t.x, t.y + 200, 12, 14), z + rim + 230, 60), finish: tapFinish });
  return parts;
}

/** A visible face of an appliance on its front plane: x along the width, z above the floor. */
export interface ApplianceFace {
  name: string;
  x: number;
  z: number;
  w: number;
  h: number;
  look: "finish" | "glass";
  /** Handle position on the face. */
  handle: "left" | "right" | "top" | "none";
  /** How far the face stands out from the body, mm. */
  thick: number;
}

/** Thickness of appliance doors (the body stops this far behind the front). */
const applianceDoor = (cab: Cabinet) => (cab.kind === "fridge" ? 50 : 25);

/** Doors, drawers and panels of a fridge or cooker, as seen from the front. */
export function applianceFaces(cab: Cabinet): ApplianceFace[] {
  const W = cab.width;
  const H = cab.height;
  const g = 4;
  const t = applianceDoor(cab);
  if (cab.kind === "fridge") {
    const a = cab.appliance ?? { finish: "steel" };
    const hinge = a.hinge ?? "right";
    const open = hinge === "left" ? "right" : "left";
    const z0 = 40;
    const face = (name: string, x: number, z: number, w: number, h: number, handle: ApplianceFace["handle"]): ApplianceFace => ({ name, x, z, w, h, look: "finish", handle, thick: t });
    switch (a.freezer ?? "bottom") {
      case "none":
        return [face("Drzwi lodówki", 0, z0, W, H - z0, open)];
      case "top": {
        const fz = Math.round((H - z0) * 0.27);
        return [face("Drzwi lodówki", 0, z0, W, H - z0 - fz - g, open), face("Drzwi zamrażarki", 0, H - fz, W, fz, open)];
      }
      case "side": {
        const fw = Math.round(W * 0.45);
        return [face("Drzwi zamrażarki", 0, z0, fw - g / 2, H - z0, "right"), face("Drzwi lodówki", fw + g / 2, z0, W - fw - g / 2, H - z0, "left")];
      }
      default: {
        const fz = Math.round((H - z0) * 0.36);
        return [face("Drzwi zamrażarki", 0, z0, W, fz, open), face("Drzwi lodówki", 0, z0 + fz + g, W, H - z0 - fz - g, open)];
      }
    }
  }
  // Cooker: drawer, oven door, control panel.
  const panel = 100;
  const top = H - 10;
  return [
    { name: "Szuflada", x: 0, z: 20, w: W, h: 130, look: "finish", handle: "top", thick: t },
    { name: "Drzwi piekarnika", x: 0, z: 154, w: W, h: top - panel - 154 - g, look: "glass", handle: "top", thick: t },
    { name: "Panel sterowania", x: 0, z: top - panel, w: W, h: panel, look: "finish", handle: "none", thick: t },
  ];
}

/** A fridge or cooker built from its body, doors, handles and (cookers) hob. */
function applianceParts(cab: Cabinet): Part[] {
  const W = cab.width;
  const D = cab.depth;
  const H = cab.height;
  const a = cab.appliance ?? { finish: "steel" };
  const t = applianceDoor(cab);
  const parts: Part[] = [];
  const body = cab.kind === "cooker" ? H - 10 : H;
  const box = (name: string, role: PartRole, x: number, y: number, z: number, w: number, d: number, h: number, finish?: PartFinish) => {
    if (w > 0.5 && d > 0.5 && h > 0.5) parts.push({ name, role, x, y, z, w, d, h, finish });
  };
  box("Obudowa", "appliance", 0, 0, 10, W, D - t, body - 10, a.finish);
  box("Cokół urządzenia", "appliance", 20, D - t - 40, 0, W - 40, 30, 10, "iron");
  const dark = /black|graphite/.test(a.finish);
  const handleFinish = a.finish === "steel" ? "aluminium" : dark ? "black-metal" : "steel";
  for (const f of applianceFaces(cab)) {
    box(f.name, "front", f.x, D - t, f.z, f.w, t, f.h, f.look === "glass" ? "glass" : a.finish);
    if (f.look === "glass") box("Szyba piekarnika", "appliance", f.x + 60, D - 1, f.z + 50, f.w - 120, 2, f.h - 140, "iron");
    if (f.handle === "top") {
      const hl = Math.min(f.w - 80, 460);
      box("Uchwyt", "handle", f.x + (f.w - hl) / 2, D, f.z + f.h - 40, hl, 30, 18, handleFinish);
    } else if (f.handle === "left" || f.handle === "right") {
      const hl = Math.min(f.h - 120, cab.kind === "fridge" && f.h > 900 ? 600 : 320);
      const hz = f.name.includes("zamrażarki") && (cab.appliance?.freezer ?? "bottom") === "bottom" ? f.z + f.h - 40 - hl : f.name.includes("zamrażarki") && cab.appliance?.freezer === "top" ? f.z + 40 : f.z + Math.min(f.h - 40 - hl, Math.max(40, 1050 - f.z - hl / 2));
      const hx = f.handle === "left" ? f.x + 30 : f.x + f.w - 30 - 22;
      box("Uchwyt", "handle", hx, D, hz, 22, 35, hl, handleFinish);
    }
  }
  if (cab.kind === "cooker") {
    const panel = applianceFaces(cab)[2];
    const knobs = a.hob === "gas" || !a.hob ? 6 : 3;
    for (let i = 0; i < knobs; i++) {
      const x = 60 + (i * (W - 120)) / Math.max(1, knobs - 1);
      parts.push({ ...polyPart("Pokrętło", "appliance", circle(x, D + 12, 18, 14), panel.z + panel.h / 2 - 18, 36), finish: "iron" });
    }
    if (a.hob === "induction" || a.hob === "ceramic") box("Wyświetlacz", "appliance", W / 2 - 50, D, panel.z + panel.h / 2 - 15, 100, 2, 30, "glass");
    box("Blat kuchenki", "appliance", 0, 0, H - 10, W, D - t, 4, a.finish);
    parts.push(...hobParts(hobPlacement(cab, DEFAULT_KITCHEN)!, H - 6));
  }
  return parts;
}

// ---- where the cabinet is in the room ----

export interface Pose {
  /** Back-left corner (as seen from the front). */
  o: Vec;
  /** Width direction (towards the cabinet's right). */
  u: Vec;
  /** Towards the front. */
  f: Vec;
}

/** The wall face a cabinet on `line` / `side` stands against, as an offset across the line. */
export function faceOffset(room: RoomGeometry, line: Id, side: 1 | -1, s: number): number {
  const runs = room.runs.filter((r) => r.line === line);
  const run = runs.find((r) => s >= r.s0 - 1 && s <= r.s1 + 1) ?? runs[0];
  if (!run) return 0;
  return side > 0 ? run.hi : run.lo;
}

export function cabinetPose(cab: Cabinet, sketch: Sketch, room: RoomGeometry): Pose {
  const l = cab.attach && sketch.lines[cab.attach.line];
  if (cab.attach && l) {
    const a = sketch.points[l.p1];
    const b = sketch.points[l.p2];
    const d = norm(sub(b, a));
    const n = perp(d);
    const { side, offset } = cab.attach;
    const face = faceOffset(room, l.id, side, offset + cab.width / 2);
    const base = add(a, scale(n, face));
    return side > 0
      ? { o: add(base, scale(d, offset + cab.width)), u: scale(d, -1), f: n }
      : { o: add(base, scale(d, offset)), u: d, f: scale(n, -1) };
  }
  const u = { x: Math.cos(cab.place.angle), y: Math.sin(cab.place.angle) };
  return { o: { x: cab.place.x, y: cab.place.y }, u, f: { x: u.y, y: -u.x } };
}

/** Plan outline of the cabinet, `extraFront` mm further out at the front (fronts, worktop). */
export function footprint(cab: Cabinet, pose: Pose, extraFront = 0): Vec[] {
  return localOutline(cab, extraFront).map((p) => toPlan(pose, p.x, p.y));
}

/** How far the fronts stand out past the cabinet depth (appliance depth already includes doors). */
export const frontExtra = (cab: Cabinet, k: KitchenSettings) => (isCabinetBox(cab) ? k.frontThickness : 0);

/** The fronts' outer line(s) on the plan, local coordinates. */
export function frontLines(cab: Cabinet, k: KitchenSettings): [Vec, Vec][] {
  if (cab.kind === "slats" || isItem(cab)) return [];
  if (isAppliance(cab)) return [[{ x: 0, y: cab.depth }, { x: cab.width, y: cab.depth }]];
  return frontRuns(cab, k).map((r) => {
    const off = scale(r.n, k.frontThickness);
    return [add(r.p, off), add(add(r.p, scale(r.dir, r.len)), off)];
  });
}

/** Placement that keeps the cabinet exactly where it is, without the wall attachment. */
export function freePlacement(pose: Pose): Placement {
  return { x: pose.o.x, y: pose.o.y, angle: Math.atan2(pose.u.y, pose.u.x) };
}

/** Local cabinet coordinates (x along width, y towards the front) to plan coordinates. */
export function toPlan(pose: Pose, x: number, y: number): Vec {
  return add(add(pose.o, scale(pose.u, x)), scale(pose.f, y));
}

/** Where along a wall line other things begin and end: snap targets for cabinet edges. */
export function wallSnapStops(
  cabinets: Cabinet[],
  sketch: Sketch,
  room: RoomGeometry,
  line: Id,
  side: 1 | -1,
  skip: Id | null,
): number[] {
  const l = sketch.lines[line];
  const a = sketch.points[l.p1];
  const b = sketch.points[l.p2];
  const d = norm(sub(b, a));
  const n = perp(d);
  const stops = [0, dist(a, b)];
  for (const c of cabinets) {
    if (c.id === skip) continue;
    const pose = cabinetPose(c, sketch, room);
    for (const p of footprint(c, pose)) {
      const across = dot(sub(p, a), n) * side;
      // Only things standing in front of this face (within a cabinet depth or so).
      if (across > -50 && across < 1200) stops.push(dot(sub(p, a), d));
    }
  }
  for (const og of room.openings) {
    if (og.opening.line !== line) continue;
    stops.push(dot(sub(og.a, a), d), dot(sub(og.b, a), d));
  }
  return stops;
}

// ---- library ----

export interface CabinetTemplate {
  id: string;
  name: string;
  group: "Dolne" | "Górne" | "Słupki" | "AGD" | "Ekspresy" | "Salon" | "RTV" | "Wypoczynek" | "Sypialnia" | "Biuro" | "Lamele" | "Drapaki";
  make: (k: KitchenSettings) => Omit<Cabinet, "id" | "place" | "attach">;
}

const base = (name: string, width: number, sections: FrontSection[]) => (k: KitchenSettings) => ({
  name,
  kind: "base" as const,
  width,
  depth: 560,
  height: k.worktopHeight - k.worktopThickness - k.plinthHeight,
  elevation: k.plinthHeight,
  sections,
  worktop: true,
});
const wall = (name: string, width: number, height: number, sections: FrontSection[]) => (k: KitchenSettings) => ({
  name,
  kind: "wall" as const,
  width,
  depth: 320,
  height,
  elevation: k.wallBottom,
  sections,
  worktop: false,
});
const tall = (name: string, width: number, sections: FrontSection[]) => (k: KitchenSettings) => ({
  name,
  kind: "tall" as const,
  width,
  depth: 560,
  height: 2100,
  elevation: k.plinthHeight,
  sections,
  worktop: false,
});

const corner = (shape: "L" | "diagonal", kind: "base" | "wall", name: string, size: number) => (k: KitchenSettings) => ({
  ...(kind === "base" ? base(name, size, [{ type: "door", doors: 1, hinge: "left", shelves: 1 }])(k) : wall(name, size, 720, [{ type: "door", doors: 1, hinge: "left", shelves: 1 }])(k)),
  shape,
  width2: size,
  corner: "left" as const,
});

const fridge = (name: string, width: number, depth: number, height: number, freezer: FreezerLayout, finish = "steel") => () => ({
  name,
  kind: "fridge" as const,
  width,
  depth,
  height,
  elevation: 0,
  sections: [],
  worktop: false,
  appliance: { finish, freezer, hinge: "right" as const },
});
const cooker = (name: string, width: number, hob: HobType, finish = "steel") => (k: KitchenSettings) => ({
  name,
  kind: "cooker" as const,
  width,
  depth: 600,
  height: k.worktopHeight - 50,
  elevation: 0,
  sections: [],
  worktop: false,
  appliance: { finish, hob },
});

const hood = (name: string, width: number, style: HoodStyle, finish = "steel") => (k: KitchenSettings) => ({
  name,
  kind: "hood" as const,
  width,
  depth: style === "slim" ? 300 : style === "island" ? 600 : 500,
  // Canopy bottom 650 mm above the worktop; the chimney reaches a 2600 mm ceiling.
  elevation: k.worktopHeight + 650,
  height: style === "slim" ? 180 : 2600 - k.worktopHeight - 650,
  sections: [],
  worktop: false,
  appliance: { finish, hood: style },
});
const free = (name: string, width: number, depth: number, height: number, mount: FreeMount, elevation: number, sections: FrontSection[], finish = "oak", accent?: string) => () => ({
  name,
  kind: "free" as const,
  width,
  depth,
  height,
  elevation,
  sections,
  worktop: false,
  frontMaterial: finish,
  item: { style: mount, finish, accent },
});
const slats = (name: string, width: number, depth: number, opts: SlatOptions) => () => ({
  name,
  kind: "slats" as const,
  width,
  depth,
  height: 2600,
  elevation: 0,
  sections: [],
  worktop: false,
  slats: opts,
});

export const CABINET_TEMPLATES: CabinetTemplate[] = [
  { id: "b-door", name: "Dolna z drzwiami", group: "Dolne", make: base("Dolna 60", 600, [{ type: "door", doors: 1, hinge: "left", shelves: 1 }]) },
  { id: "b-door2", name: "Dolna dwudrzwiowa", group: "Dolne", make: base("Dolna 80", 800, [{ type: "door", doors: 2, shelves: 1 }]) },
  {
    id: "b-drawer-door",
    name: "Szuflada + drzwi",
    group: "Dolne",
    make: base("Dolna z szufladą 60", 600, [{ type: "door", doors: 1, hinge: "left", shelves: 0 }, { type: "drawer", height: 150 }]),
  },
  {
    id: "b-drawers3",
    name: "Trzy szuflady",
    group: "Dolne",
    make: base("Szufladowa 60", 600, [{ type: "drawer" }, { type: "drawer" }, { type: "drawer", height: 150 }]),
  },
  {
    id: "b-sink",
    name: "Zlewowa",
    group: "Dolne",
    make: (k) => ({ ...base("Zlewowa 80", 800, [{ type: "door", doors: 2, shelves: 0 }])(k), sink: "drainer" as const, sinkWidth: 780 }),
  },
  {
    id: "b-sink-60",
    name: "Zlewowa 60",
    group: "Dolne",
    make: (k) => ({ ...base("Zlewowa 60", 600, [{ type: "door", doors: 1, hinge: "left", shelves: 0 }])(k), sink: "single" as const, sinkWidth: 500, sinkFinish: "granite" }),
  },
  {
    id: "b-oven",
    name: "Pod piekarnik",
    group: "Dolne",
    make: base("Pod piekarnik 60", 600, [{ type: "drawer" }, { type: "oven", height: 595 }]),
  },
  {
    id: "b-hob",
    name: "Pod płytę grzewczą",
    group: "Dolne",
    make: (k) => ({ ...base("Pod płytę 60", 600, [{ type: "drawer" }, { type: "drawer" }, { type: "drawer", height: 150 }])(k), hob: "induction" as const, hobWidth: 600 }),
  },
  { id: "b-dw45", name: "Pod zmywarkę 45", group: "Dolne", make: base("Zmywarka 45", 450, [{ type: "dishwasher" }]) },
  { id: "b-dw60", name: "Pod zmywarkę 60", group: "Dolne", make: base("Zmywarka 60", 600, [{ type: "dishwasher" }]) },
  { id: "b-open", name: "Otwarta", group: "Dolne", make: base("Otwarta 30", 300, [{ type: "open", shelves: 2 }]) },
  { id: "b-corner-l", name: "Narożna L", group: "Dolne", make: corner("L", "base", "Narożna L 90×90", 900) },
  { id: "b-corner-d", name: "Narożna skośna", group: "Dolne", make: corner("diagonal", "base", "Narożna skośna 90×90", 900) },
  { id: "w-door", name: "Górna z drzwiami", group: "Górne", make: wall("Górna 60", 600, 720, [{ type: "door", doors: 1, hinge: "left", shelves: 1 }]) },
  { id: "w-door2", name: "Górna dwudrzwiowa", group: "Górne", make: wall("Górna 80", 800, 720, [{ type: "door", doors: 2, shelves: 1 }]) },
  { id: "w-flap", name: "Górna z klapą", group: "Górne", make: wall("Górna z klapą 60", 600, 360, [{ type: "flap", shelves: 0 }]) },
  { id: "w-microwave", name: "Górna z mikrofalą", group: "Górne", make: wall("Górna z mikrofalą 60", 600, 720, [{ type: "microwave", height: 390 }, { type: "flap", shelves: 0 }]) },
  { id: "w-open", name: "Półka otwarta", group: "Górne", make: wall("Półka 60", 600, 360, [{ type: "open", shelves: 0 }]) },
  { id: "w-corner-l", name: "Górna narożna L", group: "Górne", make: corner("L", "wall", "Górna narożna L 60×60", 600) },
  { id: "w-corner-d", name: "Górna narożna skośna", group: "Górne", make: corner("diagonal", "wall", "Górna narożna skośna 60×60", 600) },
  {
    id: "t-pantry",
    name: "Słupek spiżarnia",
    group: "Słupki",
    make: tall("Słupek 60", 600, [{ type: "door", doors: 1, hinge: "left", shelves: 3 }, { type: "door", doors: 1, hinge: "left", height: 700, shelves: 1 }]),
  },
  {
    id: "t-oven",
    name: "Słupek na piekarnik",
    group: "Słupki",
    make: tall("Słupek z piekarnikiem 60", 600, [
      { type: "drawer", height: 250 },
      { type: "drawer", height: 250 },
      { type: "oven", height: 595 },
      { type: "door", doors: 1, hinge: "left", shelves: 1 },
    ]),
  },
  {
    id: "t-oven-mw",
    name: "Słupek z piekarnikiem i mikrofalą",
    group: "Słupki",
    make: tall("Słupek z piekarnikiem i mikrofalą 60", 600, [
      { type: "drawer", height: 250 },
      { type: "drawer", height: 250 },
      { type: "oven", height: 595 },
      { type: "microwave", height: 390 },
      { type: "flap", shelves: 0 },
    ]),
  },
  {
    id: "t-fridge",
    name: "Słupek na lodówkę",
    group: "Słupki",
    make: tall("Słupek lodówkowy 60", 600, [{ type: "door", doors: 1, hinge: "right", height: 1220 }, { type: "door", doors: 1, hinge: "right", shelves: 1 }]),
  },
  { id: "a-fridge", name: "Lodówka z zamrażarką", group: "AGD", make: fridge("Lodówka 60", 600, 650, 1860, "bottom") },
  { id: "a-fridge-top", name: "Lodówka, zamrażarka u góry", group: "AGD", make: fridge("Lodówka 55", 550, 600, 1450, "top", "white-gloss") },
  { id: "a-fridge-single", name: "Chłodziarka", group: "AGD", make: fridge("Chłodziarka 60", 600, 650, 1720, "none") },
  { id: "a-fridge-sbs", name: "Side by side", group: "AGD", make: fridge("Lodówka side by side", 910, 720, 1790, "side") },
  { id: "a-cooker-gas", name: "Kuchenka gazowa", group: "AGD", make: cooker("Kuchenka gazowa 60", 600, "gas") },
  { id: "a-cooker-ind", name: "Kuchenka indukcyjna", group: "AGD", make: cooker("Kuchenka indukcyjna 60", 600, "induction", "black-matt") },
  { id: "a-cooker-50", name: "Kuchenka 50", group: "AGD", make: cooker("Kuchenka 50", 500, "ceramic", "white-gloss") },
  { id: "a-cooker-90", name: "Kuchenka 90", group: "AGD", make: cooker("Kuchenka 90", 900, "gas") },
  { id: "a-hood", name: "Okap kominowy", group: "AGD", make: hood("Okap kominowy 60", 600, "chimney") },
  { id: "a-hood-90", name: "Okap kominowy 90", group: "AGD", make: hood("Okap kominowy 90", 900, "chimney", "black-matt") },
  { id: "a-hood-island", name: "Okap wyspowy", group: "AGD", make: hood("Okap wyspowy 90", 900, "island") },
  { id: "a-hood-slim", name: "Okap podszafkowy", group: "AGD", make: hood("Okap podszafkowy 60", 600, "slim") },
  {
    id: "f-tv-hang",
    name: "RTV wisząca",
    group: "Salon",
    make: free("Szafka RTV wisząca 180", 1800, 400, 380, "hang", 300, [{ type: "flap", columns: 3, shelves: 0 }], "white-matt"),
  },
  {
    id: "f-tv-legs",
    name: "RTV na nóżkach",
    group: "Salon",
    make: free("Szafka RTV 160", 1600, 420, 480, "legs", 160, [{ type: "door", columns: 4, shelves: 1 }], "oak", "black-metal"),
  },
  {
    id: "f-tv-niche",
    name: "RTV z szufladami i wnęką",
    group: "Salon",
    make: free("Szafka RTV z wnęką 200", 2000, 420, 520, "plinth", 60, [{ type: "drawer", columns: 3, height: 230 }, { type: "open", columns: 3 }], "walnut"),
  },
  {
    id: "f-vitrine",
    name: "Witryna",
    group: "Salon",
    make: free("Witryna 80", 800, 400, 1850, "legs", 120, [{ type: "drawer", columns: 2, height: 220 }, { type: "door", doors: 2, glass: true, shelves: 3 }], "oak-white", "brass"),
  },
  {
    id: "f-vitrine-narrow",
    name: "Witryna wąska",
    group: "Salon",
    make: free("Witryna wąska 50", 500, 380, 1900, "plinth", 60, [{ type: "door", doors: 1, hinge: "right", glass: true, shelves: 4 }], "black-matt"),
  },
  {
    id: "f-vitrine-low",
    name: "Komoda z witryną",
    group: "Salon",
    make: free("Komoda z witryną 150", 1500, 420, 800, "legs", 120, [{ type: "door", columns: 3, glass: true, shelves: 1 }], "walnut", "black-metal"),
  },
  ...ITEM_TEMPLATES,
  { id: "s-screen", name: "Ścianka z lamel", group: "Lamele", make: slats("Ścianka z lamel", 1200, 40, { width: 40, gap: 30, finish: "oak" }) },
  { id: "s-screen-rails", name: "Ścianka z ramą", group: "Lamele", make: slats("Ścianka z lamel w ramie", 1200, 60, { width: 30, gap: 40, finish: "walnut", rails: true }) },
  { id: "s-panel", name: "Lamele ścienne", group: "Lamele", make: slats("Panel lamelowy", 1200, 22, { width: 30, gap: 15, finish: "oak", backing: "black-matt" }) },
];
