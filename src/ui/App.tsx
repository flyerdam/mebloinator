import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { CONSTRAINT_LABELS, CONSTRAINT_TOOLS } from "../sketch/actions";
import { EXAMPLES } from "../sketch/examples";
import { lineLength } from "../sketch/geometry";
import { loadSolver } from "../sketch/loadSolver";
import { useEditor } from "../sketch/store";
import { isDimensional } from "../sketch/types";
import { loadFromStorage, newProject, parseProject, ProjectFormatError, saveToStorage, serializeProject } from "../model/project";
import { useRoomGeometry } from "../model/useRoomGeometry";
import { NumberField } from "./NumberField";
import { dimensionText } from "./overlay";
import { SketchCanvas } from "./SketchCanvas";

// three.js is large: load the 3D view only when it is first shown.
const View3D = lazy(() => import("./View3D").then((m) => ({ default: m.View3D })));

type ViewMode = "2d" | "split" | "3d";

export function App() {
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>("split");
  const ready = useEditor((s) => !!s.solver);

  useEffect(() => {
    loadSolver()
      .then((solver) => {
        const st = useEditor.getState();
        if (st.solver) return; // StrictMode runs effects twice in development
        st.setSolver(solver);
        st.loadProject(loadFromStorage() ?? newProject("Kuchnia L (przykład)", EXAMPLES[1].make()));
      })
      .catch((e) => setError(String(e)));
  }, []);

  useShortcuts();
  useAutosave(ready);

  if (error) return <div className="splash error">Nie udało się uruchomić solvera: {error}</div>;
  if (!ready) return <div className="splash">Ładowanie solvera…</div>;

  return (
    <div className="app">
      <TopBar mode={mode} setMode={setMode} />
      <Toolbar />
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
      <SidePanel />
    </div>
  );
}

function TopBar({ mode, setMode }: { mode: ViewMode; setMode: (m: ViewMode) => void }) {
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
      <strong>Mebloinator</strong>
      <input className="project-name" value={name} onChange={(e) => useEditor.getState().setProjectName(e.target.value)} title="Nazwa projektu" />
      <div className="group">
        <button onClick={() => replaceProject(() => newProject())}>Nowy</button>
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
            ["2d", "Rzut 2D"],
            ["split", "2D + 3D"],
            ["3d", "3D"],
          ] as const
        ).map(([m, label]) => (
          <button key={m} className={mode === m ? "active" : ""} onClick={() => setMode(m)}>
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
    </header>
  );
}

function Toolbar() {
  const tool = useEditor((s) => s.tool);
  const sketch = useEditor((s) => s.sketch);
  const selection = useEditor((s) => s.selection);
  const st = useEditor.getState();
  return (
    <nav className="toolbar">
      <h4>Narzędzia</h4>
      <button className={tool === "select" ? "active" : ""} onClick={() => st.setTool("select")}>
        Zaznacz <kbd>Esc</kbd>
      </button>
      <button className={tool === "wall" ? "active" : ""} onClick={() => st.setTool("wall")}>
        Ściana <kbd>W</kbd>
      </button>
      <h4>Wiązania</h4>
      {CONSTRAINT_TOOLS.map((t) => (
        <button key={t.key} disabled={!t.build(sketch, selection)} title={t.hint} onClick={() => st.applyTool(t.key)}>
          {t.label} <kbd>{t.shortcut}</kbd>
        </button>
      ))}
      <h4>Edycja</h4>
      <button title="Zaznacz 2 punkty" onClick={() => st.mergePoints()}>
        Połącz punkty <kbd>C</kbd>
      </button>
      <button title="Zaznacz wymiar(y)" onClick={() => st.toggleDriving()}>
        Sterujący / informacyjny <kbd>R</kbd>
      </button>
      <button title="Zaznacz linie" onClick={() => st.toggleConstruction()}>
        Ściana / pomocnicza <kbd>G</kbd>
      </button>
      <button title="Usuń zaznaczone" onClick={() => st.deleteSelection()}>
        Usuń <kbd>Del</kbd>
      </button>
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

function Properties() {
  const selection = useEditor((s) => s.selection);
  const sketch = useEditor((s) => s.sketch);
  const settings = useEditor((s) => s.settings);
  const room = useRoomGeometry();
  const st = useEditor.getState();

  const walls = selection.lines.map((id) => room.walls.find((w) => w.line === id)).filter((w) => !!w);
  if (walls.length) {
    const lines = walls.map((w) => sketch.lines[w.line]);
    const overridden = lines.some((l) => l.thickness !== undefined);
    const same = walls.every((w) => w.thickness === walls[0].thickness);
    const kinds = new Set(walls.map((w) => w.kind));
    return (
      <div className="props">
        <h4>{walls.length === 1 ? "Ściana" : `Ściany (${walls.length})`}</h4>
        <div className="row">
          <span>Rodzaj</span>
          <b>{kinds.size > 1 ? "różne" : kinds.has("exterior") ? "zewnętrzna (grubość na zewnątrz)" : "działowa (grubość na środku)"}</b>
        </div>
        {walls.length === 1 && (
          <div className="row">
            <span>{walls[0].kind === "exterior" ? "Długość (wewnątrz)" : "Długość (oś)"}</span>
            <b>{Math.round(lineLength(sketch, walls[0].line))} mm</b>
          </div>
        )}
        <NumberField
          label="Grubość"
          unit="mm"
          value={same ? walls[0].thickness : undefined}
          placeholder="różne"
          min={10}
          onCommit={(v) => st.setLineThickness(walls.map((w) => w.line), v)}
        />
        {overridden && (
          <button className="link" onClick={() => st.setLineThickness(walls.map((w) => w.line), undefined)}>
            Przywróć grubość domyślną
          </button>
        )}
      </div>
    );
  }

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

function SidePanel() {
  const sketch = useEditor((s) => s.sketch);
  const selection = useEditor((s) => s.selection);
  const conflicting = useEditor((s) => s.conflicting);
  const constraints = Object.values(sketch.constraints);
  return (
    <aside className="side">
      <DofBadge />
      <Properties />

      <h4>Wiązania ({constraints.length})</h4>
      <ul className="clist">
        {constraints.map((c) => (
          <li
            key={c.id}
            className={`${selection.constraints.includes(c.id) ? "sel" : ""} ${conflicting.includes(c.id) ? "bad" : ""}`}
            onClick={(e) => {
              const st = useEditor.getState();
              const list = e.shiftKey ? [...selection.constraints, c.id] : [c.id];
              st.select({ points: [], lines: [], constraints: list });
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
      if (st.dragBase) return;
      if (st.sketch === prev.sketch && st.settings === prev.settings && st.projectName === prev.projectName && !!prev.dragBase === !!st.dragBase)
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

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const st = useEditor.getState();
      if (!st.solver) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z" && !e.shiftKey) return void (e.preventDefault(), st.undo());
      if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) return void (e.preventDefault(), st.redo());
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") {
        if (st.tool !== "select") st.setTool("select");
        else st.select({ points: [], lines: [], constraints: [] });
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") return st.deleteSelection();
      if (k === "w") return st.setTool("wall");
      if (k === "c") return st.mergePoints();
      if (k === "r") return st.toggleDriving();
      if (k === "g") return st.toggleConstruction();
      const tool = CONSTRAINT_TOOLS.find((t) => t.shortcut.toLowerCase() === k);
      if (tool) st.applyTool(tool.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
