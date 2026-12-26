import { useEffect, useState } from "react";
import type { Meal, MacrosN } from "../lib/nutrition";
import { fmt } from "../lib/nutrition";
import type { LabelReading } from "../lib/api";
import { addLogs, readLabel, saveLabelFood } from "../lib/api";
import { fileToJpegBase64 } from "../lib/image";
import PhotoButtons from "./PhotoButtons";
import { ErrorNote, MacroPills, Spinner } from "./ui";

type Key = "calories" | "protein" | "carbs" | "fat" | "fiber";
const FIELDS: [Key, string, string][] = [
  ["calories", "Calories", "kcal"],
  ["protein", "Protein", "g"],
  ["carbs", "Carbs", "g"],
  ["fat", "Fat", "g"],
  ["fiber", "Fiber", "g"],
];
type Values = Record<Key, string>;
const EMPTY: Values = { calories: "", protein: "", carbs: "", fat: "", fiber: "" };

const num = (s: string) => (s.trim() === "" ? null : Number(s));
const toStr = (n: number | null | undefined) => (n == null ? "" : String(Math.round(n * 100) / 100));

/** Scan a packaged-food nutrition label: Gemini only reads the numbers; the user checks them and enters how much they ate. */
export default function LabelScan({ date, meal, onLogged }: { date: string; meal: Meal; onLogged: (m: string) => void }) {
  const [stage, setStage] = useState<"idle" | "reading" | "form">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [unit, setUnit] = useState<"g" | "ml">("g");
  const [per100, setPer100] = useState<Values>(EMPTY);
  const [servingSize, setServingSize] = useState("");
  const [servingDesc, setServingDesc] = useState<string | null>(null);
  const [qtyMode, setQtyMode] = useState<"amount" | "servings">("amount");
  const [qty, setQty] = useState("100");

  useEffect(() => {
    if (stage !== "reading") return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);

  const fill = (r: LabelReading | null) => {
    setName(r?.product_name ?? "");
    setUnit(r?.unit ?? "g");
    const p = r?.per_100;
    setPer100(p ? { calories: toStr(p.calories), protein: toStr(p.protein), carbs: toStr(p.carbs), fat: toStr(p.fat), fiber: toStr(p.fiber) } : EMPTY);
    setServingSize(r?.serving_size ? String(r.serving_size) : "");
    setServingDesc(r?.serving_description ?? null);
    if (r?.serving_size) { setQtyMode("servings"); setQty("1"); } else { setQtyMode("amount"); setQty("100"); }
    const notes = [
      r?.per_100_derived ? "This label only lists values per serving — per-100 values were worked out from the serving size." : null,
      r?.warnings,
    ].filter(Boolean);
    setWarning(notes.length ? notes.join(" ") : null);
    setStage("form");
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null); setWarning(null);
    try {
      // Larger than meal photos so small label text stays legible.
      const { base64, preview } = await fileToJpegBase64(file, 1600);
      setPreview(preview);
      setStage("reading");
      const r = await readLabel(base64, "image/jpeg");
      if (!r.is_label) {
        setStage("idle");
        setError("Couldn't find a readable nutrition table in that photo. Try a closer, straight-on shot of the label in good light — or enter the values by hand.");
        return;
      }
      fill(r);
    } catch (e) {
      setStage("idle");
      setError((e as Error).message);
    }
  };

  // ---- derived values
  const size = Number(servingSize) > 0 ? Number(servingSize) : null;
  const q = Number(qty) > 0 ? Number(qty) : 0;
  const amount = qtyMode === "servings" && size ? q * size : q; // in g or ml
  const k = amount / 100;
  const v = (key: Key) => num(per100[key]);
  const eaten: MacrosN = {
    calories: (v("calories") ?? 0) * k,
    protein: (v("protein") ?? 0) * k,
    carbs: (v("carbs") ?? 0) * k,
    fat: (v("fat") ?? 0) * k,
    fiber: v("fiber") == null ? null : v("fiber")! * k,
  };
  const invalid = FIELDS.some(([key]) => { const n = num(per100[key]); return n != null && (!Number.isFinite(n) || n < 0); });
  const canLog = !saving && !invalid && v("calories") != null && amount > 0;
  const qtyLabel = qtyMode === "servings" && size
    ? `${fmt(q, 2)} serving${q === 1 ? "" : "s"} (${fmt(amount)} ${unit})`
    : `${fmt(amount)} ${unit}`;

  const log = async () => {
    setSaving(true); setError(null);
    try {
      const title = name.trim();
      // A named label joins the food library; without a name it is only logged.
      const foodId = title ? await saveLabelFood({
        name: title, unit,
        calories: v("calories")!, protein: v("protein") ?? 0, carbs: v("carbs") ?? 0, fat: v("fat") ?? 0, fiber: v("fiber"),
        servings: size
          ? [{ id: "s1", label: `1 serving (${fmt(size, 1)} ${unit})`, amount: size }]
          : [{ id: "s1", label: `${fmt(amount, 1)} ${unit}`, amount }],
      }) : null;
      await addLogs([{
        log_date: date, meal, source: "label", food_id: foodId,
        name: title || "Packaged food", grams: Math.round(amount * 10) / 10, quantity_label: qtyLabel,
        calories: eaten.calories, protein: eaten.protein, carbs: eaten.carbs, fat: eaten.fat, fiber: eaten.fiber,
      }]);
      onLogged(title ? `Logged and saved ${title} (${fmt(eaten.calories)} kcal)` : `Logged packaged food (${fmt(eaten.calories)} kcal)`);
      reset();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const reset = () => { setStage("idle"); setPreview(null); setWarning(null); setPer100(EMPTY); setName(""); };

  // ---- UI
  if (stage !== "form") {
    return (
      <div className="card space-y-3 p-5">
        {stage === "reading" ? (
          <div className="flex flex-col items-center gap-3 py-6">
            {preview && <img src={preview} alt="Label" className="max-h-56 rounded-xl object-contain ring-1 ring-stone-200" />}
            <div className="flex items-center gap-2 text-sm font-medium text-stone-700"><Spinner className="text-brand-600" /> Reading the label… {elapsed}s</div>
            {elapsed >= 15 && <span className="text-xs text-stone-500">Gemini is busy — also asking a backup model…</span>}
          </div>
        ) : (
          <>
            <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files?.[0]); }}
              className="flex w-full flex-col items-center gap-2 rounded-[1.1rem] bg-violet-50 px-4 py-8 text-stone-600 ring-1 ring-violet-100 ring-inset">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-white text-3xl shadow-sm">🏷️</span>
              <span className="text-[0.9375rem] font-semibold text-stone-900">Add a photo of the nutrition label</span>
              <span className="text-center text-xs text-stone-500">Gemini reads the numbers off the "Nutritional information" table — you check them and enter how much you had.</span>
              <div className="mt-3 w-full max-w-sm"><PhotoButtons onFile={onFile} /></div>
            </div>
            <ErrorNote error={error} />
            <button className="text-sm text-brand-700 underline-offset-2 hover:underline" onClick={() => fill(null)}>
              No photo? Enter label values by hand
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start gap-4">
        {preview && <img src={preview} alt="Label" className="h-32 w-32 shrink-0 rounded-xl object-cover ring-1 ring-stone-200" />}
        <div className="min-w-0 flex-1 space-y-2">
          <label className="block text-xs font-medium text-stone-500">Product name
            <input className="input mt-1 w-full" value={name} placeholder="e.g. Amul High Protein Milk" onChange={(e) => setName(e.target.value)} />
          </label>
          <p className="text-xs text-stone-500">{name.trim() ? "Saved under this name, so next time you can just search for it." : "Optional. Add a name to save this product for next time."}</p>
          {warning && <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">⚠️ {warning}</div>}
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="section-title">
            Per 100{" "}
            <select className="rounded-md border border-stone-200 bg-white px-1 text-sm" value={unit} onChange={(e) => setUnit(e.target.value as "g" | "ml")}>
              <option value="g">g</option><option value="ml">ml</option>
            </select>
            <span className="ml-2 text-xs font-normal text-stone-500">check these against the label</span>
          </h3>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {FIELDS.map(([key, label, u]) => (
            <label key={key} className="block text-xs font-medium text-stone-500">{label} <span className="font-normal">({u})</span>
              <input className="input mt-1 w-full" inputMode="decimal" value={per100[key]}
                placeholder={key === "fiber" ? "n/a" : key === "calories" ? "required" : "0"}
                onChange={(e) => setPer100({ ...per100, [key]: e.target.value })} />
            </label>
          ))}
        </div>
        {invalid && <p className="mt-1 text-xs text-rose-600">Values must be positive numbers.</p>}
      </div>

      <div className="space-y-3 rounded-2xl bg-stone-50 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-xs font-medium text-stone-500">Serving size ({unit})
            <input className="input mt-1 block max-w-28" inputMode="decimal" value={servingSize} placeholder="optional"
              onChange={(e) => { setServingSize(e.target.value); if (!(Number(e.target.value) > 0)) setQtyMode("amount"); }} />
          </label>
          {servingDesc && <span className="pb-2 text-xs text-stone-500">Label: {servingDesc}</span>}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-xs font-medium text-stone-500">How much did you have?
            <input className="input mt-1 block max-w-28" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
          </label>
          <div className="inline-flex rounded-[0.7rem] bg-stone-200/70 p-[3px]">
            <button onClick={() => { if (qtyMode !== "amount") { setQtyMode("amount"); setQty(String(Math.round(amount) || 100)); } }}
              className={`rounded-[0.55rem] px-3.5 py-1.5 text-sm font-medium transition ${qtyMode === "amount" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500"}`}>{unit}</button>
            <button disabled={!size} title={size ? "" : "Enter a serving size first"}
              onClick={() => { if (qtyMode !== "servings" && size) { setQtyMode("servings"); setQty(String(Math.round((amount / size) * 100) / 100 || 1)); } }}
              className={`rounded-[0.55rem] px-3.5 py-1.5 text-sm font-medium transition disabled:opacity-40 ${qtyMode === "servings" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500"}`}>servings</button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200/70 pt-4">
        <div className="space-y-1">
          <div className="text-xs text-stone-500">You're logging <b className="text-stone-700">{qtyLabel}</b></div>
          <MacroPills m={eaten} noFiber={eaten.fiber == null} />
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={reset}>Cancel</button>
          <button className="btn-primary" disabled={!canLog} onClick={log}>{saving ? <Spinner /> : "Log it"}</button>
        </div>
      </div>
      <ErrorNote error={error} />
    </div>
  );
}
