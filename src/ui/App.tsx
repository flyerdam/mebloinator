import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { CONSTRAINT_LABELS, CONSTRAINT_TOOLS, EMPTY_SELECTION, toolSpecs } from "../sketch/actions";
import { EXAMPLES } from "../sketch/examples";
import { lineLength, norm, perp, sub } from "../sketch/geometry";
import { loadSolver } from "../sketch/loadSolver";
import { useEditor } from "../sketch/store";
import { isDimensional, type Id, type Sketch } from "../sketch/types";
import { openingMeasure, OPENING_LABELS } from "../model/openings";
import { loadFromStorage, newProject, parseProject, ProjectFormatError, saveToStorage, serializeProject } from "../model/project";
import { useRoomGeometry } from "../model/useRoomGeometry";
import { CabinetProperties, FurnitureLibrary, KitchenProperties, MultiCabinetProperties } from "./CabinetPanel";
import { Icon } from "./icons";
import { NumberField } from "./NumberField";
import { dimensionText } from "./overlay";
import { SketchCanvas } from "./SketchCanvas";
import { Wizard } from "./Wizard";

// three.js is large: load the 3D view only when it is first shown.
const View3D = lazy(() => import("./View3D").then((m) => ({ default: m.View3D })));

type ViewMode = "2d" | "split" | "3d";
/** Panels that slide over the views on tablets and phones. */
type Drawer = "tools" | "side" | "menu" | null;

/** Tablets and phones: the toolbar and the side panel become drawers. */
const NARROW = "(max-width: 1100px)";
const PHONE = "(max-width: 700px)";

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const f = () => setOn(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [query]);
  return on;
}
/** Top-level tabs: the room (walls, openings, CAD constraints) and furniture. */
type Tab = "room" | "furniture";

export function App() {
  const [error, setError] = useState<string | null>(null);
  // Two views side by side are too small on a phone: start with the plan alone.
  const [mode, setMode] = useState<ViewMode>(() => (window.matchMedia(PHONE).matches ? "2d" : "split"));
  const narrow = useMedia(NARROW);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [wizard, setWizard] = useState(false);
  const [tab, setTabState] = useState<Tab>("room");
  const ready = useEditor((s) => !!s.solver);
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);

  const setTab = (t: Tab) => {
    setTabState(t);
    const st = useEditor.getState();
    // Tools of the other tab stop when you leave it.
    const roomTool = st.tool === "wall" || st.tool === "door" || st.tool === "window";
    if ((t === "furniture" && roomTool) || (t === "room" && st.tool === "cabinet")) st.setTool("select");
  };
  // Follow the selection: clicking a cabinet shows furniture, clicking a wall shows the room.
  useEffect(() => {
    if (selection.cabinets.length || tool === "cabinet") setTabState("furniture");
    else if (selection.lines.length || selection.points.length || selection.openings.length || selection.constraints.length) setTabState("room");
  }, [selection, tool]);
  // Drawers on small screens: what you tap on the plan opens its properties; picking a tool or a
  // piece of furniture closes the toolbar so the plan is free to click.
  const anySelected = selection.cabinets.length + selection.lines.length + selection.points.length + selection.openings.length + selection.constraints.length > 0;
  useEffect(() => {
    if (!narrow) return;
    setDrawer((d) => (anySelected ? "side" : d === "side" ? null : d));
  }, [narrow, anySelected, selection]);
  useEffect(() => {
    if (narrow && tool !== "select") setDrawer((d) => (d === "tools" ? null : d));
  }, [narrow, tool]);
  useEffect(() => {
    if (!narrow) setDrawer(null);
  }, [narrow]);

  useEffect(() => {
    loadSolver()
      .then((solver) => {
        const st = useEditor.getState();
        if (st.solver) return; // StrictMode runs effects twice in development
        st.setSolver(solver);
        const stored = loadFromStorage();
        st.loadProject(stored ?? newProject());
        if (!stored) setWizard(true); // first run: ask a few questions about the room
      })
      .catch((e) => setError(String(e)));
  }, []);

  useShortcuts();
  useAutosave(ready);

  if (error) return <div className="splash error">Nie udało się uruchomić solvera: {error}</div>;
  if (!ready) return <div className="splash">Ładowanie solvera…</div>;

  return (
    <div className={`app ${drawer ? `show-${drawer}` : ""}`}>
      <TopBar
        mode={mode}
        setMode={setMode}
        openWizard={() => {
          setDrawer(null);
          setWizard(true);
        }}
        tab={tab}
        setTab={setTab}
        drawer={drawer}
        toggle={(d) => setDrawer((cur) => (cur === d ? null : d))}
      />
      {tab === "room" ? <RoomToolbar onClose={() => setDrawer(null)} /> : <FurnitureToolbar onClose={() => setDrawer(null)} />}
      <main className={`views views-${mode}`}>
        {mode !== "3d" && (
          <section className="pane">
            <SketchCanvas />
            <NoticeBar />
          </section>
        )}
        {mode !== "2d" && (
          <section className="pane">
            <Suspense fallback={<div className="splash">Ładowanie widoku 3D…</div>}>
              <View3D />
            </Suspense>
          </section>
        )}
      </main>
      <SidePanel tab={tab} onClose={() => setDrawer(null)} />
      {wizard && <Wizard onClose={() => setWizard(false)} />}
    </div>
  );
}

function TopBar({
  mode,
  setMode,
  openWizard,
  tab,
  setTab,
  drawer,
  toggle,
}: {
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  openWizard: () => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  drawer: Drawer;
  toggle: (d: Drawer) => void;
}) {
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const name = useEditor((s) => s.projectName);
  const fileInput = useRef<HTMLInputElement>(null);

  const replaceProject = (make: () => ReturnType<typeof newProject>) => {
    if (!window.confirm("Zastąpić bieżący projekt? Niezapisane do pliku zmiany przepadną.")) return;
    useEditor.getState().loadProject(make());
  };

  const saveFile = () => {
    const project = useEditor.getState().toProject();
    const blob = new Blob([serializeProject(project)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${project.name.replace(/[\\/:*?"<>|]+/g, "_") || "projekt"}.mebloinator.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const openFile = async (file: File) => {
    const st = useEditor.getState();
    try {
      const project = parseProject(await file.text());
      st.loadProject(project);
      st.setNotice({ kind: "info", text: `Otwarto projekt „${project.name}”.` });
    } catch (e) {
      st.setNotice({ kind: "error", text: e instanceof ProjectFormatError ? e.message : `Nie udało się otworzyć pliku: ${String(e)}` });
    }
  };

  return (
    <header className="topbar">
      <button className={`drawer-toggle ${drawer === "tools" ? "active" : ""}`} onClick={() => toggle("tools")} title={tab === "room" ? "Narzędzia" : "Biblioteka mebli"}>
        ☰ <span className="drawer-label">{tab === "room" ? "Narzędzia" : "Meble"}</span>
      </button>
      <strong className="brand">Mebloinator</strong>
      <input className="project-name" value={name} onChange={(e) => useEditor.getState().setProjectName(e.target.value)} title="Nazwa projektu" />
      <nav className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "room"} className={tab === "room" ? "on" : ""} onClick={() => setTab("room")}>
          <span className="tab-long">Pomieszczenie</span>
          <span className="tab-short">Pokój</span> <span className="muted small tab-sub">ściany · wiązania</span>
        </button>
        <button role="tab" aria-selected={tab === "furniture"} className={tab === "furniture" ? "on" : ""} onClick={() => setTab("furniture")}>
          Meble <span className="muted small tab-sub">szafki · AGD</span>
        </button>
      </nav>
      <button className={`menu-toggle ${drawer === "menu" ? "active" : ""}`} onClick={() => toggle("menu")} title="Plik i przykłady">
        ⋯
      </button>
      <div className="group file-menu" onClick={(e) => (e.target as HTMLElement).tagName === "BUTTON" && drawer === "menu" && toggle("menu")}>
        <input className="project-name menu-name" value={name} onChange={(e) => useEditor.getState().setProjectName(e.target.value)} title="Nazwa projektu" aria-label="Nazwa projektu" />
        <button onClick={openWizard} title="Nowe pomieszczenie z kreatora: kilka pytań o kształt i wymiary">
          Nowy…
        </button>
        <button onClick={() => fileInput.current?.click()}>Otwórz…</button>
        <button onClick={saveFile} title="Pobiera projekt jako plik .json">
          Zapisz plik
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) openFile(f);
            e.target.value = "";
          }}
        />
        <select
          value=""
          onChange={(e) => {
            const ex = EXAMPLES[Number(e.target.value)];
            if (ex) replaceProject(() => newProject(ex.name, ex.make()));
          }}
          title="Wczytaj przykład"
        >
          <option value="">Przykłady…</option>
          {EXAMPLES.map((ex, i) => (
            <option key={ex.name} value={i}>
              {ex.name}
            </option>
          ))}
        </select>
      </div>
      <div className="spacer" />
      <div className="segmented">
        {(
          [
            ["2d", "2D"],
            ["split", "2D + 3D"],
            ["3d", "3D"],
          ] as const
        ).map(([m, label]) => (
          <button key={m} className={`${mode === m ? "active" : ""} mode-${m}`} onClick={() => setMode(m)}>
            {m === "2d" && <span className="tab-long">Rzut </span>}
            {label}
          </button>
        ))}
      </div>
      <button onClick={undo} disabled={!canUndo} title="Cofnij (Ctrl+Z)">
        ↶
      </button>
      <button onClick={redo} disabled={!canRedo} title="Ponów (Ctrl+Y)">
        ↷
      </button>
      <button className={`drawer-toggle ${drawer === "side" ? "active" : ""}`} onClick={() => toggle("side")} title="Właściwości zaznaczenia">
        <span className="drawer-label">Właściwości</span> ⓘ
      </button>
    </header>
  );
}

interface MatrixItem {
  key: string;
  icon: string;
  label: string;
  kbd?: string;
  /** What it does / what to select. */
  hint: string;
  active?: boolean;
  /** Can be used now; when false the hint says what to select first. */
  enabled?: boolean;
  run: () => void;
}

interface Tip {
  item: MatrixItem;
  x: number;
  y: number;
}

/** A grid of icon buttons with a rich tooltip on hover. */
function ToolMatrix({ items, onTip }: { items: MatrixItem[]; onTip: (t: Tip | null) => void }) {
  return (
    <div className="tool-matrix">
      {items.map((it) => {
        const off = it.enabled === false;
        return (
          <button
            key={it.key}
            className={`ibtn ${it.active ? "active" : ""} ${off ? "off" : ""}`}
            aria-label={it.label}
            aria-disabled={off}
            onClick={() => {
              if (!off) return it.run();
              // No hover on touch screens: say what to select instead.
              useEditor.getState().setNotice({ kind: "info", text: `${it.label}: ${it.hint}` });
            }}
            onMouseEnter={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onTip({ item: it, x: r.right + 8, y: r.top });
            }}
            onMouseLeave={() => onTip(null)}
          >
            <Icon name={it.icon} />
            <span className="ibtn-label">{it.label}</span>
            {it.kbd && <kbd>{it.kbd}</kbd>}
          </button>
        );
      })}
    </div>
  );
}

function TipBox({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  const { item } = tip;
  return (
    <div className="tip" style={{ left: tip.x, top: Math.min(tip.y, window.innerHeight - 120) }}>
      <div className="tip-head">
        <b>{item.label}</b>
        {item.kbd && <kbd>{item.kbd}</kbd>}
      </div>
      <div>{item.hint}</div>
      {item.enabled === false && <div className="tip-off">Najpierw zaznacz odpowiednie elementy na rzucie.</div>}
      {item.enabled === true && item.key.startsWith("c-") && <div className="tip-on">Pasuje do zaznaczenia – kliknij, aby dodać.</div>}
    </div>
  );
}

/** Header of a drawer on small screens. */
function DrawerHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="drawer-head">
      <b>{title}</b>
      <button className="icon" onClick={onClose} aria-label="Zamknij">
        ✕
      </button>
    </div>
  );
}

function RoomToolbar({ onClose }: { onClose: () => void }) {
  const tool = useEditor((s) => s.tool);
  const mode = useEditor((s) => s.mode);
  const sketch = useEditor((s) => s.sketch);
  const selection = useEditor((s) => s.selection);
  const [tip, setTip] = useState<Tip | null>(null);
  const st = useEditor.getState();
  const has = { lines: selection.lines.length > 0, points: selection.points.length > 0, dims: selection.constraints.length > 0 };
  const draw: MatrixItem[] = [
    { key: "select", icon: "select", label: "Zaznacz", kbd: "Esc", hint: "Klik: zaznacz · Shift+klik: dodaj · przeciąganie po pustym: prostokąt", active: tool === "select", run: () => st.setTool("select") },
    { key: "wall", icon: "wall", label: "Ściana", kbd: "W", hint: "Rysuj ściany klikając kolejne narożniki; przyciąga do punktów, środków i istniejących ścian. Dwuklik lub Esc kończy.", active: tool === "wall", run: () => st.setTool("wall") },
    { key: "door", icon: "door", label: "Drzwi", kbd: "B", hint: "Kliknij ścianę, aby wstawić drzwi; potem przeciągnij je wzdłuż ściany.", active: tool === "door", run: () => st.setTool("door") },
    { key: "window", icon: "window", label: "Okno", kbd: "N", hint: "Kliknij ścianę, aby wstawić okno; potem przeciągnij je wzdłuż ściany.", active: tool === "window", run: () => st.setTool("window") },
  ];
  const tools = mode === "simple" ? CONSTRAINT_TOOLS.filter((t) => t.key === "dimension") : CONSTRAINT_TOOLS;
  const constraints: MatrixItem[] = tools.map((t) => ({
    key: `c-${t.key}`,
    icon: t.key,
    label: t.label,
    kbd: t.shortcut,
    hint: t.hint,
    enabled: !!toolSpecs(t, sketch, selection),
    run: () => st.applyTool(t.key),
  }));
  const edit: MatrixItem[] = [
    ...(mode === "cad"
      ? [
          { key: "merge", icon: "merge", label: "Połącz punkty", kbd: "C", hint: "Zaznacz 2 punkty: zostaną scalone w jeden narożnik.", enabled: selection.points.length === 2, run: () => st.mergePoints() },
          { key: "driving", icon: "driving", label: "Sterujący / informacyjny", kbd: "R", hint: "Zaznacz wymiar(y): sterujący ustala kształt, informacyjny (w nawiasie) tylko pokazuje wartość.", enabled: has.dims, run: () => st.toggleDriving() },
          { key: "construction", icon: "construction", label: "Ściana / pomocnicza", kbd: "G", hint: "Zaznacz linie: pomocnicza nie jest ścianą, służy np. za oś symetrii.", enabled: has.lines, run: () => st.toggleConstruction() },
        ]
      : []),
    {
      key: "delete",
      icon: "delete",
      label: "Usuń",
      kbd: "Del",
      hint: "Usuwa zaznaczone ściany, punkty, wiązania, drzwi i okna.",
      enabled: has.lines || has.points || has.dims || selection.openings.length > 0,
      run: () => st.deleteSelection(),
    },
  ];
  return (
    <nav className="toolbar">
      <DrawerHead title="Narzędzia" onClose={onClose} />
      <div className="segmented mode-switch" title="Tryb prosty ukrywa narzędzia CAD">
        <button className={mode === "simple" ? "active" : ""} onClick={() => st.setMode("simple")}>
          Prosty
        </button>
        <button className={mode === "cad" ? "active" : ""} onClick={() => st.setMode("cad")}>
          CAD
        </button>
      </div>
      <h4>Rysowanie</h4>
      <ToolMatrix items={draw} onTip={setTip} />
      <h4>{mode === "simple" ? "Wymiary" : "Wiązania"}</h4>
      <ToolMatrix items={constraints} onTip={setTip} />
      <h4>Edycja</h4>
      <ToolMatrix items={edit} onTip={setTip} />
      <p className="muted small toolbar-note">Najedź na przycisk, żeby zobaczyć, co robi i co zaznaczyć. Przyciski pasujące do zaznaczenia są aktywne.</p>
      <TipBox tip={tip} />
    </nav>
  );
}

function FurnitureToolbar({ onClose }: { onClose: () => void }) {
  return (
    <nav className="toolbar wide">
      <DrawerHead title="Biblioteka mebli" onClose={onClose} />
      <FurnitureLibrary />
    </nav>
  );
}

function DofBadge() {
  const dof = useEditor((s) => s.dof);
  const status = dof === 0 ? "full" : dof > 0 ? "under" : "over";
  return (
    <div className={`dof dof-${status}`}>
      <div className="dof-num">{dof}</div>
      <div>
        <b>{status === "full" ? "W pełni związany" : status === "under" ? "Stopnie swobody" : "Przewiązany"}</b>
        <div className="muted small">
          {status === "full" ? "Kształt jest jednoznaczny." : "Niebieskie elementy można jeszcze przesuwać. Zielone są ustalone."}
        </div>
      </div>
    </div>
  );
}

/** Screen-direction names for the two sides of a wall line ("w lewo", "w górę", …). */
function sideLabels(sketch: Sketch, lineId: Id): { left: string; right: string } {
  const l = sketch.lines[lineId];
  const a = sketch.points[l.p1];
  const b = sketch.points[l.p2];
  const n = perp(norm(sub(b, a))); // world left normal, Y up
  const name = (v: { x: number; y: number }) =>
    Math.abs(v.x) > Math.abs(v.y) ? (v.x > 0 ? "→ w prawo" : "← w lewo") : v.y > 0 ? "↑ w górę" : "↓ w dół";
  return { left: name(n), right: name({ x: -n.x, y: -n.y }) };
}

function WallProperties({ lineIds }: { lineIds: Id[] }) {
  const sketch = useEditor((s) => s.sketch);
  const room = useRoomGeometry();
  const st = useEditor.getState();
  const runs = lineIds.map((id) => room.runs.find((r) => r.line === id)).filter((r) => !!r);
  if (!runs.length) return null;
  const lines = runs.map((r) => sketch.lines[r.line]);
  const overridden = lines.some((l) => l.thickness !== undefined);
  const same = runs.every((r) => r.thickness === runs[0].thickness);
  const kinds = new Set(runs.map((r) => r.kind));
  const single = runs.length === 1 ? runs[0] : null;
  const current = single ? (single.lo === 0 ? "left" : single.hi === 0 ? "right" : "center") : null;
  const explicit = single ? sketch.lines[single.line].align : undefined;
  const sides = single ? sideLabels(sketch, single.line) : null;
  const ids = runs.map((r) => r.line);
  return (
    <div className="props">
      <h4>{runs.length === 1 ? "Ściana" : `Ściany (${runs.length})`}</h4>
      <div className="row">
        <span>Rodzaj</span>
        <b>{kinds.size > 1 ? "różne" : kinds.has("exterior") ? "zewnętrzna" : "działowa"}</b>
      </div>
      {single && (
        <div className="row">
          <span>Długość linii</span>
          <b>{Math.round(lineLength(sketch, single.line))} mm</b>
        </div>
      )}
      <NumberField
        label="Grubość"
        unit="mm"
        value={same ? runs[0].thickness : undefined}
        placeholder="różne"
        min={10}
        onCommit={(v) => st.setLineThickness(ids, v)}
      />
      {overridden && (
        <button className="link" onClick={() => st.setLineThickness(ids, undefined)}>
          Przywróć grubość domyślną
        </button>
      )}
      {single && sides && (
        <>
          <div className="field-label">Grubość od linii rysunku</div>
          <div className="segmented wide">
            <button className={current === "left" ? "active" : ""} onClick={() => st.setLineAlign(ids, "left")}>
              {sides.left}
            </button>
            <button className={current === "center" ? "active" : ""} onClick={() => st.setLineAlign(ids, "center")}>
              środek
            </button>
            <button className={current === "right" ? "active" : ""} onClick={() => st.setLineAlign(ids, "right")}>
              {sides.right}
            </button>
          </div>
          <p className="muted small">
            {explicit ? (
              <>
                Ustawione ręcznie.{" "}
                <button className="link inline" onClick={() => st.setLineAlign(ids, undefined)}>
                  Automatycznie
                </button>
              </>
            ) : (
              "Automatycznie: ściana zewnętrzna na zewnątrz, działowa na środek."
            )}{" "}
            Linia rysunku jest wtedy licem ściany, więc wiązaniem <b>Współliniowe</b> (K) zrównasz je z inną ścianą.
          </p>
        </>
      )}
    </div>
  );
}

function OpeningProperties({ id }: { id: Id }) {
  const sketch = useEditor((s) => s.sketch);
  const o = sketch.openings[id];
  const st = useEditor.getState();
  if (!o) return null;
  const { width, offset } = openingMeasure(sketch, o);
  const wallLen = lineLength(sketch, o.line);
  const isDoor = o.kind === "door";
  return (
    <div className="props">
      <h4>{OPENING_LABELS[o.kind]}</h4>
      <NumberField label="Szerokość" unit="mm" value={width} min={100} onCommit={(v) => st.setDimensionValue(o.widthDim, v)} />
      <NumberField label="Od początku ściany" unit="mm" value={offset} min={0} onCommit={(v) => st.setDimensionValue(o.offsetDim, v)} />
      <NumberField label="Wysokość" unit="mm" value={o.height} min={100} onCommit={(v) => st.setOpeningProps(id, { height: v })} />
      {!isDoor && <NumberField label="Parapet" unit="mm" value={o.sill} min={0} onCommit={(v) => st.setOpeningProps(id, { sill: v })} />}
      <div className="button-row">
        <button onClick={() => st.setDimensionValue(o.offsetDim, Math.max(0, (wallLen - width) / 2))}>Wyśrodkuj na ścianie</button>
        {isDoor && <button onClick={() => st.setOpeningProps(id, { hinge: o.hinge === "p2" ? "p1" : "p2" })}>Zawiasy na drugą stronę</button>}
        {isDoor && <button onClick={() => st.setOpeningProps(id, { swing: o.swing === -1 ? 1 : -1 })}>Otwieranie na drugą stronę</button>}
      </div>
      <p className="muted small">Przeciągnij {isDoor ? "drzwi" : "okno"} wzdłuż ściany myszą albo wpisz odległość. Wymiar mierzony jest od narożnika na początku ściany.</p>
    </div>
  );
}

function RoomProperties() {
  const settings = useEditor((s) => s.settings);
  const st = useEditor.getState();
  return (
    <div className="props">
      <h4>Pomieszczenie</h4>
      <NumberField label="Wysokość" unit="mm" value={settings.height} min={1000} onCommit={(v) => st.setSettings({ height: v })} />
      <NumberField
        label="Ściany zewnętrzne"
        unit="mm"
        value={settings.exteriorThickness}
        min={10}
        onCommit={(v) => st.setSettings({ exteriorThickness: v })}
      />
      <NumberField
        label="Ścianki działowe"
        unit="mm"
        value={settings.partitionThickness}
        min={10}
        onCommit={(v) => st.setSettings({ partitionThickness: v })}
      />
      <p className="muted small">
        Rysujesz <b>wewnętrzny</b> obrys pomieszczenia (tak jak mierzysz miarką). Grubość ścian zewnętrznych dokłada się na zewnątrz.
      </p>
    </div>
  );
}

function Properties({ tab }: { tab: Tab }) {
  const selection = useEditor((s) => s.selection);
  if (selection.cabinets.length === 1) return <CabinetProperties key={selection.cabinets[0]} id={selection.cabinets[0]} />;
  if (selection.cabinets.length > 1) return <MultiCabinetProperties ids={selection.cabinets} />;
  if (selection.openings.length === 1) return <OpeningProperties id={selection.openings[0]} />;
  if (selection.lines.length) return <WallProperties lineIds={selection.lines} />;
  return tab === "room" ? <RoomProperties /> : <KitchenProperties />;
}

function SidePanel({ tab, onClose }: { tab: Tab; onClose: () => void }) {
  const sketch = useEditor((s) => s.sketch);
  const selection = useEditor((s) => s.selection);
  const conflicting = useEditor((s) => s.conflicting);
  const mode = useEditor((s) => s.mode);
  const constraints = Object.values(sketch.constraints);
  if (tab === "furniture")
    return (
      <aside className="side">
        <DrawerHead title="Właściwości" onClose={onClose} />
        <Properties tab={tab} />
        <h4>Jak dodać mebel</h4>
        <ul className="help small">
          <li><b>Kliknij</b> mebel na liście po lewej, potem <b>kliknij przy ścianie</b> na rzucie – sam się przyklei i dociągnie do sąsiadów.</li>
          <li><b>Shift+klik</b> wstawia kolejne bez wybierania od nowa · <b>R</b> obraca · <b>Ctrl+D</b> powiela obok.</li>
          <li>Kliknięty mebel możesz zmieniać w tym panelu: wymiary, fronty, płytę grzewczą, wykończenie.</li>
        </ul>
      </aside>
    );
  if (mode === "simple")
    return (
      <aside className="side">
        <DrawerHead title="Właściwości" onClose={onClose} />
        <Properties tab={tab} />
        <h4>Jak zacząć</h4>
        <ul className="help small">
          <li><b>Kreator</b> (u góry) zbuduje pokój z kilku wymiarów.</li>
          <li><b>Dwuklik na ścianie</b>: wpisz jej długość · <b>dwuklik na wymiarze</b>: zmień wartość.</li>
          <li><b>Drzwi / Okno</b>: wybierz narzędzie i kliknij ścianę; potem przeciągnij je wzdłuż ściany.</li>
          <li>Tryb <b>CAD</b> daje pełne wiązania: równoległość, prostopadłość, symetrię, współliniowość…</li>
        </ul>
      </aside>
    );
  return (
    <aside className="side">
      <DrawerHead title="Właściwości" onClose={onClose} />
      <DofBadge />
      <Properties tab={tab} />

      <h4>Wiązania ({constraints.length})</h4>
      <ul className="clist">
        {constraints.map((c) => (
          <li
            key={c.id}
            className={`${selection.constraints.includes(c.id) ? "sel" : ""} ${conflicting.includes(c.id) ? "bad" : ""}`}
            onClick={(e) => {
              const st = useEditor.getState();
              const list = e.shiftKey ? [...selection.constraints, c.id] : [c.id];
              st.select({ ...EMPTY_SELECTION, constraints: list });
            }}
            onDoubleClick={() => isDimensional(c) && useEditor.getState().setEditing(c.id)}
          >
            <span>{CONSTRAINT_LABELS[c.kind]}</span>
            {isDimensional(c) && <span className={c.driving ? "val" : "val ref"}>{dimensionText(sketch, c)}</span>}
          </li>
        ))}
      </ul>

      <h4>Pomoc</h4>
      <ul className="help small">
        <li><b>Kółko</b>: przybliżanie · <b>prawy/środkowy przycisk</b> lub <b>spacja+przeciąganie</b>: przesuwanie widoku</li>
        <li><b>Klik</b>: zaznacz · <b>Shift+klik</b>: dodaj do zaznaczenia · <b>przeciąganie po pustym</b>: zaznaczenie prostokątem</li>
        <li><b>Przeciąganie</b> punktu lub ściany: solver pilnuje wiązań</li>
        <li><b>Dwuklik na ścianie</b>: wpisz długość · <b>dwuklik na wymiarze</b>: zmień wartość</li>
        <li>Wymiar w nawiasie jest <i>informacyjny</i>: tylko pokazuje, nie steruje</li>
        <li>Projekt zapisuje się automatycznie w przeglądarce. <b>Zapisz plik</b> robi kopię na dysku.</li>
      </ul>
    </aside>
  );
}

function NoticeBar() {
  const notice = useEditor((s) => s.notice);
  if (!notice) return null;
  return (
    <div className={`notice ${notice.kind}`}>
      {notice.text}
      <button onClick={() => useEditor.getState().setNotice(null)}>✕</button>
    </div>
  );
}

/** Save the project to local storage shortly after every change (not while dragging). */
function useAutosave(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = useEditor.subscribe((st, prev) => {
      if (st.dragBase || st.furnitureDragBase) return;
      if (
        st.sketch === prev.sketch &&
        st.settings === prev.settings &&
        st.furniture === prev.furniture &&
        st.projectName === prev.projectName &&
        !!prev.dragBase === !!st.dragBase &&
        !!prev.furnitureDragBase === !!st.furnitureDragBase
      )
        return;
      clearTimeout(timer);
      timer = setTimeout(() => saveToStorage(useEditor.getState().toProject()), 400);
    });
    return () => {
      clearTimeout(timer);
      unsub();
    };
  }, [enabled]);
}

/** Single-key shortcuts (no modifiers). Returns the action to run, or null if the key is not bound. */
function shortcutAction(k: string, key: string): (() => void) | null {
  const st = useEditor.getState();
  if (key === "Delete" || key === "Backspace") return () => st.deleteSelection();
  const simple: Record<string, () => void> = {
    w: () => st.setTool("wall"),
    c: () => st.mergePoints(),
    r: () => (st.tool === "cabinet" || st.selection.cabinets.length ? st.rotateCabinets() : st.toggleDriving()),
    g: () => st.toggleConstruction(),
    b: () => st.setTool("door"),
    n: () => st.setTool("window"),
  };
  if (simple[k]) return simple[k];
  const tool = CONSTRAINT_TOOLS.find((t) => t.shortcut.toLowerCase() === k);
  return tool ? () => st.applyTool(tool.key) : null;
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (document.querySelector(".modal-backdrop")) return; // the wizard handles its own keys
      const st = useEditor.getState();
      if (!st.solver) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z" && !e.shiftKey) return void (e.preventDefault(), st.undo());
      if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) return void (e.preventDefault(), st.redo());
      if ((e.ctrlKey || e.metaKey) && k === "d" && st.selection.cabinets.length === 1)
        return void (e.preventDefault(), st.duplicateCabinet(st.selection.cabinets[0]));
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") {
        if (st.tool !== "select") st.setTool("select");
        else st.select(EMPTY_SELECTION);
        return;
      }
      const action = shortcutAction(k, e.key);
      if (!action) return;
      // The shortcut may open and focus a dimension input during this keydown; without
      // preventDefault the same key press would be typed into it (e.g. "d" for Wymiar).
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
