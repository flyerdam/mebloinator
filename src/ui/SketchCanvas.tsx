import { useEffect, useMemo, useRef, useState } from "react";
import { EMPTY_SELECTION, type Selection } from "../sketch/actions";
import { dist, pointSegmentDistance, type Vec } from "../sketch/geometry";
import { useEditor } from "../sketch/store";
import { useRoomGeometry } from "../model/useRoomGeometry";
import { constraintRefs, isDimensional, newId, type Id } from "../sketch/types";
import { layoutOverlay, toScreen, toWorld, type View } from "./overlay";

const COLORS = {
  free: "#1d4ed8",
  fixed: "#15803d",
  selected: "#f59e0b",
  related: "#fbbf24",
  conflict: "#dc2626",
  dimDriving: "#7c3aed",
  dimRef: "#64748b",
};

type Hit = { kind: "point" | "line" | "constraint"; id: Id } | null;

type Gesture =
  | { kind: "pan"; start: Vec; view: View }
  | { kind: "press"; start: Vec; hit: Hit; shift: boolean }
  | { kind: "drag"; anchor: Vec; points: { id: Id; x: number; y: number }[] }
  | { kind: "box"; start: Vec; now: Vec };

/** Wall tool state: where the chain currently ends. */
type Chain = { from: Id | Vec } | null;

const SNAP_PX = 10;
const AXIS_SNAP_DEG = 4;

export function SketchCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ cx: 2000, cy: 1500, zoom: 0.12, w: 800, h: 600 });
  const [hover, setHover] = useState<Hit>(null);
  const [cursor, setCursor] = useState<Vec | null>(null);
  const [box, setBox] = useState<{ a: Vec; b: Vec } | null>(null);
  const [chain, setChain] = useState<Chain>(null);
  const chainRef = useRef<Chain>(null);
  chainRef.current = chain;
  const gesture = useRef<Gesture | null>(null);
  const spaceDown = useRef(false);

  const sketch = useEditor((s) => s.sketch);
  const selection = useEditor((s) => s.selection);
  const freePoints = useEditor((s) => s.freePoints);
  const conflicting = useEditor((s) => s.conflicting);
  const tool = useEditor((s) => s.tool);
  const editing = useEditor((s) => s.editing);
  const fitRequest = useEditor((s) => s.fitRequest);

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
      if (!pts.length) return { ...v, cx: 2000, cy: 1500, zoom: Math.min(v.w / 6000, v.h / 4500) };
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      // Leave a margin for dimensions, but never let a tiny pane produce a zero/negative zoom.
      const usableW = Math.max(v.w - 160, v.w * 0.6, 40);
      const usableH = Math.max(v.h - 160, v.h * 0.6, 40);
      const zoom = Math.min(usableW / Math.max(x1 - x0, 500), usableH / Math.max(y1 - y0, 500));
      return { ...v, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, zoom };
    });
  }, [fitRequest]);

  // Leaving the wall tool or pressing Escape ends the chain.
  useEffect(() => {
    if (tool !== "wall") setChain(null);
  }, [tool]);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && !(e.target instanceof HTMLInputElement)) spaceDown.current = true;
      // First Escape only ends the wall chain; the app-level handler then leaves the tool.
      if ((e.key === "Escape" || e.key === "Enter") && chainRef.current) {
        e.stopImmediatePropagation();
        setChain(null);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceDown.current = false;
    };
    // Capture phase, so this runs before the app-wide shortcut handler.
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const room = useRoomGeometry();
  const overlay = useMemo(
    () => layoutOverlay(sketch, view, new Map(room.walls.map((w) => [w.line, { lo: w.lo, hi: w.hi }]))),
    [sketch, view, room],
  );
  const polyPath = (poly: Vec[]) => poly.map((p, i) => { const q = toScreen(view, p); return `${i ? "L" : "M"}${q.x},${q.y}`; }).join("") + "Z";

  const local = (e: { clientX: number; clientY: number }): Vec => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const hitTest = (sp: Vec, opts: { labels?: boolean } = {}): Hit => {
    if (opts.labels !== false) {
      for (let i = overlay.labels.length - 1; i >= 0; i--) {
        const l = overlay.labels[i];
        if (sp.x >= l.x - 2 && sp.x <= l.x + l.w + 2 && sp.y >= l.y - 2 && sp.y <= l.y + l.h + 2) return { kind: "constraint", id: l.constraint };
      }
    }
    let best: Hit = null;
    let bestD = SNAP_PX;
    for (const p of Object.values(sketch.points)) {
      const d = dist(toScreen(view, p), sp);
      if (d < bestD) [best, bestD] = [{ kind: "point", id: p.id }, d];
    }
    if (best) return best;
    bestD = 7;
    for (const l of Object.values(sketch.lines)) {
      const a = toScreen(view, sketch.points[l.p1]);
      const b = toScreen(view, sketch.points[l.p2]);
      const { d } = pointSegmentDistance(sp, a, b);
      if (d < bestD) [best, bestD] = [{ kind: "line", id: l.id }, d];
    }
    return best;
  };

  /** Wall tool: where the next corner would go, with snapping. */
  const wallTarget = (sp: Vec): { at: Vec; point?: Id; axis?: "H" | "V" } => {
    const hit = hitTest(sp, { labels: false });
    if (hit?.kind === "point") return { at: sketch.points[hit.id], point: hit.id };
    const w = toWorld(view, sp);
    const at = { x: Math.round(w.x / 10) * 10, y: Math.round(w.y / 10) * 10 };
    if (chain) {
      const from = typeof chain.from === "string" ? sketch.points[chain.from] : chain.from;
      const ang = (Math.atan2(at.y - from.y, at.x - from.x) * 180) / Math.PI;
      const a = ((ang % 180) + 180) % 180;
      if (a < AXIS_SNAP_DEG || a > 180 - AXIS_SNAP_DEG) return { at: { x: at.x, y: from.y }, axis: "H" };
      if (Math.abs(a - 90) < AXIS_SNAP_DEG) return { at: { x: from.x, y: at.y }, axis: "V" };
    }
    return { at };
  };

  const placeWall = (sp: Vec) => {
    const target = wallTarget(sp);
    if (!chain) {
      setChain({ from: target.point ?? target.at });
      return;
    }
    const st = useEditor.getState();
    if (typeof chain.from === "string" && chain.from === target.point) return;
    let endId: Id = target.point ?? newId("p");
    const ok = st.commit((s) => {
      let startId: Id;
      if (typeof chain.from === "string") startId = chain.from;
      else {
        startId = newId("p");
        s.points[startId] = { id: startId, ...chain.from };
      }
      if (!target.point) s.points[endId] = { id: endId, ...target.at };
      const lineId = newId("l");
      s.lines[lineId] = { id: lineId, p1: startId, p2: endId };
      if (target.axis) {
        // Auto-constraint: the segment snapped to an axis, so keep it there.
        const id = newId("c");
        s.constraints[id] = { id, kind: target.axis === "H" ? "horizontal" : "vertical", line: lineId };
      }
    });
    if (!ok) return;
    // Clicking an existing corner closes the outline.
    setChain(target.point ? null : { from: endId });
  };

  const selectionFor = (hit: Hit, shift: boolean): Selection => {
    if (!hit) return shift ? selection : EMPTY_SELECTION;
    const key = hit.kind === "point" ? "points" : hit.kind === "line" ? "lines" : "constraints";
    if (!shift) return { ...EMPTY_SELECTION, [key]: [hit.id] };
    const list = selection[key];
    return { ...selection, [key]: list.includes(hit.id) ? list.filter((x) => x !== hit.id) : [...list, hit.id] };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const sp = local(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceDown.current)) {
      gesture.current = { kind: "pan", start: sp, view };
      return;
    }
    if (e.button !== 0) return;
    if (tool === "wall") {
      placeWall(sp);
      return;
    }
    gesture.current = { kind: "press", start: sp, hit: hitTest(sp), shift: e.shiftKey };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const sp = local(e);
    setCursor(toWorld(view, sp));
    const g = gesture.current;
    if (!g) {
      setHover(tool === "select" ? hitTest(sp) : null);
      return;
    }
    if (g.kind === "pan") {
      setView({ ...g.view, cx: g.view.cx - (sp.x - g.start.x) / g.view.zoom, cy: g.view.cy + (sp.y - g.start.y) / g.view.zoom });
      return;
    }
    if (g.kind === "press") {
      if (dist(sp, g.start) < 4) return;
      const hit = g.hit;
      if (hit && hit.kind !== "constraint") {
        // Drag the hit element (or the whole selection if it was part of it).
        const st = useEditor.getState();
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
      } else if (!hit) {
        gesture.current = { kind: "box", start: g.start, now: sp };
        setBox({ a: g.start, b: sp });
      }
      return;
    }
    if (g.kind === "drag") {
      const w = toWorld(view, sp);
      const dx = w.x - g.anchor.x;
      const dy = w.y - g.anchor.y;
      useEditor.getState().dragTo(g.points.map((p) => ({ point: p.id, x: p.x + dx, y: p.y + dy })));
      return;
    }
    if (g.kind === "box") {
      g.now = sp;
      setBox({ a: g.start, b: sp });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    const st = useEditor.getState();
    if (!g) return;
    if (g.kind === "press") st.select(selectionFor(g.hit, g.shift));
    if (g.kind === "drag") st.endDrag();
    if (g.kind === "box") {
      setBox(null);
      const x0 = Math.min(g.start.x, g.now.x), x1 = Math.max(g.start.x, g.now.x);
      const y0 = Math.min(g.start.y, g.now.y), y1 = Math.max(g.start.y, g.now.y);
      const inside = (id: Id) => {
        const p = toScreen(view, sketch.points[id]);
        return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
      };
      const points = Object.keys(sketch.points).filter(inside);
      const lines = Object.values(sketch.lines).filter((l) => inside(l.p1) && inside(l.p2)).map((l) => l.id);
      const base = e.shiftKey ? selection : EMPTY_SELECTION;
      st.select({ ...base, points: [...new Set([...base.points, ...points])], lines: [...new Set([...base.lines, ...lines])] });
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
      // Simple mode: double-click a wall to type its length.
      const existing = Object.values(sketch.constraints).find((c) => c.kind === "length" && c.line === hit.id);
      if (existing) st.setEditing(existing.id);
      else {
        st.select({ ...EMPTY_SELECTION, lines: [hit.id] });
        st.applyTool("dimension");
      }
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
    conflicting.includes(id) ? COLORS.conflict : selection.constraints.includes(id) ? COLORS.selected : dimension ? (driving ? COLORS.dimDriving : COLORS.dimRef) : "#334155";

  // ---- grid ----
  const grid = useMemo(() => {
    const steps = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
    const minor = steps.find((s) => s * view.zoom >= 12) ?? 10000;
    const major = steps.find((s) => s >= minor * 5 && s * view.zoom >= 60) ?? minor * 10;
    const tl = toWorld(view, { x: 0, y: 0 });
    const br = toWorld(view, { x: view.w, y: view.h });
    const mk = (step: number) => {
      let d = "";
      for (let x = Math.ceil(tl.x / step) * step; x <= br.x; x += step) {
        const sx = toScreen(view, { x, y: 0 }).x;
        d += `M${sx},0V${view.h}`;
      }
      for (let y = Math.ceil(br.y / step) * step; y <= tl.y; y += step) {
        const sy = toScreen(view, { x: 0, y }).y;
        d += `M0,${sy}H${view.w}`;
      }
      return d;
    };
    return { minor: mk(minor), major: mk(major), majorStep: major };
  }, [view]);

  const origin = toScreen(view, { x: 0, y: 0 });

  // ---- wall preview ----
  let preview: React.ReactNode = null;
  if (tool === "wall" && cursor) {
    const target = wallTarget(toScreen(view, cursor));
    const t = toScreen(view, target.at);
    const snapRing = target.point ? <circle cx={t.x} cy={t.y} r={9} fill="none" stroke={COLORS.selected} strokeWidth={2} /> : null;
    if (chain) {
      const fromW = typeof chain.from === "string" ? sketch.points[chain.from] : chain.from;
      const f = toScreen(view, fromW);
      const length = dist(fromW, target.at);
      preview = (
        <g pointerEvents="none">
          <line x1={f.x} y1={f.y} x2={t.x} y2={t.y} stroke={COLORS.selected} strokeWidth={3} strokeDasharray="8 5" />
          <text x={(f.x + t.x) / 2 + 8} y={(f.y + t.y) / 2 - 8} className="preview-text">
            {Math.round(length)} mm {target.axis ? `· ${target.axis === "H" ? "pozioma" : "pionowa"}` : ""}
          </text>
          {snapRing}
        </g>
      );
    } else preview = <g pointerEvents="none">{snapRing ?? <circle cx={t.x} cy={t.y} r={4} fill={COLORS.selected} />}</g>;
  }

  const editingLabel = editing ? overlay.labels.find((l) => l.constraint === editing) : undefined;

  return (
    <div
      ref={ref}
      className={`canvas tool-${tool}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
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
        {room.walls.map((w) => (
          <path
            key={`wall-${w.line}`}
            d={polyPath(w.footprint)}
            fill={selection.lines.includes(w.line) ? "#fde7b0" : w.kind === "exterior" ? "#cfd6df" : "#dfe4ea"}
            stroke="#8a96a6"
            strokeWidth={1}
            strokeLinejoin="round"
          />
        ))}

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
              strokeWidth={l.construction ? 1.5 : hovered ? 4 : 2.5}
              strokeDasharray={l.construction ? "10 6" : undefined}
              strokeLinecap="round"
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

      {editingLabel && <DimensionInput key={editing!} id={editing!} x={editingLabel.x + editingLabel.w / 2} y={editingLabel.y + editingLabel.h / 2} />}

      <div className="canvas-info">
        {cursor ? `X ${Math.round(cursor.x)}  Y ${Math.round(cursor.y)} mm` : ""}
        <span> · siatka {grid.majorStep} mm</span>
        {tool === "wall" && <span> · klikaj kolejne narożniki, Esc kończy, klik w istniejący punkt zamyka obrys</span>}
      </div>
    </div>
  );
}

function DimensionInput({ id, x, y }: { id: Id; x: number; y: number }) {
  const c = useEditor((s) => s.sketch.constraints[id]);
  const initial = c && isDimensional(c) ? String(Math.round(Math.abs(c.kind === "angle" ? c.value : c.value) * 10) / 10) : "";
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
    const value = c.kind === "coordX" || c.kind === "coordY" ? v : c.kind === "angle" ? v : Math.abs(v);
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
