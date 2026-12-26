import { useEffect, useRef, useState } from "react";
import type { Food, Meal } from "../lib/nutrition";
import { fiberOrNull, fmt, forGrams, guessMeal, sum } from "../lib/nutrition";
import type { DetectedItem } from "../lib/api";
import { addLogs, detectFoods, matchDetected, saveCorrection } from "../lib/api";
import { fileToJpegBase64 } from "../lib/image";
import LabelScan from "./LabelScan";
import NutrientFields from "./NutrientFields";
import PhotoButtons from "./PhotoButtons";
import { DietDot, ErrorNote, FoodSearch, Icon, MacroPills, MealSelect, QuantityPicker, Segmented, SourceTag, Spinner, Toast, defaultGrams, defaultLabel } from "./ui";

type Mode = "photo" | "label" | "search";

export default function AddFood({ date, initialMeal, onLogged }: { date: string; initialMeal?: Meal; onLogged: () => void }) {
  const [mode, setMode] = useState<Mode>("photo");
  const [meal, setMeal] = useState<Meal>(initialMeal ?? guessMeal());
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number>(undefined);

  const logged = (msg: string) => {
    setToast(msg);
    onLogged();
    window.clearTimeout(toastTimer.current); // so an earlier message can't hide this one early
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Segmented value={mode} onChange={setMode} className="w-full sm:w-auto"
          options={[
            ["photo", <><Icon name="camera" className="h-4 w-4" />Meal photo</>],
            ["label", <><Icon name="tag" className="h-4 w-4" />Label</>],
            ["search", <><Icon name="search" className="h-4 w-4" />Search</>],
          ] as const} />
        <div className="flex items-center gap-2">
          <span className="text-[0.8125rem] font-medium text-stone-500">Meal</span>
          <MealSelect value={meal} onChange={setMeal} />
        </div>
      </div>

      {toast && <Toast onClose={() => setToast(null)}><span className="grid h-6 w-6 place-items-center rounded-full bg-brand-500 text-xs text-white">✓</span>{toast}</Toast>}

      {mode === "photo" && <PhotoLog date={date} meal={meal} onLogged={logged} />}
      {mode === "label" && <LabelScan date={date} meal={meal} onLogged={logged} />}
      {mode === "search" && <SearchLog date={date} meal={meal} onLogged={logged} />}
    </div>
  );
}

// ---------------------------------------------------------------- Search

function SearchLog({ date, meal, onLogged }: { date: string; meal: Meal; onLogged: (m: string) => void }) {
  const [food, setFood] = useState<Food | null>(null);
  const [grams, setGrams] = useState(100);
  const [label, setLabel] = useState("100 g");
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = (f: Food) => { setFood(f); setEdited(false); setError(null); setGrams(defaultGrams(f)); setLabel(defaultLabel(f)); };
  const m = food ? forGrams(food, grams) : null;

  async function add() {
    if (!food || !m || grams <= 0) return;
    setBusy(true); setError(null);
    try {
      if (edited) await saveCorrection(food);
      await addLogs([{ log_date: date, meal, source: "search", food_id: food.id, name: food.name, grams, quantity_label: label, ...m, fiber: fiberOrNull(food, m) }]);
      onLogged(`Added ${food.name} (${fmt(m.calories)} kcal)`);
      setFood(null);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="card space-y-4 p-4 sm:p-5">
      <FoodSearch onPick={pick} autoFocus />
      {food && m && (
        <div className="animate-enter space-y-3 rounded-2xl bg-stone-50 p-4">
          <div className="flex items-start gap-2">
            <DietDot diet={food.diet} />
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2"><span className="section-title">{food.name}</span><SourceTag food={{ ...food, verified: food.verified || edited }} /></div>
              <div className="text-xs text-stone-500">{fmt(food.calories)} kcal per 100 {food.unit}</div>
            </div>
            <button className="grid h-7 w-7 place-items-center rounded-full bg-stone-200/70 text-xs text-stone-500 hover:text-stone-800" onClick={() => setFood(null)} aria-label="Clear">✕</button>
          </div>
          <QuantityPicker key={food.id} food={food} grams={grams} onChange={(g, l) => { setGrams(g); setLabel(l); }} />
          <NutrientFields food={food} grams={grams} onChange={(f) => { setFood(f); setEdited(true); }} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 text-xs text-stone-500">
              {edited ? "Your values will be saved for this food and used next time." : `Values are for ${label}. Tap a number to correct it.`}
            </p>
            <button className="btn-primary" onClick={add} disabled={busy || grams <= 0}>{busy && <Spinner />}Add {fmt(m.calories)} kcal</button>
          </div>
          <ErrorNote error={error} />
        </div>
      )}
      {!food && <p className="px-1 text-[0.875rem] text-stone-500">Your saved foods come up first, even with typos. For anything new, AI finds the nutrients and saves them for next time.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Photo

type Row = {
  key: number;
  detected: DetectedItem;
  candidates: Food[];
  food: Food | null;
  grams: number;
  include: boolean;
  replacing: boolean;
  editing: boolean; // nutrient fields open
  edited: boolean; // nutrients changed by the user
};

function PhotoLog({ date, meal, onLogged }: { date: string; meal: Meal; onLogged: (m: string) => void }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [stage, setStage] = useState<"idle" | "detecting" | "matching" | "review">("idle");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (stage !== "detecting") return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null); setRows([]);
    try {
      const { base64, preview } = await fileToJpegBase64(file);
      setPreview(preview);
      setStage("detecting");
      const items = await detectFoods(base64, "image/jpeg");
      if (!items.length) { setStage("idle"); setError("No food detected in that photo. Try a clearer, top-down shot — or search manually."); return; }
      setStage("matching");
      const matched = await Promise.all(items.map(matchDetected));
      setRows(items.map((d, i) => ({
        key: i, detected: d, candidates: matched[i], food: matched[i][0] ?? null,
        grams: d.estimated_grams, include: matched[i].length > 0, replacing: matched[i].length === 0, editing: false, edited: false,
      })));
      setStage("review");
    } catch (e) {
      setStage("idle");
      setError((e as Error).message);
    }
  }

  const working = stage === "detecting" || stage === "matching";
  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const active = rows.filter((r) => r.include && r.food && r.grams > 0);
  const total = sum(active.map((r) => forGrams(r.food!, r.grams)));

  async function logAll() {
    setSaving(true); setError(null);
    try {
      await Promise.all(active.filter((r) => r.edited).map((r) => saveCorrection(r.food!)));
      await addLogs(active.map((r) => ({
        log_date: date, meal, source: "photo" as const, food_id: r.food!.id, name: r.food!.name, grams: r.grams,
        quantity_label: r.detected.quantity_description ? `${r.detected.quantity_description} (~${fmt(r.grams)} g)` : `${fmt(r.grams)} g`,
        ...forGrams(r.food!, r.grams),
        fiber: fiberOrNull(r.food!, forGrams(r.food!, r.grams)),
      })));
      onLogged(`Logged ${active.length} item${active.length > 1 ? "s" : ""} from photo (${fmt(total.calories)} kcal)`);
      setRows([]); setPreview(null); setStage("idle");
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex flex-col items-center gap-5 sm:flex-row">
          <div className="w-full shrink-0 space-y-3 sm:w-64">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); if (!working) onFile(e.dataTransfer.files?.[0]); }}
              className="relative flex h-44 w-full items-center justify-center overflow-hidden rounded-[1.1rem] bg-brand-50 text-brand-700 ring-1 ring-brand-100 ring-inset"
            >
              {preview ? <img src={preview} alt="Meal" className="h-full w-full object-cover" /> : (
                <div className="flex flex-col items-center text-center"><span className="grid h-14 w-14 place-items-center rounded-full bg-white text-brand-600 shadow-sm"><Icon name="camera" className="h-7 w-7" /></span><div className="mt-3 text-[0.9375rem] font-semibold">Add a photo of your meal</div><div className="text-[0.8125rem] text-brand-700/70 pointer-coarse:hidden">or drop an image here</div></div>
              )}
              {working && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/75 text-sm font-medium text-stone-700 backdrop-blur-md">
                  <Spinner className="h-6 w-6 text-brand-600" />
                  {stage === "detecting" ? `Gemini is identifying foods… ${elapsed}s` : "Checking your saved foods…"}
                  {stage === "detecting" && elapsed >= 12 && <span className="px-4 text-center text-xs font-normal text-stone-500">Gemini is busy — also asking a backup model…</span>}
                </div>
              )}
            </div>
            <PhotoButtons onFile={onFile} disabled={working} />
          </div>
          <div className="space-y-2 text-sm text-stone-600">
            <p className="section-title text-stone-900">How it works</p>
            <ol className="list-inside list-decimal space-y-1">
              <li>Gemini identifies each dish, its weight and its nutrients.</li>
              <li>Dishes you already have use your saved values; new ones are saved.</li>
              <li>Check the items and grams, then log them in one tap.</li>
            </ol>
            <p className="text-xs text-stone-400">Tip: shoot from above in good light, with the whole plate in frame.</p>
          </div>
        </div>
        <div className="mt-3"><ErrorNote error={error} /></div>
      </div>

      {stage === "review" && (
        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="section-title">Detected {rows.length} item{rows.length !== 1 && "s"}</h3>
            <button className="btn-ghost text-xs" onClick={() => setRows((rs) => [...rs, {
              key: Date.now(), detected: { name: "Added manually", search_terms: [], quantity_description: null, estimated_grams: 100, confidence: null, food: null },
              candidates: [], food: null, grams: 100, include: true, replacing: true, editing: false, edited: false,
            }])}>+ Add missing item</button>
          </div>
          <ul className="space-y-3">
            {rows.map((r) => {
              const m = r.food ? forGrams(r.food, r.grams) : null;
              return (
                <li key={r.key} className={`rounded-2xl p-3 transition-opacity ${r.include ? "bg-stone-50" : "bg-stone-50 opacity-50"}`}>
                  <div className="flex items-start gap-3">
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-brand-600" checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="text-xs text-stone-500">
                        Detected: <b className="text-stone-700">{r.detected.name}</b>
                        {r.detected.quantity_description && ` · ${r.detected.quantity_description}`}
                        {r.detected.confidence != null && ` · ${Math.round(r.detected.confidence * 100)}% sure`}
                      </div>
                      {r.replacing ? (
                        <div className="space-y-1">
                          <FoodSearch onPick={(f) => update(r.key, { food: f, replacing: false, include: true, edited: false, candidates: [f, ...r.candidates.filter((c) => c.id !== f.id)] })}
                            placeholder={`Search a match for “${r.detected.name}”`} />
                          {r.food && <button className="text-xs text-stone-500 hover:text-stone-800" onClick={() => update(r.key, { replacing: false })}>Cancel</button>}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <select className="input w-auto max-w-full flex-1" value={r.food?.id ?? ""}
                            onChange={(e) => update(r.key, { food: r.candidates.find((c) => c.id === e.target.value) ?? null, edited: false })}>
                            {r.candidates.map((c) => <option key={c.id} value={c.id}>{c.name} — {fmt(c.calories)} kcal/100 {c.unit}</option>)}
                          </select>
                          <button className="btn-ghost px-2 text-xs" onClick={() => update(r.key, { replacing: true })}>Search other</button>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1 text-sm">
                          <input type="number" min={1} step={10} className="input w-24" value={r.grams}
                            onChange={(e) => update(r.key, { grams: Math.max(0, Number(e.target.value)) })} /> g
                        </label>
                        {m && <MacroPills m={m} compact noFiber={r.food?.fiber == null} />}
                        {m && <button className="text-xs font-medium text-brand-700 hover:underline" onClick={() => update(r.key, { editing: !r.editing })}>{r.editing ? "Done" : "Edit values"}</button>}
                      </div>
                      {r.editing && r.food && <NutrientFields food={r.food} grams={r.grams} onChange={(f) => update(r.key, { food: f, edited: true })} />}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-200/70 pt-4">
            <div><div className="mb-1 text-[0.8125rem] font-medium text-stone-500">Plate total</div><MacroPills m={total} /></div>
            <button className="btn-primary" disabled={!active.length || saving} onClick={logAll}>
              {saving && <Spinner />}Log {active.length} item{active.length !== 1 && "s"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
