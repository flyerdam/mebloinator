import { useEffect, useMemo, useRef, useState } from "react";
import {
  cabinetParts,
  cabinetPose,
  circle,
  DEFAULT_KITCHEN,
  faceOffset,
  footprint,
  frontExtra,
  frontLines,
  hobBurners,
  hobPlacement,
  isAppliance,
  isItem,
  isTurnable,
  isCorner,
  slatPositions,
  roundRect,
  sinkLayout,
  sinkPlacement,
  toPlan,
  wallSnapStops,
  type Cabinet,
  type KitchenSettings,
  type Part,
  type Pose,
  type WallAttachment,
} from "../model/cabinets";
import { autoCorner, cabinetTarget } from "../model/cabinetSnap";
import { materialDef } from "../model/materials";
import { openingPoints } from "../model/openings";
import { useRoomGeometry } from "../model/useRoomGeometry";
import type { OpeningGeometry } from "../model/walls";
import { EMPTY_SELECTION, type Selection } from "../sketch/actions";
import { add, cross, dist, dot, mid, norm, perp, pointInPolygon, pointSegmentDistance, scale, sub, type Vec } from "../sketch/geometry";
import { useEditor } from "../sketch/store";
import { constraintRefs, isDimensional, newId, type Constraint, type Id, type Sketch } from "../sketch/types";
import { layoutOverlay, toScreen, toWorld, type View } from "./overlay";

const COLORS = {
  free: "#1d4ed8",
  fixed: "#15803d",
  selected: "#f59e0b",
  related: "#fbbf24",
  conflict: "#dc2626",
  dimDriving: "#7c3aed",
  dimRef: "#64748b",
  guide: "#0ea5e9",
};

type Hit = { kind: "point" | "line" | "constraint" | "opening" | "cabinet"; id: Id } | null;

type Gesture =
  | { kind: "pan"; start: Vec; view: View }
  | { kind: "pinch"; mid: Vec; d: number; view: View }
  /** A finger touched down with a placing tool: it acts on lift, unless a second finger turns it into a pinch. */
  | { kind: "tap"; start: Vec; shift: boolean }
  | { kind: "press"; start: Vec; hit: Hit; shift: boolean; touch?: boolean }
  | { kind: "drag"; anchor: Vec; points: { id: Id; x: number; y: number }[] }
  | { kind: "opening"; id: Id; grab: number }
  | { kind: "cabinet"; id: Id; grab: Vec; angle: number }
  | { kind: "dimLabel"; id: Id }
  | { kind: "box"; start: Vec; now: Vec };

/** Where a new wall corner goes and what it should stay attached to. */
interface Target {
  at: Vec;
  point?: Id;
  onLine?: Id;
  midOf?: Id;
  axis?: "H" | "V";
  /** Alignment guides with existing points (drawn, no constraint). */
  guides?: Vec[];
}

/** Wall tool state: the chain's last corner (existing point or a pending target). */
type Chain = { from: Target } | null;

/** Fingers are less precise than a mouse: bigger hit and snap areas on touch screens. */
const COARSE = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
const SNAP_PX = COARSE ? 18 : 10;
const AXIS_SNAP_DEG = 4;

/** Distance along a line from its start, and the line's length and direction. */
function along(s: Sketch, lineId: Id, w: Vec) {
  const l = s.lines[lineId];
  const a = s.points[l.p1];
  const b = s.points[l.p2];
  const len = dist(a, b);
  const d = norm(sub(b, a));
  return { s: dot(sub(w, a), d), len, d, a };
}

export function SketchCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ cx: 2000, cy: 1500, zoom: 0.12, w: 800, h: 600 });
  const [hover, setHover] = useState<Hit>(null);
  const [cursor, setCursor] = useState<Vec | null>(null);
  const [box, setBox] = useState<{ a: Vec; b: Vec } | null>(null);
  const [chain, setChain] = useState<Chain>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [gapEdit, setGapEdit] = useState<{ id: Id; side: "lo" | "hi"; stop: number; value: number; at: Vec } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const spaceDown = useRef(false);

  const sketch = useEditor((s) => s.sketch);
  const selection = useEditor((s) => s.selection);
  const freePoints = useEditor((s) => s.freePoints);
  const conflicting = useEditor((s) => s.conflicting);
  const tool = useEditor((s) => s.tool);
  const mode = useEditor((s) => s.mode);
  const editing = useEditor((s) => s.editing);
  const fitRequest = useEditor((s) => s.fitRequest);
  const furniture = useEditor((s) => s.furniture);
  const placing = useEditor((s) => s.placing);
  const placeAngle = useEditor((s) => s.placeAngle);

  // Track container size.
  useEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setView((v) => ({ ...v, w: el.clientWidth, h: el.clientHeight })));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Zoom to fit when a sketch is loaded.
  useEffect(() => {
    const pts = Object.values(useEditor.getState().sketch.points);
    const el = ref.current!;
    setView((prev) => {
      const v = { ...prev, w: el.clientWidth, h: el.clientHeight };
      if (!pts.length) return { ...v, cx: 2000, cy: 1500, zoom: Math.max(0.01, Math.min(v.w / 6000, v.h / 4500)) };
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      // Leave a margin for dimensions, but never let a tiny pane produce a zero/negative zoom.
      const usableW = Math.max(v.w - 180, v.w * 0.6, 40);
      const usableH = Math.max(v.h - 180, v.h * 0.6, 40);
      const zoom = Math.min(usableW / Math.max(x1 - x0, 500), usableH / Math.max(y1 - y0, 500));
      return { ...v, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, zoom };
    });
  }, [fitRequest]);

  useEffect(() => {
    if (tool !== "wall") {
      setChain(null);
      setTyped(null);
    }
  }, [tool]);

  const room = useRoomGeometry();
  const cabinets = useMemo(() => {
    const order: Record<Cabinet["kind"], number> = { slats: 0, base: 0, free: 0, sofa: 0, table: 0, bed: 0, desk: 0, cooker: 0, tall: 1, fridge: 1, cattree: 1, wall: 2, hood: 2, tv: 3, coffee: 3, microwave: 3 };
    return Object.values(furniture.cabinets).sort((a, b) => order[a.kind] - order[b.kind]);
  }, [furniture]);
  const poses = useMemo(() => new Map(cabinets.map((c) => [c.id, cabinetPose(c, sketch, room)])), [cabinets, sketch, room]);
  const outline = (c: Cabinet) => footprint(c, poses.get(c.id)!, frontExtra(c, furniture.kitchen));
  /** Cabinets under a plan point; the selected one first so it can be dragged. */
  const cabinetsAt = (w: Vec): Id[] => {
    const ids = cabinets.filter((c) => pointInPolygon(w, outline(c))).map((c) => c.id);
    const sel = ids.find((id) => selection.cabinets.includes(id));
    return sel ? [sel, ...ids.filter((id) => id !== sel)] : ids;
  };
  /** Where a cabinet of this size goes if its centre is at `center`. */
  const targetFor = (c: Pick<Cabinet, "kind" | "width" | "depth">, center: Vec, skip: Id | null, angle: number) =>
    cabinetTarget({ width: c.width, depth: c.depth, center, angle, skip, cabinets, sketch, room, tolerance: 14 / view.zoom, turnable: isTurnable(c) });
  /** Free space on both sides of a wall-mounted cabinet, for the plan dimensions. */
  const gapMarks = (c: { width: number; depth: number }, attach: WallAttachment, skip: Id | null) => {
    const l = sketch.lines[attach.line];
    if (!l) return [];
    const a = sketch.points[l.p1];
    const d = norm(sub(sketch.points[l.p2], a));
    const n = perp(d);
    const face = faceOffset(room, l.id, attach.side, attach.offset + c.width / 2);
    const across = face + attach.side * Math.min(c.depth / 2, 250);
    const stops = wallSnapStops(cabinets, sketch, room, attach.line, attach.side, skip);
    const lo = Math.max(...stops.filter((x) => x <= attach.offset + 0.5));
    const hi = Math.min(...stops.filter((x) => x >= attach.offset + c.width - 0.5));
    const at = (sv: number) => add(add(a, scale(d, sv)), scale(n, across));
    const out: { side: "lo" | "hi"; stop: number; value: number; p: Vec; q: Vec }[] = [];
    if (Number.isFinite(lo) && attach.offset - lo > 0.5) out.push({ side: "lo", stop: lo, value: attach.offset - lo, p: at(lo), q: at(attach.offset) });
    if (Number.isFinite(hi) && hi - attach.offset - c.width > 0.5)
      out.push({ side: "hi", stop: hi, value: hi - attach.offset - c.width, p: at(attach.offset + c.width), q: at(hi) });
    return out;
  };
  const hiddenPoints = useMemo(() => openingPoints(sketch), [sketch]);
  const overlay = useMemo(() => {
    const walls = new Map<Id, { lo: number; hi: number }>();
    for (const r of room.runs) if (!walls.has(r.line)) walls.set(r.line, { lo: r.lo, hi: r.hi });
    const openingDims = new Map<Id, Id>();
    for (const o of Object.values(sketch.openings)) {
      openingDims.set(o.widthDim, o.line);
      openingDims.set(o.offsetDim, o.line);
    }
    return layoutOverlay(sketch, view, { walls, openingDims, simple: mode === "simple" });
  }, [sketch, view, room, mode]);
  const polyPath = (poly: Vec[]) =>
    poly
      .map((p, i) => {
        const q = toScreen(view, p);
        return `${i ? "L" : "M"}${q.x},${q.y}`;
      })
      .join("") + "Z";

  const local = (e: { clientX: number; clientY: number }): Vec => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const hitTest = (sp: Vec, opts: { labels?: boolean; openings?: boolean; cabinets?: boolean } = {}): Hit => {
    if (opts.labels !== false) {
      for (let i = overlay.labels.length - 1; i >= 0; i--) {
        const l = overlay.labels[i];
        if (sp.x >= l.x - 2 && sp.x <= l.x + l.w + 2 && sp.y >= l.y - 2 && sp.y <= l.y + l.h + 2) return { kind: "constraint", id: l.constraint };
      }
    }
    if (opts.openings !== false) {
      const w = toWorld(view, sp);
      for (const og of room.openings) if (pointInPolygon(w, og.footprint)) return { kind: "opening", id: og.opening.id };
    }
    let best: Hit = null;
    let bestD = SNAP_PX;
    for (const p of Object.values(sketch.points)) {
      if (hiddenPoints.has(p.id)) continue;
      const d = dist(toScreen(view, p), sp);
      if (d < bestD) [best, bestD] = [{ kind: "point", id: p.id }, d];
    }
    if (best) return best;
    // Right on a wall line the wall wins; inside a cabinet, the cabinet.
    bestD = 3;
    for (const l of Object.values(sketch.lines)) {
      const { d } = pointSegmentDistance(sp, toScreen(view, sketch.points[l.p1]), toScreen(view, sketch.points[l.p2]));
      if (d < bestD) [best, bestD] = [{ kind: "line", id: l.id }, d];
    }
    if (best) return best;
    if (opts.cabinets !== false) {
      const [cab] = cabinetsAt(toWorld(view, sp));
      if (cab) return { kind: "cabinet", id: cab };
    }
    bestD = 7;
    for (const l of Object.values(sketch.lines)) {
      const a = toScreen(view, sketch.points[l.p1]);
      const b = toScreen(view, sketch.points[l.p2]);
      const { d } = pointSegmentDistance(sp, a, b);
      if (d < bestD) [best, bestD] = [{ kind: "line", id: l.id }, d];
    }
    if (best) return best;
    // Clicking the wall body (not just its line) selects the wall too.
    const w = toWorld(view, sp);
    for (const solid of room.solids) if (pointInPolygon(w, solid.footprint)) return { kind: "line", id: solid.line };
    return null;
  };

  /** Nearest wall (or construction) line within `px` pixels of a screen point. */
  const nearestLine = (sp: Vec, px: number, wallsOnly = false): { id: Id; foot: Vec } | null => {
    let best: { id: Id; foot: Vec } | null = null;
    let bestD = px;
    for (const l of Object.values(sketch.lines)) {
      if (wallsOnly && l.construction) continue;
      const a = sketch.points[l.p1];
      const b = sketch.points[l.p2];
      const { d, t } = pointSegmentDistance(sp, toScreen(view, a), toScreen(view, b));
      if (d < bestD) {
        bestD = d;
        best = { id: l.id, foot: add(a, scale(sub(b, a), t)) };
      }
    }
    return best;
  };

  /** Wall tool: where the next corner would go, with CAD-style snapping. */
  const wallTarget = (sp: Vec): Target => {
    const hit = hitTest(sp, { labels: false, openings: false, cabinets: false });
    if (hit?.kind === "point") return { at: { ...sketch.points[hit.id] }, point: hit.id };
    // Midpoints of lines.
    for (const l of Object.values(sketch.lines)) {
      const m = mid(sketch.points[l.p1], sketch.points[l.p2]);
      if (dist(toScreen(view, m), sp) < SNAP_PX) return { at: m, midOf: l.id };
    }
    const w = toWorld(view, sp);
    let at = { x: Math.round(w.x / 10) * 10, y: Math.round(w.y / 10) * 10 };
    const from = chain?.from.at;
    let axis: "H" | "V" | undefined;
    if (from) {
      const ang = (Math.atan2(at.y - from.y, at.x - from.x) * 180) / Math.PI;
      const a = ((ang % 180) + 180) % 180;
      if (a < AXIS_SNAP_DEG || a > 180 - AXIS_SNAP_DEG) [at, axis] = [{ x: at.x, y: from.y }, "H"];
      else if (Math.abs(a - 90) < AXIS_SNAP_DEG) [at, axis] = [{ x: from.x, y: at.y }, "V"];
    }
    const near = nearestLine(axis ? toScreen(view, at) : sp, SNAP_PX);
    if (near) {
      if (axis && from) {
        // Run the axis-locked segment exactly onto the wall it touches.
        const l = sketch.lines[near.id];
        const a = sketch.points[l.p1];
        const b = sketch.points[l.p2];
        const d = axis === "H" ? { x: 1, y: 0 } : { x: 0, y: 1 };
        const e = sub(b, a);
        const den = cross(d, e);
        if (Math.abs(den) > 1e-9) {
          const t = cross(sub(a, from), e) / den;
          const hitPt = add(from, scale(d, t));
          const u = dot(sub(hitPt, a), e) / dot(e, e);
          if (u > 0 && u < 1) return { at: hitPt, onLine: near.id, axis };
        }
      } else if (!axis) return { at: near.foot, onLine: near.id };
    }
    // Inference: line up with existing corners (guides only).
    const guides: Vec[] = [];
    const sAt = toScreen(view, at);
    for (const p of Object.values(sketch.points)) {
      if (hiddenPoints.has(p.id)) continue;
      const ps = toScreen(view, p);
      if (axis !== "V" && Math.abs(ps.x - sAt.x) < 6 && !guides.some((g) => g.x === p.x)) {
        at = { ...at, x: p.x };
        guides.push(p);
      } else if (axis !== "H" && Math.abs(ps.y - sAt.y) < 6 && !guides.some((g) => g.y === p.y)) {
        at = { ...at, y: p.y };
        guides.push(p);
      }
    }
    return { at, axis, guides };
  };

  /** Create (or reuse) the sketch point for a target, adding its snap constraints. */
  const materialise = (s: Sketch, t: Target): Id => {
    if (t.point) return t.point;
    const id = newId("p");
    s.points[id] = { id, x: t.at.x, y: t.at.y };
    if (t.onLine) {
      const c = newId("c");
      s.constraints[c] = { id: c, kind: "pointOnLine", p: id, line: t.onLine };
    }
    if (t.midOf) {
      const c = newId("c");
      s.constraints[c] = { id: c, kind: "midpoint", p: id, line: t.midOf };
    }
    return id;
  };

  const placeWall = (target: Target, length?: number) => {
    if (!chain) {
      setChain({ from: target });
      return;
    }
    if (chain.from.point && chain.from.point === target.point) return;
    if (dist(chain.from.at, target.at) < 1) return;
    let endId = "";
    const ok = useEditor.getState().commit((s) => {
      const startId = materialise(s, chain.from);
      endId = materialise(s, target);
      const lineId = newId("l");
      s.lines[lineId] = { id: lineId, p1: startId, p2: endId };
      if (target.axis) {
        // Auto-constraint: the segment snapped to an axis, so keep it there.
        const id = newId("c");
        s.constraints[id] = { id, kind: target.axis === "H" ? "horizontal" : "vertical", line: lineId };
      }
      if (length !== undefined) {
        const id = newId("c");
        s.constraints[id] = { id, kind: "length", line: lineId, value: length, driving: true };
      }
    });
    if (!ok) return;
    setTyped(null);
    // Ending on an existing corner or on a wall finishes the run.
    setChain(target.point || target.onLine || target.midOf ? null : { from: { at: target.at, point: endId } });
  };

  /** Typed length: place the next corner that far along the current direction. */
  const placeTyped = (lengthText: string) => {
    const length = Number(lengthText.replace(",", "."));
    if (!chain || !cursor || !Number.isFinite(length) || length <= 0) return;
    const target = wallTarget(toScreen(view, cursor));
    const dir = dist(target.at, chain.from.at) > 1 ? norm(sub(target.at, chain.from.at)) : { x: 1, y: 0 };
    const at = add(chain.from.at, scale(dir, length));
    placeWall({ at, axis: target.axis }, length);
  };

  // Keyboard: typed lengths and Escape for the wall tool. Capture phase so it runs before
  // the app-wide shortcuts (digits and Backspace must not trigger them while typing).
  const keyState = useRef({ chain, typed, placeTyped });
  keyState.current = { chain, typed, placeTyped };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (document.querySelector(".modal-backdrop")) return;
      if (e.code === "Space") spaceDown.current = true;
      const k = keyState.current;
      if (!k.chain) return;
      const stop = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (/^[0-9]$/.test(e.key) || ((e.key === "," || e.key === ".") && k.typed !== null)) {
        stop();
        setTyped((t) => (t ?? "") + (e.key === "." ? "," : e.key));
      } else if (e.key === "Backspace" && k.typed !== null) {
        stop();
        setTyped((t) => (t && t.length > 1 ? t.slice(0, -1) : null));
      } else if (e.key === "Enter") {
        stop();
        if (k.typed) k.placeTyped(k.typed);
        else setChain(null);
      } else if (e.key === "Escape") {
        stop();
        if (k.typed !== null) setTyped(null);
        else setChain(null);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceDown.current = false;
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up);
    };
  }, []);

  /** Door/window tool: the wall under the cursor and where along it. */
  const openingTarget = (sp: Vec) => {
    let near = nearestLine(sp, 14, true);
    if (!near) {
      const w = toWorld(view, sp);
      const solid = room.solids.find((so) => pointInPolygon(w, so.footprint));
      if (solid) {
        const l = sketch.lines[solid.line];
        const { t } = pointSegmentDistance(w, sketch.points[l.p1], sketch.points[l.p2]);
        near = { id: solid.line, foot: add(sketch.points[l.p1], scale(sub(sketch.points[l.p2], sketch.points[l.p1]), t)) };
      }
    }
    if (!near) return null;
    const { s } = along(sketch, near.id, near.foot);
    return { line: near.id, center: s };
  };

  const placeOpening = (sp: Vec) => {
    const kind = tool === "door" ? "door" : "window";
    const t = openingTarget(sp);
    const st = useEditor.getState();
    if (!t) {
      st.setNotice({ kind: "info", text: `Kliknij ścianę, aby wstawić ${kind === "door" ? "drzwi" : "okno"}.` });
      return;
    }
    // Doors open into the room: the side of the line without wall body.
    const run = room.runs.find((r) => r.line === t.line);
    const swing: 1 | -1 = run && run.lo >= 0 && run.hi > 0 ? -1 : 1;
    st.addOpeningAt(kind, t.line, t.center, swing);
  };

  const placeCabinet = (sp: Vec, keep: boolean) => {
    if (!placing) return;
    const proto = placing.make(furniture.kitchen);
    const t = targetFor(proto, toWorld(view, sp), null, placeAngle);
    const corner = isCorner(proto as Cabinet) && t.attach ? autoCorner(t.attach, proto.width, sketch) : proto.corner;
    useEditor.getState().addCabinet({ ...proto, corner, place: t.place, attach: t.attach }, keep);
  };

  const selectionFor = (hit: Hit, shift: boolean): Selection => {
    if (!hit) return shift ? selection : EMPTY_SELECTION;
    const key = ({ point: "points", line: "lines", constraint: "constraints", opening: "openings", cabinet: "cabinets" } as const)[hit.kind];
    if (!shift) return { ...EMPTY_SELECTION, [key]: [hit.id] };
    const list = selection[key];
    return { ...selection, [key]: list.includes(hit.id) ? list.filter((x) => x !== hit.id) : [...list, hit.id] };
  };

  /** Fingers on the plan, for pinch zoom. */
  const touches = useRef(new Map<number, Vec>());

  /** Ends whatever the first finger was doing when a second one lands. */
  const abortGesture = () => {
    const g = gesture.current;
    const st = useEditor.getState();
    if (g?.kind === "drag" || g?.kind === "opening" || g?.kind === "dimLabel") st.endDrag();
    if (g?.kind === "cabinet") st.endFurnitureDrag();
    if (g?.kind === "box") setBox(null);
    gesture.current = null;
  };

  const pinchFrom = (): Extract<Gesture, { kind: "pinch" }> => {
    const [a, b] = [...touches.current.values()];
    return { kind: "pinch", mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d: Math.max(10, dist(a, b)), view };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const sp = local(e);
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch {
      // The pointer may already be gone (fast taps); capture is only a nicety.
    }
    if (e.pointerType === "touch") {
      touches.current.set(e.pointerId, sp);
      if (touches.current.size >= 2) {
        abortGesture();
        gesture.current = pinchFrom();
        return;
      }
      setCursor(toWorld(view, sp));
      if (tool !== "select") {
        gesture.current = { kind: "tap", start: sp, shift: false };
        return;
      }
      gesture.current = { kind: "press", start: sp, hit: hitTest(sp), shift: false, touch: true };
      return;
    }
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceDown.current)) {
      gesture.current = { kind: "pan", start: sp, view };
      return;
    }
    if (e.button !== 0) return;
    if (tool === "wall") return placeWall(wallTarget(sp));
    if (tool === "door" || tool === "window") return placeOpening(sp);
    if (tool === "cabinet") return placeCabinet(sp, e.shiftKey);
    gesture.current = { kind: "press", start: sp, hit: hitTest(sp), shift: e.shiftKey };
  };

  const startDrag = (g: Extract<Gesture, { kind: "press" }>) => {
    const st = useEditor.getState();
    const hit = g.hit;
    if (hit?.kind === "opening") {
      const o = sketch.openings[hit.id];
      const offset = sketch.constraints[o.offsetDim] as Constraint & { value: number };
      const { s } = along(sketch, o.line, toWorld(view, g.start));
      st.select({ ...EMPTY_SELECTION, openings: [hit.id] });
      st.beginDrag();
      gesture.current = { kind: "opening", id: hit.id, grab: s - offset.value };
      return;
    }
    if (hit?.kind === "cabinet") {
      const c = furniture.cabinets[hit.id];
      const pose = poses.get(hit.id)!;
      if (!selection.cabinets.includes(hit.id)) st.select({ ...EMPTY_SELECTION, cabinets: [hit.id] });
      st.beginFurnitureDrag();
      setGapEdit(null);
      gesture.current = {
        kind: "cabinet",
        id: hit.id,
        grab: sub(toPlan(pose, c.width / 2, c.depth / 2), toWorld(view, g.start)),
        angle: Math.atan2(pose.u.y, pose.u.x),
      };
      return;
    }
    if (hit?.kind === "constraint") {
      const c = sketch.constraints[hit.id];
      if (c && (c.kind === "length" || c.kind === "distance")) {
        st.select({ ...EMPTY_SELECTION, constraints: [hit.id] });
        st.beginDrag();
        gesture.current = { kind: "dimLabel", id: hit.id };
      }
      return;
    }
    if (hit) {
      // Drag the hit element (or the whole selection if it was part of it).
      let sel = selection;
      const inSel = hit.kind === "point" ? sel.points.includes(hit.id) : sel.lines.includes(hit.id);
      if (!inSel) {
        sel = selectionFor(hit, false);
        st.select(sel);
      }
      const ids = new Set<Id>(sel.points);
      for (const l of sel.lines) {
        ids.add(sketch.lines[l].p1);
        ids.add(sketch.lines[l].p2);
      }
      st.beginDrag();
      gesture.current = {
        kind: "drag",
        anchor: toWorld(view, g.start),
        points: [...ids].map((id) => ({ id, x: sketch.points[id].x, y: sketch.points[id].y })),
      };
      return;
    }
    gesture.current = { kind: "box", start: g.start, now: g.start };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const sp = local(e);
    if (e.pointerType === "touch" && touches.current.has(e.pointerId)) touches.current.set(e.pointerId, sp);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      if (touches.current.size < 2) return;
      const now = pinchFrom();
      const zoom = Math.min(5, Math.max(0.005, (g.view.zoom * now.d) / g.d));
      const w = toWorld(g.view, g.mid);
      setView({ ...g.view, zoom, cx: w.x - (now.mid.x - g.view.w / 2) / zoom, cy: w.y + (now.mid.y - g.view.h / 2) / zoom });
      return;
    }
    setCursor(toWorld(view, sp));
    if (g?.kind === "tap") return;
    if (!g) {
      setHover(tool === "select" ? hitTest(sp) : null);
      return;
    }
    const st = useEditor.getState();
    switch (g.kind) {
      case "pan":
        setView({ ...g.view, cx: g.view.cx - (sp.x - g.start.x) / g.view.zoom, cy: g.view.cy + (sp.y - g.start.y) / g.view.zoom });
        return;
      case "press":
        if (dist(sp, g.start) < (g.touch ? 8 : 4)) return;
        // A finger dragged over empty space moves the view (no selection box on touch).
        if (g.touch && !g.hit) gesture.current = { kind: "pan", start: g.start, view };
        else startDrag(g);
        return;
      case "drag": {
        const w = toWorld(view, sp);
        const dx = w.x - g.anchor.x;
        const dy = w.y - g.anchor.y;
        st.dragTo(g.points.map((p) => ({ point: p.id, x: p.x + dx, y: p.y + dy })));
        return;
      }
      case "opening": {
        const o = sketch.openings[g.id];
        if (!o) return;
        const width = dist(sketch.points[o.p1], sketch.points[o.p2]);
        const { s, len } = along(sketch, o.line, toWorld(view, sp));
        const value = Math.round(Math.max(0, Math.min(len - width, s - g.grab)) / 10) * 10;
        st.dragDimension(o.offsetDim, value);
        return;
      }
      case "cabinet": {
        const c = st.furniture.cabinets[g.id];
        if (!c) return;
        const t = targetFor(c, add(toWorld(view, sp), g.grab), g.id, g.angle);
        st.dragFurniture((f) => {
          const cab = f.cabinets[g.id];
          cab.place = t.place;
          if (t.attach) cab.attach = t.attach;
          else delete cab.attach;
          if (isCorner(cab) && t.attach) cab.corner = autoCorner(t.attach, cab.width, sketch);
        });
        return;
      }
      case "dimLabel": {
        const c = sketch.constraints[g.id];
        if (!c || (c.kind !== "length" && c.kind !== "distance")) return;
        const [pa, pb] = c.kind === "length" ? [sketch.points[sketch.lines[c.line].p1], sketch.points[sketch.lines[c.line].p2]] : [sketch.points[c.p1], sketch.points[c.p2]];
        const nW = perp(norm(sub(pb, pa)));
        const off = dot(sub(sp, toScreen(view, pa)), { x: nW.x, y: -nW.y });
        st.dragMutate((s) => {
          (s.constraints[g.id] as Constraint & { offset?: number }).offset = Math.round(off);
        });
        return;
      }
      case "box":
        g.now = sp;
        setBox({ a: g.start, b: sp });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") touches.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      // Lifting one of two fingers ends the pinch; the other one must lift too before anything else.
      if (!touches.current.size) gesture.current = null;
      return;
    }
    gesture.current = null;
    const st = useEditor.getState();
    if (!g) return;
    if (g.kind === "tap") {
      const sp = local(e);
      if (tool === "wall") placeWall(wallTarget(sp));
      else if (tool === "door" || tool === "window") placeOpening(sp);
      else if (tool === "cabinet") placeCabinet(sp, false);
      return;
    }
    if (g.kind === "press") {
      setGapEdit(null);
      // Clicking an already selected cabinet again picks the one below/above it (base vs wall).
      if (g.hit?.kind === "cabinet" && !g.shift && selection.cabinets.length === 1 && selection.cabinets[0] === g.hit.id) {
        const under = cabinetsAt(toWorld(view, g.start));
        if (under.length > 1) return st.select({ ...EMPTY_SELECTION, cabinets: [under[1]] });
      }
      st.select(selectionFor(g.hit, g.shift));
    }
    if (g.kind === "drag" || g.kind === "opening" || g.kind === "dimLabel") st.endDrag();
    if (g.kind === "cabinet") st.endFurnitureDrag();
    if (g.kind === "box") {
      setBox(null);
      const x0 = Math.min(g.start.x, g.now.x), x1 = Math.max(g.start.x, g.now.x);
      const y0 = Math.min(g.start.y, g.now.y), y1 = Math.max(g.start.y, g.now.y);
      const inside = (id: Id) => {
        const p = toScreen(view, sketch.points[id]);
        return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
      };
      const points = Object.keys(sketch.points).filter((id) => !hiddenPoints.has(id) && inside(id));
      const lines = Object.values(sketch.lines).filter((l) => inside(l.p1) && inside(l.p2)).map((l) => l.id);
      const inBox = (w: Vec) => {
        const p = toScreen(view, w);
        return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
      };
      const cabs = cabinets.filter((c) => outline(c).every(inBox)).map((c) => c.id);
      const base = e.shiftKey ? selection : EMPTY_SELECTION;
      st.select({
        ...base,
        points: [...new Set([...base.points, ...points])],
        lines: [...new Set([...base.lines, ...lines])],
        cabinets: [...new Set([...base.cabinets, ...cabs])],
      });
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool !== "select") return;
    const hit = hitTest(local(e));
    const st = useEditor.getState();
    if (hit?.kind === "constraint") {
      const c = sketch.constraints[hit.id];
      if (c && isDimensional(c)) st.setEditing(c.id);
    } else if (hit?.kind === "line") {
      // Double-click a wall to type its length.
      const existing = Object.values(sketch.constraints).find((c) => c.kind === "length" && c.line === hit.id);
      if (existing) st.setEditing(existing.id);
      else {
        st.select({ ...EMPTY_SELECTION, lines: [hit.id] });
        st.applyTool("dimension");
      }
    } else if (hit?.kind === "opening") {
      st.setEditing(sketch.openings[hit.id].widthDim);
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    const sp = local(e);
    const before = toWorld(view, sp);
    const zoom = Math.min(5, Math.max(0.005, view.zoom * Math.pow(1.0015, -e.deltaY)));
    const v2 = { ...view, zoom };
    const after = toWorld(v2, sp);
    setView({ ...v2, cx: view.cx + before.x - after.x, cy: view.cy + before.y - after.y });
  };

  // ---- colours ----
  const related = useMemo(() => {
    const ids = new Set<Id>();
    const consider = [...selection.constraints, ...(hover?.kind === "constraint" ? [hover.id] : [])];
    for (const cid of consider) {
      const c = sketch.constraints[cid];
      if (!c) continue;
      const r = constraintRefs(c);
      r.points.forEach((p) => ids.add(p));
      r.lines.forEach((l) => ids.add(l));
    }
    return ids;
  }, [selection.constraints, hover, sketch]);

  const pointColor = (id: Id) =>
    selection.points.includes(id) ? COLORS.selected : related.has(id) ? COLORS.related : freePoints.has(id) ? COLORS.free : COLORS.fixed;
  const lineColor = (id: Id) => {
    const l = sketch.lines[id];
    if (selection.lines.includes(id)) return COLORS.selected;
    if (related.has(id)) return COLORS.related;
    return freePoints.has(l.p1) || freePoints.has(l.p2) ? COLORS.free : COLORS.fixed;
  };
  const constraintColor = (id: Id, dimension: boolean, driving: boolean) =>
    conflicting.includes(id)
      ? COLORS.conflict
      : selection.constraints.includes(id)
        ? COLORS.selected
        : dimension
          ? driving
            ? COLORS.dimDriving
            : COLORS.dimRef
          : "#334155";

  // ---- grid ----
  const grid = useMemo(() => {
    const steps = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
    const minor = steps.find((s) => s * view.zoom >= 12) ?? 10000;
    const major = steps.find((s) => s >= minor * 5 && s * view.zoom >= 60) ?? minor * 10;
    const tl = toWorld(view, { x: 0, y: 0 });
    const br = toWorld(view, { x: view.w, y: view.h });
    const mk = (step: number) => {
      let d = "";
      for (let x = Math.ceil(tl.x / step) * step; x <= br.x; x += step) d += `M${toScreen(view, { x, y: 0 }).x},0V${view.h}`;
      for (let y = Math.ceil(br.y / step) * step; y <= tl.y; y += step) d += `M0,${toScreen(view, { x: 0, y }).y}H${view.w}`;
      return d;
    };
    return { minor: mk(minor), major: mk(major), majorStep: major };
  }, [view]);

  const origin = toScreen(view, { x: 0, y: 0 });

  // ---- tool previews ----
  let preview: React.ReactNode = null;
  if (tool === "wall" && cursor) {
    const target = wallTarget(toScreen(view, cursor));
    const t = toScreen(view, target.at);
    const marker = target.point ? (
      <circle cx={t.x} cy={t.y} r={9} fill="none" stroke={COLORS.selected} strokeWidth={2} />
    ) : target.midOf ? (
      <path d={`M${t.x},${t.y - 9}L${t.x + 9},${t.y + 7}L${t.x - 9},${t.y + 7}Z`} fill="none" stroke={COLORS.selected} strokeWidth={2} />
    ) : target.onLine ? (
      <path d={`M${t.x - 7},${t.y - 7}L${t.x + 7},${t.y + 7}M${t.x + 7},${t.y - 7}L${t.x - 7},${t.y + 7}`} stroke={COLORS.selected} strokeWidth={2} />
    ) : (
      <circle cx={t.x} cy={t.y} r={4} fill={COLORS.selected} />
    );
    const guides = (target.guides ?? []).map((g, i) => {
      const gs = toScreen(view, g);
      return <line key={i} x1={gs.x} y1={gs.y} x2={t.x} y2={t.y} stroke={COLORS.guide} strokeDasharray="3 4" />;
    });
    const snapName = target.point ? "punkt" : target.midOf ? "środek" : target.onLine ? "na ścianie" : "";
    if (chain) {
      const f = toScreen(view, chain.from.at);
      const length = dist(chain.from.at, target.at);
      const label =
        typed !== null
          ? `Długość: ${typed}▌ mm (Enter)`
          : `${Math.round(length)} mm${target.axis ? ` · ${target.axis === "H" ? "pozioma" : "pionowa"}` : ""}${snapName ? ` · ${snapName}` : ""}`;
      preview = (
        <g pointerEvents="none">
          {guides}
          <line x1={f.x} y1={f.y} x2={t.x} y2={t.y} stroke={COLORS.selected} strokeWidth={3} strokeDasharray="8 5" />
          <text x={(f.x + t.x) / 2 + 8} y={(f.y + t.y) / 2 - 8} className="preview-text">
            {label}
          </text>
          {marker}
        </g>
      );
    } else
      preview = (
        <g pointerEvents="none">
          {guides}
          {marker}
          {snapName && (
            <text x={t.x + 12} y={t.y - 10} className="preview-text">
              {snapName}
            </text>
          )}
        </g>
      );
  }
  if ((tool === "door" || tool === "window") && cursor) {
    const t = openingTarget(toScreen(view, cursor));
    if (t) {
      const { len, d, a } = along(sketch, t.line, cursor);
      const width = Math.min(tool === "door" ? 900 : 1200, Math.max(len - 100, 300));
      const s0 = Math.max(0, Math.min(len - width, t.center - width / 2));
      const p = toScreen(view, add(a, scale(d, s0)));
      const q = toScreen(view, add(a, scale(d, s0 + width)));
      preview = (
        <g pointerEvents="none">
          <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={COLORS.selected} strokeWidth={8} strokeOpacity={0.6} strokeLinecap="butt" />
          <text x={(p.x + q.x) / 2 + 10} y={(p.y + q.y) / 2 - 10} className="preview-text">
            {tool === "door" ? "Drzwi" : "Okno"} {width} mm
          </text>
        </g>
      );
    }
  }

  if (tool === "cabinet" && cursor && placing) {
    const proto = placing.make(furniture.kitchen);
    const t = targetFor(proto, cursor, null, placeAngle);
    const ghost: Cabinet = { ...proto, id: "ghost", place: t.place, attach: t.attach };
    if (isCorner(ghost) && t.attach) ghost.corner = autoCorner(t.attach, ghost.width, sketch);
    const pose = cabinetPose(ghost, sketch, room);
    preview = (
      <g pointerEvents="none" opacity={0.75}>
        <CabinetPlan c={ghost} pose={pose} k={furniture.kitchen} view={view} selected hovered={false} />
        {t.attach && <GapMarks marks={gapMarks(ghost, t.attach, null)} view={view} />}
      </g>
    );
  }
  const selCab = selection.cabinets.length === 1 ? furniture.cabinets[selection.cabinets[0]] : undefined;
  const selGaps = selCab?.attach && tool === "select" ? gapMarks(selCab, selCab.attach, selCab.id) : [];

  const editingLabel = editing ? overlay.labels.find((l) => l.constraint === editing) : undefined;
  const info =
    tool === "wall"
      ? chain
        ? "Klikaj narożniki lub wpisz długość cyframi + Enter · Esc kończy · klik w punkt/ścianę zamyka"
        : "Kliknij początek ściany (przyciąga do punktów, środków i ścian)"
      : tool === "door" || tool === "window"
        ? "Kliknij ścianę, aby wstawić · Esc anuluje"
        : tool === "cabinet"
          ? `${placing?.name ?? "Szafka"}: kliknij, aby wstawić (przy ścianie przyciąga) · R obraca · Shift+klik wstawia kolejną · Esc kończy`
          : selCab
            ? "Przeciągnij szafkę wzdłuż ściany · kliknij wymiar odstępu, aby go wpisać · Ctrl+D powiela · Del usuwa"
            : "";

  return (
    <div
      ref={ref}
      className={`canvas tool-${tool}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={(e) => {
        touches.current.delete(e.pointerId);
        if (!touches.current.size) abortGesture();
      }}
      onPointerLeave={() => setCursor(null)}
      onDoubleClick={onDoubleClick}
      onWheel={onWheel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg width={view.w} height={view.h}>
        <path d={grid.minor} stroke="#eef2f7" strokeWidth={1} />
        <path d={grid.major} stroke="#dbe3ee" strokeWidth={1} />
        <line x1={0} y1={origin.y} x2={view.w} y2={origin.y} stroke="#ef4444" strokeOpacity={0.45} />
        <line x1={origin.x} y1={0} x2={origin.x} y2={view.h} stroke="#22c55e" strokeOpacity={0.55} />

        {room.floors.map((f, i) => (
          <path key={`floor-${i}`} d={polyPath(f)} fill="#fbf7f0" />
        ))}
        {room.solids.map((w) => (
          <path
            key={`wall-${w.key}`}
            d={polyPath(w.footprint)}
            fill={selection.lines.includes(w.line) ? "#fde7b0" : w.kind === "exterior" ? "#cfd6df" : "#dfe4ea"}
            stroke="#8a96a6"
            strokeWidth={1}
            strokeLinejoin="round"
          />
        ))}
        {room.openings.map((og) => (
          <OpeningSymbol
            key={og.opening.id}
            og={og}
            view={view}
            selected={selection.openings.includes(og.opening.id)}
            hovered={hover?.kind === "opening" && hover.id === og.opening.id}
          />
        ))}

        {cabinets.map((c) => (
          <CabinetPlan
            key={c.id}
            c={c}
            pose={poses.get(c.id)!}
            k={furniture.kitchen}
            view={view}
            selected={selection.cabinets.includes(c.id)}
            hovered={hover?.kind === "cabinet" && hover.id === c.id}
          />
        ))}
        {selCab && (
          <GapMarks
            marks={selGaps}
            view={view}
            onEdit={(m, at) => setGapEdit({ id: selCab.id, side: m.side, stop: m.stop, value: m.value, at })}
          />
        )}

        {Object.values(sketch.lines).map((l) => {
          const a = toScreen(view, sketch.points[l.p1]);
          const b = toScreen(view, sketch.points[l.p2]);
          const hovered = hover?.kind === "line" && hover.id === l.id;
          return (
            <line
              key={l.id}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={lineColor(l.id)}
              strokeWidth={l.construction ? 1.5 : hovered ? 4 : 2}
              strokeDasharray={l.construction ? "10 6" : undefined}
              strokeLinecap="round"
              strokeOpacity={l.construction ? 1 : 0.85}
            />
          );
        })}

        {overlay.strokes.map((s, i) => (
          <path
            key={`${s.constraint}-${i}`}
            d={s.d}
            fill="none"
            stroke={constraintColor(s.constraint, true, (sketch.constraints[s.constraint] as { driving?: boolean })?.driving !== false)}
            strokeWidth={1.2}
            strokeDasharray={s.dashed ? "4 4" : undefined}
          />
        ))}

        {Object.values(sketch.points).map((p) => {
          if (hiddenPoints.has(p.id)) return null;
          const s = toScreen(view, p);
          const hovered = hover?.kind === "point" && hover.id === p.id;
          return <circle key={p.id} cx={s.x} cy={s.y} r={hovered ? 7 : 5} fill="#fff" stroke={pointColor(p.id)} strokeWidth={2.5} />;
        })}

        {overlay.labels.map((l, i) => {
          if (l.constraint === editing) return null;
          const color = constraintColor(l.constraint, l.dimension, l.driving);
          const hovered = hover?.kind === "constraint" && hover.id === l.constraint;
          return (
            <g key={`${l.constraint}-${i}`}>
              <rect x={l.x} y={l.y} width={l.w} height={l.h} rx={4} fill={hovered ? "#fef3c7" : "#fff"} stroke={color} strokeWidth={hovered ? 2 : 1.2} />
              <text x={l.x + l.w / 2} y={l.y + l.h / 2 + 4} textAnchor="middle" fill={color} className="label-text">
                {l.text}
              </text>
            </g>
          );
        })}

        {preview}
        {box && (
          <rect
            x={Math.min(box.a.x, box.b.x)}
            y={Math.min(box.a.y, box.b.y)}
            width={Math.abs(box.b.x - box.a.x)}
            height={Math.abs(box.b.y - box.a.y)}
            fill="rgba(245,158,11,0.08)"
            stroke={COLORS.selected}
            strokeDasharray="4 3"
          />
        )}
      </svg>

      {gapEdit && selCab?.id === gapEdit.id && (
        <GapInput
          key={`${gapEdit.id}-${gapEdit.side}`}
          value={gapEdit.value}
          x={gapEdit.at.x}
          y={gapEdit.at.y}
          onDone={(v) => {
            setGapEdit(null);
            if (v === null || v < 0) return;
            useEditor.getState().updateCabinet(gapEdit.id, (c) => {
              if (!c.attach) return;
              c.attach.offset = gapEdit.side === "lo" ? gapEdit.stop + v : gapEdit.stop - v - c.width;
            });
          }}
        />
      )}
      {editingLabel && <DimensionInput key={editing!} id={editing!} x={editingLabel.x + editingLabel.w / 2} y={editingLabel.y + editingLabel.h / 2} />}

      <div className="canvas-info">
        {cursor ? `X ${Math.round(cursor.x)}  Y ${Math.round(cursor.y)} mm` : ""}
        <span> · siatka {grid.majorStep} mm</span>
        {info && <span> · {info}</span>}
      </div>
    </div>
  );
}

/** Plan symbol of a door (leaf + swing arc) or window (frame lines). */
function OpeningSymbol({ og, view, selected, hovered }: { og: OpeningGeometry; view: View; selected: boolean; hovered: boolean }) {
  const S = (p: Vec) => toScreen(view, p);
  const { opening: o, a, b, normal, lo, hi } = og;
  const stroke = selected ? "#d97706" : "#334155";
  const fill = selected ? "#fef3c7" : hovered ? "#fffbeb" : "#ffffff";
  const path = og.footprint.map((p, i) => `${i ? "L" : "M"}${S(p).x},${S(p).y}`).join("") + "Z";
  const at = (base: Vec, off: number) => S(add(base, scale(normal, off)));
  const jambs = [
    [at(a, lo), at(a, hi)],
    [at(b, lo), at(b, hi)],
  ];
  const parts: React.ReactNode[] = [];
  if (o.kind === "window") {
    const t = hi - lo;
    for (const f of [0.38, 0.62]) {
      const p = at(a, lo + t * f);
      const q = at(b, lo + t * f);
      parts.push(<line key={f} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={stroke} strokeWidth={1.2} />);
    }
  } else {
    const swing = o.swing ?? 1;
    const face = swing > 0 ? hi : lo;
    const width = dist(a, b);
    // a/b are ordered along the wall; the hinge sits at o.p1 or o.p2, which may be either.
    const hingeAtA = (o.hinge ?? "p1") === "p1";
    const hingeBase = hingeAtA ? a : b;
    const otherBase = hingeAtA ? b : a;
    const hinge = add(hingeBase, scale(normal, face));
    const leafEnd = add(hinge, scale(normal, swing * width));
    const other = add(otherBase, scale(normal, face));
    const h = S(hinge);
    const le = S(leafEnd);
    const ot = S(other);
    const r = width * view.zoom;
    const sweep = cross(sub(le, h), sub(ot, h)) > 0 ? 1 : 0;
    parts.push(<line key="leaf" x1={h.x} y1={h.y} x2={le.x} y2={le.y} stroke={stroke} strokeWidth={1.8} />);
    parts.push(<path key="arc" d={`M${le.x},${le.y}A${r},${r} 0 0 ${sweep} ${ot.x},${ot.y}`} fill="none" stroke={stroke} strokeWidth={1} strokeDasharray="4 3" />);
  }
  return (
    <g>
      <path d={path} fill={fill} stroke="none" />
      {jambs.map(([p, q], i) => (
        <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#8a96a6" strokeWidth={1} />
      ))}
      {parts}
    </g>
  );
}

function DimensionInput({ id, x, y }: { id: Id; x: number; y: number }) {
  const c = useEditor((s) => s.sketch.constraints[id]);
  const initial = c && isDimensional(c) ? String(Math.round(Math.abs(c.value) * 10) / 10) : "";
  const [text, setText] = useState(initial.replace(".", ","));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  if (!c || !isDimensional(c)) return null;
  const unit = c.kind === "angle" ? "°" : "mm";
  const submit = () => {
    const v = Number(text.replace(",", ".").trim());
    const st = useEditor.getState();
    if (!Number.isFinite(v)) {
      st.setNotice({ kind: "error", text: "Wpisz liczbę." });
      return;
    }
    const value = c.kind === "coordX" || c.kind === "coordY" || c.kind === "angle" ? v : Math.abs(v);
    if (st.setDimensionValue(id, value)) st.setEditing(null);
  };
  return (
    <div className="dim-input" style={{ left: x, top: y }} onPointerDown={(e) => e.stopPropagation()}>
      <input
        ref={input}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") submit();
          if (e.key === "Escape") useEditor.getState().setEditing(null);
        }}
        onBlur={() => useEditor.getState().setEditing(null)}
      />
      <span>{unit}</span>
    </div>
  );
}

/** Sofas, tables, cat trees, coffee machines: their parts seen from above, lowest first, in their colours. */
function ItemPlan({ c, pose, view, selected, hovered }: { c: Cabinet; pose: Pose; view: View; selected: boolean; hovered: boolean }) {
  const parts = useMemo(() => cabinetParts(c, DEFAULT_KITCHEN).sort((a, b) => a.z + a.h - (b.z + b.h)), [c]);
  const S = (x: number, y: number) => toScreen(view, toPlan(pose, x, y));
  const path = (poly: Vec[]) => poly.map((p, i) => { const q = S(p.x, p.y); return `${i ? "L" : "M"}${q.x},${q.y}`; }).join("") + "Z";
  const outline = (p: Part): Vec[] =>
    p.poly ?? [
      { x: p.x, y: p.y },
      { x: p.x + p.w, y: p.y },
      { x: p.x + p.w, y: p.y + p.d },
      { x: p.x, y: p.y + p.d },
    ];
  const stroke = selected ? "#d97706" : hovered ? "#b45309" : "#57534e";
  const colour = (p: Part) =>
    p.finish === "clear" ? "#dbeafe" : p.finish === "glass" ? "#1f2937" : p.finish === "mark" ? "#9ca3af" : p.finish === "iron" ? "#26272a" : materialDef(p.finish ?? c.item?.finish).base;
  return (
    <g>
      <path d={footprint(c, pose).map((p, i) => { const q = toScreen(view, p); return `${i ? "L" : "M"}${q.x},${q.y}`; }).join("") + "Z"} fill={selected ? "rgba(253,230,138,0.35)" : "rgba(255,255,255,0.25)"} stroke={stroke} strokeWidth={selected ? 2 : 0.8} strokeDasharray={c.kind === "coffee" || c.kind === "microwave" || c.kind === "tv" ? "4 3" : undefined} />
      {parts.map((p, i) => (
        <path key={i} d={path(outline(p))} fill={colour(p)} fillOpacity={p.finish === "clear" ? 0.5 : 0.92} stroke={stroke} strokeOpacity={0.55} strokeWidth={0.6} />
      ))}
    </g>
  );
}

/** Plan symbol of a cabinet: worktop/front outline; tall units crossed, wall units dashed. */
function CabinetPlan({ c, pose, k, view, selected, hovered }: { c: Cabinet; pose: Pose; k: KitchenSettings; view: View; selected: boolean; hovered: boolean }) {
  if (isItem(c)) return <ItemPlan c={c} pose={pose} view={view} selected={selected} hovered={hovered} />;
  const S = (p: Vec) => toScreen(view, p);
  const path = (poly: Vec[]) => poly.map((p, i) => `${i ? "L" : "M"}${S(p).x},${S(p).y}`).join("") + "Z";
  const ft = frontExtra(c, k);
  const body = footprint(c, pose);
  const outer = c.kind === "base" && c.worktop ? footprint(c, pose, ft + k.worktopOverhang) : footprint(c, pose, ft);
  const appliance = isAppliance(c);
  // Things hanging above the worktop are drawn dashed.
  const high = c.kind === "wall" || c.kind === "hood";
  const stroke = selected ? "#d97706" : hovered ? "#b45309" : high ? "#64748b" : appliance ? "#475569" : "#7c6a55";
  const fill = c.kind === "slats"
    ? selected
      ? "rgba(253,230,138,0.35)"
      : "transparent"
    : c.kind === "hood"
      ? selected
        ? "rgba(253,230,138,0.45)"
        : "rgba(203,213,225,0.35)"
      : appliance
    ? selected
      ? "#fde68a"
      : "#e5e7eb"
    : c.kind === "wall"
      ? selected
        ? "rgba(253,230,138,0.45)"
        : "rgba(226,232,240,0.35)"
      : c.kind === "tall"
        ? selected
          ? "#fde68a"
          : "#e2d5bf"
        : selected
          ? "#fef3c7"
          : "#f1e9dc";
  const fronts = frontLines(c, k).map(([a, b]) => [S(toPlan(pose, a.x, a.y)), S(toPlan(pose, b.x, b.y))]);
  const centre = S({ x: body.reduce((a, p) => a + p.x, 0) / body.length, y: body.reduce((a, p) => a + p.y, 0) / body.length });
  const big = c.width * view.zoom > 26 && c.depth * view.zoom > 18;
  const hob = hobPlacement(c, k);
  const sink = sinkPlacement(c, k);
  const sinkLay = sink && sinkLayout(sink);
  const local = (p: Vec) => S(toPlan(pose, p.x, p.y));
  const localPath = (poly: Vec[]) => poly.map((p, i) => `${i ? "L" : "M"}${local(p).x},${local(p).y}`).join("") + "Z";
  const label = appliance ? ({ fridge: "LOD", cooker: "KUCH", hood: "OKAP" } as Record<string, string>)[c.kind] : c.kind === "slats" ? "" : isCorner(c) ? `${Math.round(c.width / 10)}×${Math.round((c.width2 ?? c.width) / 10)}` : String(Math.round(c.width / 10));
  return (
    <g>
      <path d={path(outer)} fill={fill} stroke={stroke} strokeWidth={selected ? 2 : c.kind === "slats" ? 0.6 : 1.2} strokeDasharray={high || c.kind === "slats" ? "6 4" : undefined} />
      {c.kind === "slats" &&
        slatPositions(c).map((x, i) => {
          const sw = Math.min(c.slats?.width ?? 40, c.width);
          const y0 = c.slats?.backing ? 10 : 0;
          return (
            <path
              key={i}
              d={localPath([
                { x, y: y0 },
                { x: x + sw, y: y0 },
                { x: x + sw, y: c.depth },
                { x, y: c.depth },
              ])}
              fill={selected ? "#fbbf24" : "#a16207"}
              fillOpacity={0.75}
              stroke="none"
            />
          );
        })}
      {c.kind === "slats" && c.slats?.backing && (
        <path d={localPath([{ x: 0, y: 0 }, { x: c.width, y: 0 }, { x: c.width, y: 10 }, { x: 0, y: 10 }])} fill="#334155" stroke="none" />
      )}
      {!high && c.kind !== "slats" && <path d={path(body)} fill="none" stroke={stroke} strokeOpacity={0.45} strokeWidth={0.8} />}
      {(c.kind === "tall" || c.kind === "fridge") && !isCorner(c) && (
        <path d={`M${S(body[0]).x},${S(body[0]).y}L${S(body[2]).x},${S(body[2]).y}M${S(body[1]).x},${S(body[1]).y}L${S(body[3]).x},${S(body[3]).y}`} stroke={stroke} strokeOpacity={0.5} strokeWidth={0.8} />
      )}
      {hob && (
        <g>
          <path
            d={localPath([
              { x: hob.cx - hob.w / 2, y: hob.cy - hob.d / 2 },
              { x: hob.cx + hob.w / 2, y: hob.cy - hob.d / 2 },
              { x: hob.cx + hob.w / 2, y: hob.cy + hob.d / 2 },
              { x: hob.cx - hob.w / 2, y: hob.cy + hob.d / 2 },
            ])}
            fill={hob.type === "gas" ? "#d1d5db" : "#334155"}
            fillOpacity={0.85}
            stroke={stroke}
            strokeWidth={0.8}
          />
          {hobBurners(hob.w, hob.d).map((b, i) => (
            <path key={i} d={localPath(circle(hob.cx + b.x, hob.cy + b.y, b.r, 20))} fill="none" stroke={hob.type === "gas" ? "#1f2937" : "#cbd5e1"} strokeWidth={1} />
          ))}
        </g>
      )}
      {sink && sinkLay && (
        <g>
          <path d={localPath(roundRect(sinkLay.rim, 20))} fill={sink.finish === "steel" ? "#e5e7eb" : "#9ca3af"} stroke={stroke} strokeWidth={0.8} />
          {sinkLay.bowls.map((b, i) => (
            <path key={i} d={localPath(roundRect(b, 20))} fill={sink.finish === "steel" ? "#cbd5e1" : "#6b7280"} stroke={stroke} strokeWidth={0.8} />
          ))}
          {sinkLay.drains.map((d, i) => (
            <path key={i} d={localPath(circle(d.x, d.y, 30, 12))} fill="none" stroke={stroke} strokeWidth={0.8} />
          ))}
          {sinkLay.drainer && (
            <path
              d={Array.from({ length: Math.max(1, Math.floor((sinkLay.drainer.y1 - sinkLay.drainer.y0 - 40) / 40)) }, (_, i) => {
                const y = sinkLay.drainer!.y0 + 30 + i * 40;
                const a = local({ x: sinkLay.drainer!.x0 + 20, y });
                const b = local({ x: sinkLay.drainer!.x1 - 20, y });
                return `M${a.x},${a.y}L${b.x},${b.y}`;
              }).join("")}
              stroke={stroke}
              strokeOpacity={0.6}
              strokeWidth={0.8}
            />
          )}
          <path d={localPath(circle(sinkLay.tap.x, sinkLay.tap.y, 22, 12))} fill={stroke} />
        </g>
      )}
      {fronts.map(([a, b], i) => (
        <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={2.2} strokeDasharray={high ? "6 4" : undefined} />
      ))}
      {big && !hob && !sink && (
        <text x={centre.x} y={centre.y + 4} textAnchor="middle" className="cabinet-text" fill={stroke}>
          {label}
        </text>
      )}
    </g>
  );
}

type GapMark = { side: "lo" | "hi"; stop: number; value: number; p: Vec; q: Vec };

/** Distances from a wall-mounted cabinet to its neighbours / the wall ends. */
function GapMarks({ marks, view, onEdit }: { marks: GapMark[]; view: View; onEdit?: (m: GapMark, at: Vec) => void }) {
  return (
    <g>
      {marks.map((m) => {
        const p = toScreen(view, m.p);
        const q = toScreen(view, m.q);
        const mx = (p.x + q.x) / 2;
        const my = (p.y + q.y) / 2;
        const text = String(Math.round(m.value));
        const w = text.length * 7 + 10;
        return (
          <g key={m.side}>
            <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#0891b2" strokeWidth={1.2} />
            <circle cx={p.x} cy={p.y} r={2.5} fill="#0891b2" />
            <circle cx={q.x} cy={q.y} r={2.5} fill="#0891b2" />
            <g
              className={onEdit ? "gap-label" : undefined}
              // Open on click (not pointerdown): the browser moves focus on mousedown and would close the input.
              onPointerDown={(e) => onEdit && e.stopPropagation()}
              onClick={(e) => {
                if (!onEdit) return;
                e.stopPropagation();
                onEdit(m, { x: mx, y: my });
              }}
            >
              <rect x={mx - w / 2} y={my - 9} width={w} height={18} rx={4} fill="#ecfeff" stroke="#0891b2" />
              <text x={mx} y={my + 4} textAnchor="middle" className="label-text" fill="#0e7490">
                {text}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
}

function GapInput({ value, x, y, onDone }: { value: number; x: number; y: number; onDone: (v: number | null) => void }) {
  const [text, setText] = useState(String(Math.round(value)));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  return (
    <div className="dim-input" style={{ left: x, top: y }} onPointerDown={(e) => e.stopPropagation()}>
      <input
        ref={input}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            const v = Number(text.replace(",", ".").trim());
            onDone(Number.isFinite(v) ? v : null);
          }
          if (e.key === "Escape") onDone(null);
        }}
        onBlur={() => onDone(null)}
      />
      <span>mm</span>
    </div>
  );
}
