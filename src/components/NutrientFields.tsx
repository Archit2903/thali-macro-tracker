import { useState } from "react";
import type { Food } from "../lib/nutrition";

type Key = "calories" | "protein" | "carbs" | "fat" | "fiber";
const FIELDS: [Key, string, string][] = [
  ["calories", "Calories", "kcal"],
  ["protein", "Protein", "g"],
  ["carbs", "Carbs", "g"],
  ["fat", "Fat", "g"],
  ["fiber", "Fiber", "g"],
];

/** Editable nutrients for the chosen quantity. Edits are converted back to per-100 values on the food. */
export default function NutrientFields({ food, grams, onChange }: { food: Food; grams: number; onChange: (f: Food) => void }) {
  // Keep what is being typed ("1.") until the field loses focus.
  const [typing, setTyping] = useState<{ key: Key; text: string } | null>(null);
  const shown = (key: Key) => {
    if (typing?.key === key) return typing.text;
    const v = food[key];
    return v == null ? "" : String(Math.round(v * (grams / 100) * 10) / 10);
  };
  const edit = (key: Key, text: string) => {
    if (!/^\d*[.,]?\d*$/.test(text)) return;
    setTyping({ key, text });
    const n = text.trim() === "" ? null : Number(text.replace(",", "."));
    if (n != null && !Number.isFinite(n)) return;
    const per100 = n == null ? (key === "fiber" ? null : 0) : Math.round((n / grams) * 10000) / 100;
    onChange({ ...food, [key]: per100 });
  };
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {FIELDS.map(([key, label, unit]) => (
        <label key={key} className={`block text-xs font-medium text-stone-500 ${key === "calories" ? "col-span-2 sm:col-span-1" : ""}`}>
          {label} <span className="font-normal">({unit})</span>
          <input className="input mt-1 w-full tabular-nums ring-1 ring-stone-200/80 ring-inset bg-white!" inputMode="decimal" disabled={grams <= 0}
            placeholder={key === "fiber" ? "n/a" : "0"} value={shown(key)}
            onFocus={(e) => e.target.select()} onBlur={() => setTyping(null)} onChange={(e) => edit(key, e.target.value)} />
        </label>
      ))}
    </div>
  );
}
