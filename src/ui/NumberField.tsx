import { useEffect, useState } from "react";

interface Props {
  label: string;
  unit?: string;
  value: number | undefined;
  placeholder?: string;
  min?: number;
  onCommit: (v: number) => void;
}

/** Numeric input that accepts a decimal comma and commits on Enter or blur. */
export function NumberField({ label, unit, value, placeholder, min, onCommit }: Props) {
  const shown = value === undefined ? "" : String(Math.round(value * 10) / 10).replace(".", ",");
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);

  const commit = () => {
    const v = Number(text.replace(",", ".").trim());
    if (text.trim() === "" || !Number.isFinite(v) || (min !== undefined && v < min)) {
      setText(shown);
      return;
    }
    if (v !== value) onCommit(v);
  };

  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={text}
        placeholder={placeholder}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setText(shown);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {unit && <em>{unit}</em>}
    </label>
  );
}
