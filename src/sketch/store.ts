// Editor state: the sketch, undo/redo, selection and solver feedback.
import { create } from "zustand";
import { DEFAULT_ROOM_SETTINGS, newProject, type Project, type RoomSettings } from "../model/project";
import { CONSTRAINT_LABELS, CONSTRAINT_TOOLS, EMPTY_SELECTION, type ConstraintSpec, type Selection } from "./actions";
import type { DragTarget, SketchSolver, SolveResult } from "./solver";
import { cloneSketch, constraintRefs, emptySketch, isDimensional, newId, type Constraint, type Id, type Sketch } from "./types";

export type Tool = "select" | "wall";

/** One undo step: everything the user can change in the room. */
interface Snapshot {
  sketch: Sketch;
  settings: RoomSettings;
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
  past: Snapshot[];
  future: Snapshot[];
  selection: Selection;
  tool: Tool;
  dof: number;
  freePoints: Set<Id>;
  /** Constraints to flash red after a rejected change. */
  conflicting: Id[];
  notice: Notice | null;
  /** Dimension whose value is being typed in. */
  editing: Id | null;
  dragBase: Sketch | null;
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
  select(sel: Selection): void;
  setNotice(n: Notice | null): void;
  setEditing(id: Id | null): void;

  /** Apply a change, solve, and keep it only if the sketch stays consistent. */
  commit(mutate: (s: Sketch) => void, okText?: string): boolean;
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

/** Remove constraints that point at missing elements, then points no line uses. */
function prune(s: Sketch, keepPoints: Set<Id> = new Set()) {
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

export const useEditor = create<EditorState>((set, get) => {
  /** Recompute DOF and per-point freedom for the current sketch. */
  const analyse = (s: Sketch) => {
    const solver = get().solver;
    if (!solver) return;
    const r = solver.solve(s);
    set({ dof: r.dof, freePoints: solver.freePoints(s, r.dof) });
  };

  const snapshot = (): Snapshot => ({ sketch: get().sketch, settings: get().settings });

  const pushHistory = (prev: Sketch, next: Sketch, extra: Partial<EditorState> = {}) => {
    const entry: Snapshot = { sketch: prev, settings: get().settings };
    set((st) => ({ past: [...st.past.slice(-199), entry], future: [], sketch: next, conflicting: [], ...extra }));
    analyse(next);
  };

  return {
    solver: null,
    projectName: "Nowy projekt",
    sketch: emptySketch(),
    settings: { ...DEFAULT_ROOM_SETTINGS },
    past: [],
    future: [],
    selection: EMPTY_SELECTION,
    tool: "select",
    dof: 0,
    freePoints: new Set(),
    conflicting: [],
    notice: null,
    editing: null,
    dragBase: null,
    fitRequest: 0,

    setSolver(solver) {
      set({ solver });
      analyse(get().sketch);
    },

    loadProject(p) {
      const { solver } = get();
      const next = cloneSketch(p.room.sketch);
      if (solver) {
        const r = solver.solve(next);
        if (r.ok) applyPoints(next, r.points);
      }
      set({
        projectName: p.name,
        sketch: next,
        settings: { ...p.room.settings },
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
      const { projectName, sketch, settings } = get();
      const p = newProject(projectName, sketch);
      p.room.settings = { ...settings };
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
      set({ tool, selection: EMPTY_SELECTION });
    },
    select(selection) {
      set({ selection, conflicting: [] });
    },
    setNotice(notice) {
      set({ notice });
    },
    setEditing(editing) {
      set({ editing });
    },

    commit(mutate, okText) {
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
      pushHistory(sketch, next, { notice: okText ? { kind: "info", text: okText } : null });
      return true;
    },

    applyTool(key) {
      const tool = CONSTRAINT_TOOLS.find((t) => t.key === key);
      const { sketch, selection } = get();
      if (!tool) return;
      const specs = tool.build(sketch, selection);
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
      if (c.kind !== "angle" && c.kind !== "coordX" && c.kind !== "coordY" && value <= 0) {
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
      if (!selection.points.length && !selection.lines.length && !selection.constraints.length) return;
      const ok = get().commit((s) => {
        for (const id of selection.constraints) delete s.constraints[id];
        for (const id of selection.lines) delete s.lines[id];
        for (const id of selection.points) {
          delete s.points[id];
          for (const l of Object.values(s.lines)) if (l.p1 === id || l.p2 === id) delete s.lines[l.id];
        }
        prune(s);
      });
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

    endDrag() {
      const { dragBase, sketch } = get();
      if (!dragBase) return;
      set({ dragBase: null });
      const moved = Object.values(sketch.points).some((p) => {
        const q = dragBase.points[p.id];
        return !q || Math.hypot(q.x - p.x, q.y - p.y) > 0.01;
      });
      if (moved) pushHistory(dragBase, sketch);
    },
  };
});
