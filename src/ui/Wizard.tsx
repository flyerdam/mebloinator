import { useEffect, useMemo, useState } from "react";
import { DEFAULT_ROOM_SETTINGS, newProject } from "../model/project";
import { OPENING_DEFAULTS } from "../model/openings";
import { buildRoomSketch, SHAPES, validateSpec, wallLengths, type RoomShape, type WizardOpening, type WizardSpec } from "../model/wizard";
import { useEditor } from "../sketch/store";
import { emptySketch } from "../sketch/types";
import { NumberField } from "./NumberField";

const STEPS = ["Kształt", "Wymiary", "Ściany", "Drzwi i okna", "Gotowe"];

type ShapeChoice = RoomShape | "free";

const SHAPE_PHRASE: Record<RoomShape, string> = {
  rect: "prostokątne pomieszczenie",
  L: "pomieszczenie w kształcie litery L",
  U: "pomieszczenie w kształcie litery U",
};

export function Wizard({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [choice, setChoice] = useState<ShapeChoice>("rect");
  const [square, setSquare] = useState(true);
  const [dims, setDims] = useState<Record<RoomShape, Record<string, number>>>({
    rect: { ...SHAPES.rect.defaults, C: SHAPES.rect.defaults.A, D: SHAPES.rect.defaults.B },
    L: { ...SHAPES.L.defaults },
    U: { ...SHAPES.U.defaults },
  });
  const [diagonal, setDiagonal] = useState<number | undefined>(undefined);
  const [height, setHeight] = useState(DEFAULT_ROOM_SETTINGS.height);
  const [thickness, setThickness] = useState(DEFAULT_ROOM_SETTINGS.exteriorThickness);
  const [openings, setOpenings] = useState<WizardOpening[]>([]);
  const [name, setName] = useState("Moja kuchnia");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape inside a field only reverts that field
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const shape: RoomShape = choice === "free" ? "rect" : choice;
  const def = SHAPES[shape];
  const irregular = shape === "rect" && !square;
  const spec: WizardSpec = { shape, dims: dims[shape], square: !irregular, diagonal, openings };
  const errors = validateSpec(spec);
  const lengths = irregular ? dims.rect : wallLengths(shape, dims[shape]);
  const setDim = (k: string, v: number) => setDims((d) => ({ ...d, [shape]: { ...d[shape], [k]: v } }));
  const inputs = irregular ? ["A", "B", "C", "D"] : def.inputs;

  const finish = () => {
    const st = useEditor.getState();
    if (choice === "free") {
      const p = newProject(name, emptySketch());
      p.room.settings = { ...p.room.settings, height, exteriorThickness: thickness };
      st.loadProject(p);
      st.setTool("wall");
      onClose();
      return;
    }
    const p = newProject(name, buildRoomSketch(spec));
    p.room.settings = { ...p.room.settings, height, exteriorThickness: thickness };
    st.loadProject(p);
    onClose();
  };

  const dimsErrors = errors.filter((e) => !/^(Drzwi|Okno)/.test(e));
  const canNext = step === 1 ? dimsErrors.length === 0 : step === 3 ? errors.length === 0 : true;

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wizard" role="dialog" aria-label="Kreator pomieszczenia">
        <header>
          <b>Kreator pomieszczenia</b>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i === step ? "on" : i < step ? "done" : ""}>
                {s}
              </li>
            ))}
          </ol>
          <button className="close" onClick={onClose} title="Zamknij">
            ✕
          </button>
        </header>

        <div className="wizard-body">
          {step === 0 && (
            <>
              <p>Jaki kształt ma pomieszczenie? Wymiary podasz w następnym kroku.</p>
              <div className="shape-cards">
                {(["rect", "L", "U", "free"] as ShapeChoice[]).map((c) => (
                  <button key={c} className={`shape-card ${choice === c ? "active" : ""}`} onClick={() => setChoice(c)}>
                    <ShapeIcon shape={c} />
                    <span>{c === "free" ? "Inny – narysuję sam" : SHAPES[c].name}</span>
                  </button>
                ))}
              </div>
              {choice === "rect" && (
                <div className="question">
                  <b>Czy narożniki są proste (90°)?</b>
                  <label>
                    <input type="radio" checked={square} onChange={() => setSquare(true)} /> Tak (lub prawie – do kilku mm)
                  </label>
                  <label>
                    <input type="radio" checked={!square} onChange={() => setSquare(false)} /> Nie wiem / nie – zmierzę wszystkie ściany i przekątną
                  </label>
                </div>
              )}
              {(choice === "L" || choice === "U") && (
                <p className="muted small">Kreator przyjmie kąty proste. Krzywe narożniki poprawisz potem w trybie CAD wymiarem kąta.</p>
              )}
              {choice === "free" && <p className="muted small">Dostaniesz pusty szkic z narzędziem Ściana: klikaj kolejne narożniki albo wpisuj długości z klawiatury.</p>}
            </>
          )}

          {step === 1 && choice !== "free" && (
            <div className="wizard-split">
              <RoomPreview spec={spec} lengths={lengths} />
              <div>
                <p>
                  Zmierz ściany <b>od wewnątrz</b>, przy podłodze, i wpisz w milimetrach.
                </p>
                {def.walls.map((w) => {
                  const isInput = inputs.includes(w);
                  return isInput ? (
                    <NumberField key={w} label={`Ściana ${w}`} unit="mm" value={dims[shape][w]} min={1} onCommit={(v) => setDim(w, v)} />
                  ) : (
                    <div key={w} className="field computed">
                      <span>Ściana {w}</span>
                      <b>{dimsErrors.length ? "—" : Math.round(lengths[w] ?? 0)}</b>
                      <em>wyliczone</em>
                    </div>
                  );
                })}
                {irregular && (
                  <>
                    <NumberField label="Przekątna 1–3" unit="mm" value={diagonal} min={1} onCommit={setDiagonal} />
                    <p className="muted small">Przekątna: od narożnika 1 do narożnika 3 (po skosie przez pokój). Z niej program wyliczy kąty.</p>
                  </>
                )}
                {dimsErrors.map((e) => (
                  <p key={e} className="error-text">
                    {e}
                  </p>
                ))}
              </div>
            </div>
          )}
          {step === 1 && choice === "free" && <p>Przy własnym kształcie wymiary wpiszesz podczas rysowania. Przejdź dalej.</p>}

          {step === 2 && (
            <div className="narrow">
              <NumberField label="Wysokość pomieszczenia" unit="mm" value={height} min={1500} onCommit={setHeight} />
              <NumberField label="Grubość ścian zewnętrznych" unit="mm" value={thickness} min={50} onCommit={setThickness} />
              <p className="muted small">Grubość dokłada się na zewnątrz obrysu, więc nie zmienia wymiarów wnętrza. Każdą ścianę możesz później zmienić osobno.</p>
            </div>
          )}

          {step === 3 && choice !== "free" && (
            <div className="wizard-split">
              <RoomPreview spec={spec} lengths={lengths} />
              <div>
                <p>Dodaj drzwi i okna. Odległość mierz od narożnika, w którym ściana się zaczyna (numer na rysunku).</p>
                {openings.map((o, i) => (
                  <OpeningRow
                    key={i}
                    o={o}
                    walls={def.walls}
                    startCorner={(w) => def.walls.indexOf(w) + 1}
                    onChange={(n) => setOpenings((list) => list.map((x, j) => (j === i ? n : x)))}
                    onRemove={() => setOpenings((list) => list.filter((_, j) => j !== i))}
                  />
                ))}
                <div className="button-row">
                  {(["door", "window"] as const).map((kind) => (
                    <button
                      key={kind}
                      onClick={() => {
                        const d = OPENING_DEFAULTS[kind];
                        const wall = def.walls[openings.length % def.walls.length];
                        const len = lengths[wall] ?? 0;
                        const width = Math.min(d.width, Math.max(300, len - 200));
                        setOpenings((list) => [...list, { kind, wall, offset: Math.max(0, Math.round((len - width) / 2 / 10) * 10), width, height: d.height, sill: d.sill }]);
                      }}
                    >
                      + {kind === "door" ? "Drzwi" : "Okno"}
                    </button>
                  ))}
                </div>
                {errors
                  .filter((e) => /^(Drzwi|Okno)/.test(e))
                  .map((e) => (
                    <p key={e} className="error-text">
                      {e}
                    </p>
                  ))}
              </div>
            </div>
          )}
          {step === 3 && choice === "free" && <p>Drzwi i okna dodasz narzędziami Drzwi/Okno po narysowaniu ścian.</p>}

          {step === 4 && (
            <div className="narrow">
              <label className="field">
                <span>Nazwa projektu</span>
                <input value={name} onChange={(e) => setName(e.target.value)} style={{ gridColumn: "span 2", textAlign: "left" }} />
              </label>
              <p>
                {choice === "free"
                  ? "Utworzę pusty projekt i włączę narzędzie Ściana."
                  : `Utworzę ${SHAPE_PHRASE[shape]}: ${def.walls.length} ścian${openings.length ? `, drzwi i okna: ${openings.length}` : ""}. Wszystkie wymiary będą wiązaniami – zmienisz je potem dwuklikiem na wymiarze.`}
              </p>
              <p className="muted small">Bieżący projekt zostanie zastąpiony (zapisz go wcześniej do pliku, jeśli chcesz go zachować).</p>
            </div>
          )}
        </div>

        <footer>
          <button onClick={() => (step === 0 ? onClose() : setStep(step - 1))}>{step === 0 ? "Anuluj" : "← Wstecz"}</button>
          <div className="spacer" />
          {step < STEPS.length - 1 ? (
            <button className="primary" disabled={!canNext} onClick={() => setStep(step + 1)}>
              Dalej →
            </button>
          ) : (
            <button className="primary" onClick={finish}>
              Utwórz pomieszczenie
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

function OpeningRow({
  o,
  walls,
  startCorner,
  onChange,
  onRemove,
}: {
  o: WizardOpening;
  walls: string[];
  startCorner: (w: string) => number;
  onChange: (o: WizardOpening) => void;
  onRemove: () => void;
}) {
  return (
    <div className="opening-row">
      <div className="opening-head">
        <b>{o.kind === "door" ? "Drzwi" : "Okno"}</b>
        <label>
          na ścianie{" "}
          <select value={o.wall} onChange={(e) => onChange({ ...o, wall: e.target.value })}>
            {walls.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <button className="link" onClick={onRemove}>
          usuń
        </button>
      </div>
      <NumberField label={`Od narożnika ${startCorner(o.wall)}`} unit="mm" value={o.offset} min={0} onCommit={(v) => onChange({ ...o, offset: v })} />
      <NumberField label="Szerokość" unit="mm" value={o.width} min={100} onCommit={(v) => onChange({ ...o, width: v })} />
      <NumberField label="Wysokość" unit="mm" value={o.height} min={100} onCommit={(v) => onChange({ ...o, height: v })} />
      {o.kind === "window" && <NumberField label="Parapet (od podłogi)" unit="mm" value={o.sill} min={0} onCommit={(v) => onChange({ ...o, sill: v })} />}
    </div>
  );
}

/** Plan preview with wall letters, corner numbers and openings. */
function RoomPreview({ spec, lengths }: { spec: WizardSpec; lengths: Record<string, number> }) {
  const def = SHAPES[spec.shape];
  const ok = def.validate(spec.dims).length === 0;
  const corners = useMemo(() => def.corners(ok ? spec.dims : def.defaults), [def, ok, spec.dims]);
  const W = 300;
  const H = 260;
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min((W - 80) / Math.max(x1 - x0, 1), (H - 80) / Math.max(y1 - y0, 1));
  const S = ([x, y]: [number, number]) => [40 + (x - x0) * k + (W - 80 - (x1 - x0) * k) / 2, H - 40 - (y - y0) * k - (H - 80 - (y1 - y0) * k) / 2] as const;
  const path = corners.map((c, i) => `${i ? "L" : "M"}${S(c).join(",")}`).join("") + "Z";
  return (
    <svg className="room-preview" width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      <path d={path} fill="#fbf7f0" stroke="#475569" strokeWidth={5} strokeLinejoin="miter" />
      {spec.openings.map((o, i) => {
        const wi = def.walls.indexOf(o.wall);
        const a = corners[wi];
        const b = corners[(wi + 1) % corners.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const at = (s: number): [number, number] => [a[0] + ((b[0] - a[0]) * s) / len, a[1] + ((b[1] - a[1]) * s) / len];
        const p = S(at(Math.max(0, o.offset)));
        const q = S(at(Math.min(len, o.offset + o.width)));
        return <line key={i} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={o.kind === "door" ? "#b45309" : "#38bdf8"} strokeWidth={7} />;
      })}
      {def.walls.map((w, i) => {
        const a = corners[i];
        const b = corners[(i + 1) % corners.length];
        const m: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        // nudge the letter into the room along the inward normal (corners run counter-clockwise)
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const nx = -(b[1] - a[1]) / d;
        const ny = (b[0] - a[0]) / d;
        const p = S([m[0] + nx * (20 / k), m[1] + ny * (20 / k)]);
        return (
          <text key={w} x={p[0]} y={p[1] + 4} textAnchor="middle" className="wall-letter">
            {w}
            <tspan className="wall-len" x={p[0]} dy={13}>
              {ok ? Math.round(lengths[w] ?? 0) : "?"}
            </tspan>
          </text>
        );
      })}
      {corners.map((c, i) => {
        const p = S(c);
        return (
          <g key={i}>
            <circle cx={p[0]} cy={p[1]} r={8} fill="#1e293b" />
            <text x={p[0]} y={p[1] + 3.5} textAnchor="middle" className="corner-no">
              {i + 1}
            </text>
          </g>
        );
      })}
      {spec.shape === "rect" && !spec.square && (() => {
        const p = S(corners[0]);
        const q = S(corners[2]);
        return <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke="#7c3aed" strokeDasharray="5 4" />;
      })()}
    </svg>
  );
}

function ShapeIcon({ shape }: { shape: ShapeChoice }) {
  const paths: Record<ShapeChoice, string> = {
    rect: "M8,8H56V48H8Z",
    L: "M8,8H32V28H56V52H8Z",
    U: "M8,8H22V30H42V8H56V52H8Z",
    free: "M10,46L18,10L46,14L56,40L30,52Z",
  };
  return (
    <svg width={64} height={60} viewBox="0 0 64 60">
      <path d={paths[shape]} fill="#fbf7f0" stroke="#334155" strokeWidth={3} strokeDasharray={shape === "free" ? "5 4" : undefined} />
    </svg>
  );
}
