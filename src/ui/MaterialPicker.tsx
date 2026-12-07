import { useEffect, useRef } from "react";
import { customColor, FINISH_LABELS, materialDef, parseCustomColor, type Finish } from "../model/materials";
import { swatchStyle } from "./textures";

/**
 * A row of decor swatches; `inherit` adds a "same as the kitchen" choice (value undefined),
 * `custom` a colour picker with a matt / gloss switch.
 */
export function MaterialPicker({
  label,
  choices,
  value,
  onChange,
  inherit,
  custom = false,
}: {
  label: string;
  choices: string[];
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  inherit?: string;
  custom?: boolean;
}) {
  const current = value ?? inherit;
  const own = parseCustomColor(value);
  const input = useRef<HTMLInputElement>(null);
  const finish: Finish = own?.finish ?? "mat";
  // Commit when the colour dialog closes ("change"), not on every move inside it ("input").
  const latest = useRef({ onChange, finish });
  latest.current = { onChange, finish };
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const commit = () => latest.current.onChange(customColor(el.value, latest.current.finish));
    el.addEventListener("change", commit);
    return () => el.removeEventListener("change", commit);
  }, [custom]);
  useEffect(() => {
    if (input.current && own) input.current.value = own.hex;
  }, [own?.hex]);
  return (
    <div className="material-picker">
      <div className="material-head">
        <span>{label}</span>
        <b>{value === undefined && inherit ? `jak w kuchni (${materialDef(inherit).name})` : current ? materialDef(current).name : ""}</b>
      </div>
      <div className="swatches">
        {inherit && (
          <button
            className={`swatch inherit ${value === undefined ? "active" : ""}`}
            title="Jak w całej kuchni"
            style={swatchStyle(inherit)}
            onClick={() => onChange(undefined)}
          >
            <span>=</span>
          </button>
        )}
        {choices.map((id) => (
          <button key={id} className={`swatch ${value === id ? "active" : ""}`} title={materialDef(id).name} style={swatchStyle(id)} onClick={() => onChange(id)} />
        ))}
        {custom && (
          <label className={`swatch custom ${own ? "active" : ""}`} title="Własny kolor – wybierz z palety" style={own ? { background: own.hex } : undefined}>
            <input ref={input} type="color" defaultValue={own?.hex ?? "#8fa3b8"} />
            {!own && <span>+</span>}
          </label>
        )}
      </div>
      {own && (
        <div className="segmented finish-switch">
          {(Object.keys(FINISH_LABELS) as Finish[]).map((f) => (
            <button key={f} className={own.finish === f ? "active" : ""} onClick={() => onChange(customColor(own.hex, f))}>
              {FINISH_LABELS[f]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
