import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { Food, MacrosN, Meal } from "../lib/nutrition";
import { MEALS, MEAL_LABEL, fmt, forGrams } from "../lib/nutrition";
import { searchFoods } from "../lib/api";

/** Nutrient chips. `noFiber` = the source food has no fiber value in the database. */
export function MacroPills({ m, compact = false, noFiber = false }: { m: MacrosN; compact?: boolean; noFiber?: boolean }) {
  const cls = compact ? "text-[11px] px-1.5 py-px" : "text-xs px-2 py-0.5";
  return (
    <div className="flex flex-wrap gap-1">
      <span className={`${cls} rounded-full bg-stone-100 font-semibold text-stone-800 tabular-nums`}>{fmt(m.calories)} kcal</span>
      <span className={`${cls} rounded-full tabular-nums bg-blue-50 text-protein`}>P {fmt(m.protein, 1)}g</span>
      <span className={`${cls} rounded-full tabular-nums bg-amber-50 text-[#c56a00]`}>C {fmt(m.carbs, 1)}g</span>
      <span className={`${cls} rounded-full tabular-nums bg-rose-50 text-fat`}>F {fmt(m.fat, 1)}g</span>
      <span className={`${cls} rounded-full tabular-nums bg-violet-50 text-fiber`} title={noFiber ? "No fiber value in the database for this food" : "Fiber"}>
        Fib {noFiber || m.fiber == null ? "n/a" : `${fmt(m.fiber, 1)}g`}
      </span>
    </div>
  );
}

export function ProgressBar({
  label, value, goal, unit, color,
}: { label: string; value: number; goal: number; unit: string; color: string }) {
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  const over = goal > 0 && value > goal * 1.05;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-[0.9375rem]">
        <span className="font-medium text-stone-800">{label}</span>
        <span className={`tabular-nums ${over ? "font-semibold text-fat" : "text-stone-500"}`}>
          <b className={over ? "" : "font-semibold text-stone-900"}>{fmt(value, unit === "g" ? 1 : 0)}</b> / {fmt(goal)} {unit}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-stone-100">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: over ? "#ff2d55" : color, transition: "width 600ms var(--ease-spring)" }} />
      </div>
    </div>
  );
}

/** iOS-style segmented control with a sliding thumb. */
export function Segmented<T extends string>({
  value, onChange, options, size = "md", className = "",
}: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, React.ReactNode])[]; size?: "sm" | "md"; className?: string }) {
  const idx = Math.max(0, options.findIndex(([v]) => v === value));
  const pad = size === "sm" ? "px-2.5 py-1 text-[0.8125rem]" : "px-3 py-1.5 text-[0.875rem]";
  return (
    <div role="tablist" className={`relative grid rounded-[0.7rem] bg-stone-200/70 p-[3px] ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span aria-hidden className="absolute top-[3px] bottom-[3px] left-[3px] rounded-[0.55rem] bg-white shadow-[0_1px_3px_rgb(0_0_0/0.12),0_1px_1px_rgb(0_0_0/0.04)]"
        style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${idx * 100}%)`, transition: "transform 320ms var(--ease-spring)" }} />
      {options.map(([v, label]) => (
        <button key={v} type="button" role="tab" aria-selected={v === value} onClick={() => onChange(v)}
          className={`relative z-10 flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[0.55rem] font-medium transition-colors ${pad} ${v === value ? "text-stone-900" : "text-stone-500 hover:text-stone-800"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function MealSelect({ value, onChange }: { value: Meal; onChange: (m: Meal) => void }) {
  return <Segmented value={value} onChange={onChange} size="sm" options={MEALS.map((m) => [m, MEAL_LABEL[m]] as const)} />;
}

/** Floating capsule toast, above the tab bar. */
export function Toast({ children, onClose }: { children: React.ReactNode; onClose?: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-4 md:bottom-8">
      <div role="status" className="glass pointer-events-auto flex animate-toast items-center gap-3 rounded-full py-2.5 pr-2.5 pl-4 text-[0.9375rem] font-medium text-stone-900 shadow-[0_8px_32px_rgb(0_0_0/0.16)] ring-1 ring-black/5">
        {children}
        {onClose && <button className="rounded-full px-2 text-stone-400 hover:text-stone-700" onClick={onClose} aria-label="Dismiss">✕</button>}
      </div>
    </div>
  );
}

/** Concentric activity-style progress rings. */
export function Rings({ rings, size = 152 }: { rings: { value: number; goal: number; color: string; label: string }[]; size?: number }) {
  const stroke = size * 0.105, gap = stroke * 0.22;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
      aria-label={rings.map((r) => `${r.label} ${Math.round((r.value / (r.goal || 1)) * 100)}%`).join(", ")}>
      {rings.map((r, i) => {
        const radius = size / 2 - stroke / 2 - i * (stroke + gap);
        const c = 2 * Math.PI * radius;
        const pct = r.goal > 0 ? Math.min(1, r.value / r.goal) : 0;
        return (
          <g key={r.label} transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={r.color} strokeOpacity={0.16} strokeWidth={stroke} />
            <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={r.color} strokeWidth={stroke} strokeLinecap="round"
              strokeDasharray={c} strokeDashoffset={c * (1 - pct)} style={{ transition: "stroke-dashoffset 900ms var(--ease-spring)" }}
              opacity={pct === 0 ? 0 : 1} />
          </g>
        );
      })}
    </svg>
  );
}

const ICON_PATHS = {
  diary: "M6 4h11a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1Zm0 13.5A1.5 1.5 0 0 1 7.5 16H19M9 8h6M9 11h4",
  add: "M12 5v14M5 12h14",
  recipes: "M7 10h10v7a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3v-7Zm-3 0h16M9 4.5c0 1 1 1.5 1 2.5M13 4c0 1 1 1.5 1 2.5",
  insights: "M4 19h16M7 16v-4M11 16V8M15 16v-6M19 16V5",
  goals: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  camera: "M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-9ZM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
  tag: "M3.5 12.5V5a1.5 1.5 0 0 1 1.5-1.5h7.5l8 8a1.5 1.5 0 0 1 0 2.1l-6.4 6.4a1.5 1.5 0 0 1-2.1 0l-8.5-7.5ZM8 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm9 2-4-4",
  trash: "M5 7h14M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2",
  chevronL: "M15 5l-7 7 7 7",
  chevronR: "M9 5l7 7-7 7",
  plus: "M12 6v12M6 12h12",
} as const;

export function Icon({ name, className = "h-5 w-5", strokeWidth = 1.8 }: { name: keyof typeof ICON_PATHS; className?: string; strokeWidth?: number }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />;
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="rounded-2xl bg-rose-50 px-4 py-3 text-[0.875rem] text-rose-700">{error}</div>;
}

export function DietDot({ diet }: { diet: string | null }) {
  const veg = diet === "veg";
  return (
    <span
      title={veg ? "Veg" : "Non-veg"}
      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${veg ? "border-green-600" : "border-red-700"}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${veg ? "bg-green-600" : "bg-red-700"}`} />
    </span>
  );
}

/** Debounced search box over the nutrient database. */
export function FoodSearch({
  onPick, placeholder = "Search 5,000+ foods — e.g. dal tadka, roti, paneer", autoFocus = false,
}: { onPick: (f: Food) => void; placeholder?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Food[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const reqId = useRef(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return; }
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await searchFoods(term, 20);
        if (id === reqId.current) { setResults(r); setError(null); setOpen(true); }
      } catch (e) {
        if (id === reqId.current) setError((e as Error).message);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div className="relative" ref={boxRef}>
      <div className="relative">
        <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2 9a7 7 0 1112.45 4.39l3.08 3.08a.75.75 0 11-1.06 1.06l-3.08-3.08A7 7 0 012 9z" clipRule="evenodd" /></svg>
        <input
          className="input pl-9 pr-9"
          value={q}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onFocus={() => results.length && setOpen(true)}
          onChange={(e) => setQ(e.target.value)}
        />
        {loading && <Spinner className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400" />}
      </div>
      <ErrorNote error={error} />
      {open && q.trim().length >= 2 && !loading && (
        <div className="absolute z-30 mt-2 max-h-96 w-full animate-enter overflow-auto rounded-2xl bg-white p-1 shadow-[0_12px_40px_rgb(0_0_0/0.14)] ring-1 ring-black/5">
          {results.length === 0 ? (
            <div className="px-3 py-4 text-center text-sm text-stone-500">No foods match “{q}”. Try a simpler name.</div>
          ) : (
            results.map((f) => (
              <button
                key={f.id}
                type="button"
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-stone-100 active:bg-stone-200"
                onClick={() => { onPick(f); setQ(""); setResults([]); setOpen(false); }}
              >
                <DietDot diet={f.diet} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{f.name}</div>
                  <div className="truncate text-xs text-stone-500">
                    {f.hindi_name ? `${f.hindi_name} · ` : ""}{f.category}
                  </div>
                </div>
                <div className="shrink-0 text-right text-xs text-stone-500">
                  <div className="font-semibold text-stone-700">{fmt(f.calories)} kcal</div>
                  <div>per 100 g</div>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** Choose a portion: a DB serving × count, or custom grams. Reports grams + label. */
export function QuantityPicker({
  food, grams, onChange,
}: { food: Food; grams: number; onChange: (grams: number, label: string) => void }) {
  const servings = food.servings ?? [];
  const [mode, setMode] = useState<string>(() => {
    const match = servings.find((s) => s.amount === grams);
    return match ? match.id : "custom";
  });
  const [count, setCount] = useState(1);

  const emit = (m: string, c: number, g?: number) => {
    if (m === "custom") {
      const val = g ?? grams;
      onChange(val, `${fmt(val)} g`);
    } else {
      const s = servings.find((x) => x.id === m)!;
      onChange(Math.round(s.amount * c * 10) / 10, c === 1 ? s.label : `${c} × ${s.label}`);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        className="input w-auto min-w-40"
        value={mode}
        onChange={(e) => { setMode(e.target.value); emit(e.target.value, count); }}
      >
        {servings.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        <option value="custom">Custom grams…</option>
      </select>
      {mode === "custom" ? (
        <div className="flex items-center gap-1">
          <input
            type="number" min={1} step={5}
            className="input w-24"
            value={grams}
            onChange={(e) => emit("custom", 1, Math.max(0, Number(e.target.value)))}
          />
          <span className="text-sm text-stone-500">g</span>
        </div>
      ) : (
        <div className="flex items-center gap-1">
          <span className="text-sm text-stone-500">×</span>
          <input
            type="number" min={0.25} step={0.5}
            className="input w-20"
            value={count}
            onChange={(e) => { const c = Math.max(0, Number(e.target.value)); setCount(c); emit(mode, c); }}
          />
          <span className="text-xs text-stone-400">= {fmt(grams)} g</span>
        </div>
      )}
    </div>
  );
}

export function defaultGrams(food: Food) {
  return food.servings?.find((s) => s.id !== "100g")?.amount ?? food.servings?.[0]?.amount ?? 100;
}

export function defaultLabel(food: Food) {
  return food.servings?.find((s) => s.id !== "100g")?.label ?? food.servings?.[0]?.label ?? "100 g";
}

export { forGrams };
