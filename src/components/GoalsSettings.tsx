import { useState } from "react";
import type { Goals } from "../lib/nutrition";
import { fmt } from "../lib/nutrition";
import { saveGoals } from "../lib/api";
import { ErrorNote, Spinner } from "./ui";

const FIELDS: { key: keyof Goals; label: string; unit: string }[] = [
  { key: "goal_calories", label: "Calories", unit: "kcal" },
  { key: "goal_protein", label: "Protein", unit: "g" },
  { key: "goal_carbs", label: "Carbs", unit: "g" },
  { key: "goal_fat", label: "Fat", unit: "g" },
  { key: "goal_fiber", label: "Fiber", unit: "g" },
];

export default function GoalsSettings({ goals, onSaved }: { goals: Goals; onSaved: (g: Goals) => void }) {
  const [g, setG] = useState<Goals>(goals);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Quick calculator: weight-based protein + calorie target
  const [weight, setWeight] = useState(70);
  const [aim, setAim] = useState<"lose" | "maintain" | "gain">("maintain");

  function suggest() {
    const maintenance = weight * 30; // rough sedentary-to-light estimate
    const calories = Math.round(aim === "lose" ? maintenance - 400 : aim === "gain" ? maintenance + 300 : maintenance);
    const protein = Math.round(weight * (aim === "maintain" ? 1.2 : 1.6));
    const fat = Math.round((calories * 0.28) / 9);
    const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));
    setG({ ...g, goal_calories: calories, goal_protein: protein, goal_fat: fat, goal_carbs: carbs });
  }

  async function save() {
    setBusy(true); setError(null); setMsg(null);
    try { await saveGoals(g); onSaved(g); setMsg("Goals saved."); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }


  const macroKcal = g.goal_protein * 4 + g.goal_carbs * 4 + g.goal_fat * 9;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card space-y-4 p-5">
        <h2 className="section-title text-[1.25rem]">Daily goals</h2>
        <div className="grid grid-cols-2 gap-3">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <label className="label">{f.label} ({f.unit})</label>
              <input type="number" min={0} className="input" value={Number(g[f.key] ?? 0)}
                onChange={(e) => setG({ ...g, [f.key]: Math.max(0, Number(e.target.value)) })} />
            </div>
          ))}
        </div>
        <p className="text-xs text-stone-500">Macros add up to {fmt(macroKcal)} kcal {Math.abs(macroKcal - g.goal_calories) > 100 && <span className="text-amber-600">(differs from your calorie goal)</span>}</p>
        <ErrorNote error={error} />
        {msg && <div className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-700">{msg}</div>}
        <button className="btn-primary" onClick={save} disabled={busy}>{busy && <Spinner />}Save goals</button>
      </div>

      <div className="space-y-4">
        <div className="card space-y-3 p-5">
          <h3 className="section-title">Suggest goals for me</h3>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="label">Weight (kg)</label>
              <input type="number" className="input w-24" value={weight} onChange={(e) => setWeight(Number(e.target.value))} />
            </div>
            <div>
              <label className="label">Aim</label>
              <select className="input" value={aim} onChange={(e) => setAim(e.target.value as typeof aim)}>
                <option value="lose">Lose fat</option>
                <option value="maintain">Maintain</option>
                <option value="gain">Build muscle</option>
              </select>
            </div>
            <button className="btn-outline" onClick={suggest}>Fill in</button>
          </div>
          <p className="text-xs text-stone-400">A rough starting point (≈30 kcal/kg). Review, then Save.</p>
        </div>

      </div>
    </div>
  );
}
