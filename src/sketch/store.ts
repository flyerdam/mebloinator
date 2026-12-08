// Editor state: the sketch, undo/redo, selection and solver feedback.
import { create } from "zustand";
import { DEFAULT_ROOM_SETTINGS, newProject, type Project, type RoomSettings } from "../model/project";
import { addOpening, OPENING_DEFAULTS, removeOpening } from "../model/openings";
import { cabinetPose, emptyFurniture, freePlacement, isTurnable, type Cabinet, type CabinetTemplate, type Furniture, type KitchenSettings } from "../model/cabinets";
import { buildRoomGeometry } from "../model/walls";
import { cabinetTarget, sitsOnTop, surfaceBelow } from "../model/cabinetSnap";
import { CONSTRAINT_LABELS, CONSTRAINT_TOOLS, EMPTY_SELECTION, toolSpecs, type ConstraintSpec, type Selection } from "./actions";
import type { DragTarget, SketchSolver, SolveResult } from "./solver";
import {
  cloneSketch,
  constraintRefs,
  emptySketch,
  isDimensional,
  newId,
  type Constraint,
  type Id,
  type Opening,
  type OpeningKind,
  type Sketch,
  type WallAlign,
} from "./types";

export type Tool = "select" | "wall" | "door" | "window" | "cabinet";

/** Simple mode hides the CAD constraint tools and glyphs; CAD mode shows everything. */
export type EditorMode = "simple" | "cad";

const MODE_KEY = "mebloinator.mode";
const initialMode = (): EditorMode => {
  try {
    return localStorage.getItem(MODE_KEY) === "simple" ? "simple" : "cad";
  } catch {
    return "cad";
  }
};

/** One undo step: everything the user can change in the room. */
interface Snapshot {
  sketch: Sketch;
  settings: RoomSettings;
  furniture: Furniture;
}

export interface Notice {
  kind: "error" | "info";
  text: string;
}

interface EditorState {
  solver: SketchSolver | null;
  projectName: string;
  sketch: Sketch;
  settings: RoomSettings;
  furniture: Furniture;
  /** Cabinet tool: what gets placed on the next click. */
  placing: CabinetTemplate | null;
  /** Width direction of a free-standing cabinet being placed, radians. */
  placeAngle: number;
  past: Snapshot[];
  future: Snapshot[];
  selection: Selection;
  tool: Tool;
  mode: EditorMode;
  dof: number;
  freePoints: Set<Id>;
  /** Constraints to flash red after a rejected change. */
  conflicting: Id[];
  notice: Notice | null;
  /** Dimension whose value is being typed in. */
  editing: Id | null;
  dragBase: Sketch | null;
  furnitureDragBase: Furniture | null;
  /** Bumped when the view should zoom to fit. */
  fitRequest: number;

  setSolver(solver: SketchSolver): void;
  /** Replace the whole project (open file, new project, example). Clears undo history. */
  loadProject(p: Project): void;
  toProject(): Project;
  setProjectName(name: string): void;
  setSettings(patch: Partial<RoomSettings>): void;
  /** Set (or clear with undefined) the thickness override of the selected lines. */
  setLineThickness(lines: Id[], thickness: number | undefined): void;
  setTool(t: Tool): void;
  setMode(m: EditorMode): void;
  /** Which side of the line the wall body sits on (undefined = automatic). */
  setLineAlign(lines: Id[], align: WallAlign | undefined): void;
  /** Add a door/window to a wall, centred at `center` mm from the wall start. */
  addOpeningAt(kind: OpeningKind, line: Id, center: number, swing?: 1 | -1): void;
  setOpeningProps(id: Id, patch: Partial<Pick<Opening, "height" | "sill" | "hinge" | "swing">>): void;
  select(sel: Selection): void;

  /** Pick a cabinet from the library: the next click on the plan places it. */
  startPlacing(t: CabinetTemplate): void;
  addCabinet(c: Omit<Cabinet, "id">, keepPlacing?: boolean): Id;
  /** Change cabinets (one undo step). */
  commitFurniture(mutate: (f: Furniture) => void, okText?: string): void;
  updateCabinet(id: Id, mutate: (c: Cabinet) => void): void;
  setKitchen(patch: Partial<KitchenSettings>): void;
  /** Free a cabinet from its wall, keeping it where it stands. */
  detachCabinet(id: Id): void;
  duplicateCabinet(id: Id): void;
  /** Turn by 90° (the cabinet being placed, or the selected free-standing cabinets). */
  rotateCabinets(): void;
  beginFurnitureDrag(): void;
  dragFurniture(mutate: (f: Furniture) => void): void;
  endFurnitureDrag(): void;
  setNotice(n: Notice | null): void;
  setEditing(id: Id | null): void;

  /** Apply a change, solve, and keep it only if the sketch stays consistent. */
  commit(mutate: (s: Sketch) => void, okText?: string, furniture?: Furniture): boolean;
  applyTool(key: string): void;
  setDimensionValue(id: Id, value: number): boolean;
  toggleDriving(): void;
  toggleConstruction(): void;
  mergePoints(): void;
  deleteSelection(): void;
  undo(): void;
  redo(): void;

  beginDrag(): void;
  dragTo(targets: DragTarget[]): void;
  /** While dragging: change a dimension value and re-solve (e.g. sliding a door along its wall). */
  dragDimension(id: Id, value: number): void;
  /** While dragging: change something that needs no solving (e.g. where a dimension label sits). */
  dragMutate(mutate: (s: Sketch) => void): void;
  endDrag(): void;
}

function rejection(s: Sketch, r: SolveResult): string {
  const names = (ids: Id[]) =>
    [...new Set(ids.map((id) => s.constraints[id]).filter(Boolean).map((c) => CONSTRAINT_LABELS[c.kind]))].join(", ");
  if (r.conflicting.length) return `Sprzeczne wiązania – nie da się ich spełnić jednocześnie: ${names(r.conflicting)}.`;
  if (r.redundant.length) return `Wiązanie nadmiarowe – wynika już z pozostałych (${names(r.redundant)}).`;
  return "Solver nie znalazł rozwiązania dla tej zmiany.";
}

function applyPoints(s: Sketch, pts: SolveResult["points"]) {
  for (const [id, p] of Object.entries(pts)) {
    const target = s.points[id];
    if (target) {
      target.x = p.x;
      target.y = p.y;
    }
  }
}

/** Remove openings and constraints that point at missing elements, then points nothing uses. */
function prune(s: Sketch, keepPoints: Set<Id> = new Set()) {
  for (const o of Object.values(s.openings)) {
    if (!s.lines[o.line] || !s.points[o.p1] || !s.points[o.p2]) removeOpening(s, o.id);
  }
  for (const c of Object.values(s.constraints)) {
    const refs = constraintRefs(c);
    if (refs.points.some((p) => !s.points[p]) || refs.lines.some((l) => !s.lines[l])) delete s.constraints[c.id];
  }
  const used = new Set<Id>();
  for (const l of Object.values(s.lines)) used.add(l.p1).add(l.p2);
  for (const c of Object.values(s.constraints)) constraintRefs(c).points.forEach((p) => used.add(p));
  for (const id of Object.keys(s.points)) if (!used.has(id) && !keepPoints.has(id)) delete s.points[id];
  for (const c of Object.values(s.constraints)) {
    const refs = constraintRefs(c);
    if (refs.points.some((p) => !s.points[p])) delete s.constraints[c.id];
  }
}

/** Cabinets glued to walls that no longer exist stay where they stood, as free cabinets. */
/** Coffee machines, microwaves and TVs on a stand land on whatever furniture is under them. */
function settleOnTop(f: Furniture, ids: Id[], sketch: Sketch, settings: RoomSettings) {
  const room = buildRoomGeometry(sketch, settings);
  const all = Object.values(f.cabinets);
  for (const id of ids) {
    const c = f.cabinets[id];
    if (!c || !sitsOnTop(c)) continue;
    const top = surfaceBelow(c, all, sketch, room, f.kitchen);
    if (top !== null) c.elevation = top;
  }
}

function detachOrphans(f: Furniture, prev: Sketch, next: Sketch, settings: RoomSettings): Furniture {
  const orphans = Object.values(f.cabinets).filter((c) => c.attach && !next.lines[c.attach.line]);
  if (!orphans.length) return f;
  const room = buildRoomGeometry(prev, settings);
  const out = structuredClone(f);
  for (const c of orphans) {
    out.cabinets[c.id].place = freePlacement(cabinetPose(c, prev, room));
    delete out.cabinets[c.id].attach;
  }
  return out;
}

export const useEditor = create<EditorState>((set, get) => {
  /** Recompute DOF and per-point freedom for the current sketch. */
  const analyse = (s: Sketch) => {
    const solver = get().solver;
    if (!solver) return;
    const r = solver.solve(s);
    set({ dof: r.dof, freePoints: solver.freePoints(s, r.dof) });
  };

  const snapshot = (): Snapshot => ({ sketch: get().sketch, settings: get().settings, furniture: get().furniture });

  const pushHistory = (prev: Sketch, next: Sketch, extra: Partial<EditorState> = {}) => {
    const entry: Snapshot = { sketch: prev, settings: get().settings, furniture: get().furniture };
    const furniture = detachOrphans(extra.furniture ?? get().furniture, prev, next, get().settings);
    set((st) => ({ past: [...st.past.slice(-199), entry], future: [], sketch: next, conflicting: [], ...extra, furniture }));
    analyse(next);
  };

  return {
    solver: null,
    projectName: "Nowy projekt",
    sketch: emptySketch(),
    settings: { ...DEFAULT_ROOM_SETTINGS },
    furniture: emptyFurniture(),
    placing: null,
    placeAngle: 0,
    past: [],
    future: [],
    selection: EMPTY_SELECTION,
    tool: "select",
    mode: initialMode(),
    dof: 0,
    freePoints: new Set(),
    conflicting: [],
    notice: null,
    editing: null,
    dragBase: null,
    furnitureDragBase: null,
    fitRequest: 0,

    setSolver(solver) {
      set({ solver });
      analyse(get().sketch);
    },

    loadProject(p) {
      const { solver } = get();
      const next = cloneSketch(p.room.sketch);
      next.openings ??= {};
      if (solver) {
        const r = solver.solve(next);
        if (r.ok) applyPoints(next, r.points);
      }
      set({
        projectName: p.name,
        sketch: next,
        settings: { ...p.room.settings },
        furniture: structuredClone(p.furniture ?? emptyFurniture()),
        placing: null,
        tool: "select",
        past: [],
        future: [],
        selection: EMPTY_SELECTION,
        conflicting: [],
        notice: null,
        editing: null,
        fitRequest: get().fitRequest + 1,
      });
      analyse(next);
    },

    toProject() {
      const { projectName, sketch, settings, furniture } = get();
      const p = newProject(projectName, sketch);
      p.room.settings = { ...settings };
      p.furniture = furniture;
      return p;
    },

    setProjectName(projectName) {
      set({ projectName });
    },

    setSettings(patch) {
      const prev = snapshot();
      const settings = { ...prev.settings, ...patch };
      set((st) => ({ past: [...st.past.slice(-199), prev], future: [], settings }));
    },

    setLineThickness(lines, thickness) {
      get().commit((s) => {
        for (const id of lines) {
          if (!s.lines[id]) continue;
          if (thickness === undefined) delete s.lines[id].thickness;
          else s.lines[id].thickness = thickness;
        }
      });
    },

    setTool(tool) {
      set({ tool, selection: EMPTY_SELECTION, placing: tool === "cabinet" ? get().placing : null });
    },

    setMode(mode) {
      try {
        localStorage.setItem(MODE_KEY, mode);
      } catch {
        // preference only
      }
      set({ mode });
    },

    setLineAlign(lines, align) {
      get().commit((s) => {
        for (const id of lines) {
          if (!s.lines[id]) continue;
          if (align === undefined) delete s.lines[id].align;
          else s.lines[id].align = align;
        }
      });
    },

    addOpeningAt(kind, line, center, swing) {
      const { sketch } = get();
      const l = sketch.lines[line];
      if (!l) return;
      const a = sketch.points[l.p1];
      const b = sketch.points[l.p2];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const width = Math.min(OPENING_DEFAULTS[kind].width, Math.max(len - 100, 300));
      const offset = Math.round(Math.max(0, Math.min(len - width, center - width / 2)) / 10) * 10;
      let id = "";
      const ok = get().commit((s) => {
        id = addOpening(s, { kind, line, offset, width });
        if (kind === "door" && swing) s.openings[id].swing = swing;
      });
      if (ok) set({ tool: "select", selection: { ...EMPTY_SELECTION, openings: [id] } });
    },

    setOpeningProps(id, patch) {
      get().commit((s) => {
        const o = s.openings[id];
        if (o) Object.assign(o, patch);
      });
    },
    select(selection) {
      set({ selection, conflicting: [] });
    },

    startPlacing(placing) {
      set({ tool: "cabinet", placing, selection: EMPTY_SELECTION, notice: null });
    },

    addCabinet(c, keepPlacing = false) {
      const id = newId("cab");
      get().commitFurniture((f) => {
        f.cabinets[id] = { ...structuredClone(c), id };
        settleOnTop(f, [id], get().sketch, get().settings);
      });
      if (keepPlacing) set({ selection: { ...EMPTY_SELECTION, cabinets: [id] } });
      else set({ tool: "select", placing: null, selection: { ...EMPTY_SELECTION, cabinets: [id] } });
      return id;
    },

    commitFurniture(mutate, okText) {
      const prev = snapshot();
      const furniture = structuredClone(prev.furniture);
      mutate(furniture);
      set((st) => ({
        past: [...st.past.slice(-199), prev],
        future: [],
        furniture,
        notice: okText ? { kind: "info", text: okText } : st.notice?.kind === "error" ? null : st.notice,
      }));
    },

    updateCabinet(id, mutate) {
      if (!get().furniture.cabinets[id]) return;
      get().commitFurniture((f) => mutate(f.cabinets[id]));
    },

    setKitchen(patch) {
      get().commitFurniture((f) => {
        const old = f.kitchen;
        f.kitchen = { ...old, ...patch };
        // Base cabinets follow the worktop; wall cabinets on the default line follow it too.
        for (const c of Object.values(f.cabinets)) {
          if (c.kind === "base") {
            c.height = f.kitchen.worktopHeight - f.kitchen.worktopThickness - f.kitchen.plinthHeight;
            c.elevation = f.kitchen.plinthHeight;
          }
          if (c.kind === "tall") c.elevation = f.kitchen.plinthHeight;
          if (c.kind === "wall" && c.elevation === old.wallBottom) c.elevation = f.kitchen.wallBottom;
        }
      });
    },

    detachCabinet(id) {
      const { furniture, sketch, settings } = get();
      const c = furniture.cabinets[id];
      if (!c?.attach) return;
      const pose = cabinetPose(c, sketch, buildRoomGeometry(sketch, settings));
      get().updateCabinet(id, (cab) => {
        cab.place = freePlacement(pose);
        delete cab.attach;
      });
    },

    duplicateCabinet(id) {
      const { furniture, sketch, settings } = get();
      const c = furniture.cabinets[id];
      if (!c) return;
      const copy: Omit<Cabinet, "id"> = structuredClone({ ...c, id: undefined }) as Omit<Cabinet, "id">;
      if (copy.attach) copy.attach.offset += copy.attach.side > 0 ? -c.width : c.width;
      else {
        const pose = cabinetPose(c, sketch, buildRoomGeometry(sketch, settings));
        copy.place = { ...copy.place, x: c.place.x + pose.u.x * c.width, y: c.place.y + pose.u.y * c.width };
      }
      get().addCabinet(copy);
    },

    rotateCabinets() {
      const { tool, selection, furniture } = get();
      if (tool === "cabinet") {
        set({ placeAngle: get().placeAngle + Math.PI / 2 });
        return;
      }
      const ids = selection.cabinets.filter((id) => furniture.cabinets[id]);
      if (!ids.length) return;
      if (ids.some((id) => furniture.cabinets[id].attach && !isTurnable(furniture.cabinets[id]))) {
        set({ notice: { kind: "info", text: "Szafka przy ścianie obraca się razem ze ścianą – odsuń ją od ściany albo kliknij „Odepnij od ściany”." } });
        return;
      }
      const { sketch, settings } = get();
      const room = buildRoomGeometry(sketch, settings);
      get().commitFurniture((f) => {
        for (const id of ids) {
          const c = f.cabinets[id];
          // Screens, sofas and tables come off the wall to turn across it.
          if (c.attach) {
            c.place = freePlacement(cabinetPose(c, sketch, room));
            delete c.attach;
          }
          const u = { x: Math.cos(c.place.angle), y: Math.sin(c.place.angle) };
          const fr = { x: u.y, y: -u.x };
          const cx = c.place.x + (u.x * c.width + fr.x * c.depth) / 2;
          const cy = c.place.y + (u.y * c.width + fr.y * c.depth) / 2;
          const angle = c.place.angle + Math.PI / 2;
          const u2 = { x: Math.cos(angle), y: Math.sin(angle) };
          const f2 = { x: u2.y, y: -u2.x };
          c.place = { x: cx - (u2.x * c.width + f2.x * c.depth) / 2, y: cy - (u2.y * c.width + f2.y * c.depth) / 2, angle };
          if (isTurnable(c)) {
            // Turned across a wall it would stick into it: butt it against the face instead.
            const t = cabinetTarget({ width: c.width, depth: c.depth, center: { x: cx, y: cy }, angle, skip: id, cabinets: Object.values(f.cabinets), sketch, room, tolerance: 20, turnable: true });
            c.place = t.place;
            if (t.attach) c.attach = t.attach;
          }
        }
      });
    },

    beginFurnitureDrag() {
      set({ furnitureDragBase: get().furniture });
    },

    dragFurniture(mutate) {
      const { furniture, furnitureDragBase } = get();
      if (!furnitureDragBase) return;
      const next = structuredClone(furniture);
      mutate(next);
      set({ furniture: next });
    },

    endFurnitureDrag() {
      const { furnitureDragBase, furniture } = get();
      if (!furnitureDragBase) return;
      set({ furnitureDragBase: null });
      if (furniture !== furnitureDragBase) {
        const ids = get().selection.cabinets.filter((id) => furniture.cabinets[id] && sitsOnTop(furniture.cabinets[id]));
        if (ids.length) {
          const next = structuredClone(furniture);
          settleOnTop(next, ids, get().sketch, get().settings);
          set({ furniture: next });
        }
        const entry: Snapshot = { ...snapshot(), furniture: furnitureDragBase };
        set((st) => ({ past: [...st.past.slice(-199), entry], future: [] }));
      }
    },
    setNotice(notice) {
      set({ notice });
    },
    setEditing(editing) {
      set({ editing });
    },

    commit(mutate, okText, furniture) {
      const { solver, sketch } = get();
      if (!solver) return false;
      const next = cloneSketch(sketch);
      mutate(next);
      const r = solver.solve(next);
      if (!r.ok) {
        set({ notice: { kind: "error", text: rejection(next, r) }, conflicting: [...r.conflicting, ...r.redundant] });
        return false;
      }
      applyPoints(next, r.points);
      pushHistory(sketch, next, { notice: okText ? { kind: "info", text: okText } : null, ...(furniture ? { furniture } : {}) });
      return true;
    },

    applyTool(key) {
      const tool = CONSTRAINT_TOOLS.find((t) => t.key === key);
      const { sketch, selection } = get();
      if (!tool) return;
      const specs = toolSpecs(tool, sketch, selection);
      if (!specs) {
        set({ notice: { kind: "info", text: `${tool.label}: ${tool.hint}.` } });
        return;
      }
      const ids: Id[] = [];
      const ok = get().commit((s) => {
        for (const spec of specs as ConstraintSpec[]) {
          const id = newId("c");
          ids.push(id);
          s.constraints[id] = { ...spec, id } as Constraint;
        }
      });
      if (ok && tool.dimension && ids.length === 1) set({ editing: ids[0], selection: { ...EMPTY_SELECTION, constraints: ids } });
      else if (ok) set({ selection: { ...EMPTY_SELECTION, constraints: ids } });
    },

    setDimensionValue(id, value) {
      const { solver, sketch } = get();
      const c = sketch.constraints[id];
      if (!solver || !c || !isDimensional(c) || !Number.isFinite(value)) return false;
      if ((c.kind === "length" && value <= 0) || ((c.kind === "distance" || c.kind === "pointLineDistance") && value < 0)) {
        set({ notice: { kind: "error", text: "Wymiar musi być większy od zera." } });
        return false;
      }
      const next = cloneSketch(sketch);
      const target = next.constraints[id] as Constraint & { value: number };
      // Angles keep their direction: the user types the magnitude.
      const goal = c.kind === "angle" && c.value < 0 ? -Math.abs(value) : value;
      if (!c.driving) {
        target.value = goal;
        set({ sketch: next });
        return true;
      }
      // Walk towards the new value in steps so the shape does not flip over.
      const from = c.value;
      const steps = Math.min(20, Math.max(1, Math.ceil(Math.abs(goal - from) / Math.max(Math.abs(from) * 0.15, 1))));
      for (let i = 1; i <= steps; i++) {
        target.value = from + ((goal - from) * i) / steps;
        const r = solver.solve(next);
        if (!r.ok) {
          set({ notice: { kind: "error", text: rejection(next, r) }, conflicting: [...r.conflicting, ...r.redundant] });
          return false;
        }
        applyPoints(next, r.points);
      }
      pushHistory(sketch, next, { notice: null });
      return true;
    },

    toggleDriving() {
      const { selection, sketch } = get();
      const dims = selection.constraints.map((id) => sketch.constraints[id]).filter((c) => c && isDimensional(c));
      if (!dims.length) {
        set({ notice: { kind: "info", text: "Zaznacz wymiar, aby przełączyć go między sterującym a informacyjnym." } });
        return;
      }
      get().commit((s) => {
        for (const c of dims) {
          const t = s.constraints[c.id] as Constraint & { value: number; driving: boolean };
          t.driving = !t.driving;
        }
      });
    },

    toggleConstruction() {
      const { selection } = get();
      if (!selection.lines.length) {
        set({ notice: { kind: "info", text: "Zaznacz linie, aby zmienić je w pomocnicze (lub z powrotem w ściany)." } });
        return;
      }
      get().commit((s) => {
        for (const id of selection.lines) s.lines[id].construction = !s.lines[id].construction;
      });
    },

    mergePoints() {
      const { selection } = get();
      if (selection.points.length !== 2 || selection.lines.length) {
        set({ notice: { kind: "info", text: "Połącz punkty: zaznacz dokładnie 2 punkty." } });
        return;
      }
      const [keep, drop] = selection.points;
      const ok = get().commit((s) => {
        const a = s.points[keep];
        const b = s.points[drop];
        a.x = (a.x + b.x) / 2;
        a.y = (a.y + b.y) / 2;
        for (const l of Object.values(s.lines)) {
          if (l.p1 === drop) l.p1 = keep;
          if (l.p2 === drop) l.p2 = keep;
          if (l.p1 === l.p2) delete s.lines[l.id];
        }
        for (const c of Object.values(s.constraints)) {
          const rec = c as unknown as Record<string, unknown>;
          for (const k of ["p", "p1", "p2"]) if (rec[k] === drop) rec[k] = keep;
          if ("p1" in c && "p2" in c && c.p1 === c.p2) delete s.constraints[c.id];
        }
        delete s.points[drop];
        prune(s);
      });
      if (ok) set({ selection: { ...EMPTY_SELECTION, points: [keep] } });
    },

    deleteSelection() {
      const { selection } = get();
      const sketchPart = selection.points.length || selection.lines.length || selection.constraints.length || selection.openings.length;
      if (!sketchPart && !selection.cabinets.length) return;
      let furniture: Furniture | undefined;
      if (selection.cabinets.length) {
        furniture = structuredClone(get().furniture);
        for (const id of selection.cabinets) delete furniture.cabinets[id];
      }
      if (!sketchPart) {
        get().commitFurniture((f) => {
          for (const id of selection.cabinets) delete f.cabinets[id];
        });
        set({ selection: EMPTY_SELECTION });
        return;
      }
      const ok = get().commit((s) => {
        for (const id of selection.openings) removeOpening(s, id);
        for (const id of selection.constraints) delete s.constraints[id];
        for (const id of selection.lines) delete s.lines[id];
        for (const id of selection.points) {
          delete s.points[id];
          for (const l of Object.values(s.lines)) if (l.p1 === id || l.p2 === id) delete s.lines[l.id];
        }
        prune(s);
      }, undefined, furniture);
      if (ok) set({ selection: EMPTY_SELECTION });
    },

    undo() {
      const { past, future } = get();
      const prev = past[past.length - 1];
      if (!prev) return;
      set({ past: past.slice(0, -1), future: [snapshot(), ...future], ...prev, selection: EMPTY_SELECTION, conflicting: [], notice: null });
      analyse(prev.sketch);
    },

    redo() {
      const { past, future } = get();
      const next = future[0];
      if (!next) return;
      set({ past: [...past, snapshot()], future: future.slice(1), ...next, selection: EMPTY_SELECTION, conflicting: [], notice: null });
      analyse(next.sketch);
    },

    beginDrag() {
      set({ dragBase: get().sketch });
    },

    dragTo(targets) {
      const { solver, sketch, dragBase } = get();
      if (!solver || !dragBase) return;
      const r = solver.solve(sketch, targets);
      if (!Object.keys(r.points).length) return;
      const next = cloneSketch(sketch);
      applyPoints(next, r.points);
      set({ sketch: next });
    },

    dragDimension(id, value) {
      const { solver, sketch, dragBase } = get();
      const c = sketch.constraints[id];
      if (!solver || !dragBase || !c || !isDimensional(c)) return;
      const next = cloneSketch(sketch);
      (next.constraints[id] as Constraint & { value: number }).value = value;
      const r = solver.solve(next);
      if (!r.ok) return;
      applyPoints(next, r.points);
      set({ sketch: next });
    },

    dragMutate(mutate) {
      const { sketch, dragBase } = get();
      if (!dragBase) return;
      const next = cloneSketch(sketch);
      mutate(next);
      set({ sketch: next });
    },

    endDrag() {
      const { dragBase, sketch } = get();
      if (!dragBase) return;
      set({ dragBase: null });
      // Every drag step replaces the sketch object, so "changed" is a reference check.
      if (sketch !== dragBase) pushHistory(dragBase, sketch);
    },
  };
});
