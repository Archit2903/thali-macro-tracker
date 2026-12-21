import { useCallback, useEffect, useState } from "react";
import type { Food, Meal } from "../lib/nutrition";
import { fmt, forGrams, guessMeal, prettyDate, scale, sum } from "../lib/nutrition";
import type { RecipeSummary } from "../lib/api";
import { addLogs, deleteRecipe, getRecipeIngredients, listRecipes, saveRecipe } from "../lib/api";
import { DietDot, ErrorNote, FoodSearch, MacroPills, MealSelect, Spinner, Toast } from "./ui";

type Ing = { key: number; food: Food; grams: number };

export default function Recipes({ date, onLogged }: { date: string; onLogged: () => void }) {
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id?: string; name: string; portions: number; ings: Ing[] } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRecipes(await listRecipes()); setError(null); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function edit(r: RecipeSummary) {
    try {
      const ings = await getRecipeIngredients(r.recipe_id);
      setEditing({ id: r.recipe_id, name: r.name, portions: r.portions, ings: ings.map((i, k) => ({ key: k, ...i })) });
    } catch (e) { setError((e as Error).message); }
  }

  async function remove(r: RecipeSummary) {
    if (!confirm(`Delete recipe “${r.name}”? Past log entries keep their nutrients.`)) return;
    try { await deleteRecipe(r.recipe_id); load(); } catch (e) { setError((e as Error).message); }
  }

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 3000); };

  if (editing) {
    return (
      <RecipeEditor
        initial={editing}
        onCancel={() => setEditing(null)}
        onSaved={(name) => { setEditing(null); load(); flash(`Saved “${name}”`); }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-md text-[0.9375rem] text-stone-500">Cooking at home? Enter the ingredients once, then log portions any day.</p>
        <button className="btn-primary" onClick={() => setEditing({ name: "", portions: 1, ings: [] })}>+ New dish</button>
      </div>
      {toast && <Toast><span className="grid h-6 w-6 place-items-center rounded-full bg-brand-500 text-xs text-white">✓</span>{toast}</Toast>}
      <ErrorNote error={error} />
      {loading ? (
        <div className="py-10 text-center text-stone-400"><Spinner /></div>
      ) : recipes.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">
          <div className="mb-2 text-4xl">🍳</div>
          No recipes yet. Add your home-made dal, sabzi or smoothie and its ingredients.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {recipes.map((r) => (
            <RecipeCard key={r.recipe_id} r={r} date={date} onEdit={() => edit(r)} onDelete={() => remove(r)}
              onLogged={(m) => { flash(m); onLogged(); }} />
          ))}
        </div>
      )}
    </div>
  );
}

function RecipeCard({ r, date, onEdit, onDelete, onLogged }: {
  r: RecipeSummary; date: string; onEdit: () => void; onDelete: () => void; onLogged: (m: string) => void;
}) {
  const [portions, setPortions] = useState(1);
  const [meal, setMeal] = useState<Meal>(guessMeal());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fiberUnknown = r.fiber == null;
  const perPortion = scale({ ...r, fiber: r.fiber ?? 0 }, 1 / r.portions);
  const eaten = scale(perPortion, portions);
  const gramsPerPortion = r.total_grams / r.portions;

  async function log() {
    setBusy(true); setError(null);
    try {
      await addLogs([{
        log_date: date, meal, source: "recipe", recipe_id: r.recipe_id, name: r.name,
        grams: Math.round(gramsPerPortion * portions),
        quantity_label: `${portions} portion${portions !== 1 ? "s" : ""} (of ${fmt(r.portions)})`,
        ...eaten,
        fiber: fiberUnknown ? null : eaten.fiber,
      }]);
      onLogged(`Logged ${portions} × ${r.name} to ${prettyDate(date)}`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="section-title">{r.name}</h3>
          <p className="text-xs text-stone-500">Makes {fmt(r.portions)} portion{r.portions !== 1 && "s"} · {fmt(r.total_grams)} g total · {fmt(gramsPerPortion)} g / portion</p>
        </div>
        <div className="flex gap-1">
          <button className="btn-ghost px-2 text-xs" onClick={onEdit}>Edit</button>
          <button className="btn-ghost px-2 text-xs text-rose-600" onClick={onDelete}>Delete</button>
        </div>
      </div>
      <div>
        <div className="mb-1 text-[0.8125rem] font-medium text-stone-500">Per portion</div>
        <MacroPills m={perPortion} noFiber={fiberUnknown} />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
        <input type="number" min={0.25} step={0.5} className="input w-20" value={portions} onChange={(e) => setPortions(Math.max(0, Number(e.target.value)))} />
        <span className="text-sm text-stone-500">portion(s)</span>
        <MealSelect value={meal} onChange={setMeal} />
        <button className="btn-primary ml-auto" onClick={log} disabled={busy || portions <= 0}>{busy && <Spinner />}Log · {fmt(eaten.calories)} kcal</button>
      </div>
      <ErrorNote error={error} />
    </div>
  );
}

function RecipeEditor({ initial, onCancel, onSaved }: {
  initial: { id?: string; name: string; portions: number; ings: Ing[] };
  onCancel: () => void;
  onSaved: (name: string) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [portions, setPortions] = useState(initial.portions);
  const [ings, setIngs] = useState<Ing[]>(initial.ings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = (f: Food) => setIngs((xs) => [...xs, { key: Date.now(), food: f, grams: 100 }]);
  const total = sum(ings.map((i) => forGrams(i.food, i.grams)));
  const totalGrams = ings.reduce((a, i) => a + i.grams, 0);
  const per = scale(total, 1 / (portions || 1));
  const noFiberCount = ings.filter((i) => i.food.fiber == null).length;

  async function save() {
    if (!name.trim()) return setError("Give your dish a name.");
    if (!ings.length) return setError("Add at least one ingredient.");
    setBusy(true); setError(null);
    try {
      await saveRecipe({ id: initial.id, name: name.trim(), portions, ingredients: ings.map((i) => ({ food_id: i.food.id, grams: i.grams })) });
      onSaved(name.trim());
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button className="btn-ghost px-2" onClick={onCancel}>← Back</button>
        <h2 className="section-title text-[1.25rem]">{initial.id ? "Edit dish" : "New home-cooked dish"}</h2>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="card space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
            <div>
              <label className="label">Dish name</label>
              <input className="input" placeholder="e.g. Mom's rajma" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className="label">Makes portions</label>
              <input type="number" min={1} step={1} className="input" value={portions} onChange={(e) => setPortions(Math.max(1, Number(e.target.value)))} />
            </div>
          </div>
          <div>
            <label className="label">Add ingredients (raw quantities)</label>
            <FoodSearch onPick={add} placeholder="Search ingredient — e.g. rajma, onion, ghee, basmati rice" />
          </div>
          {ings.length === 0 ? (
            <p className="rounded-2xl bg-stone-50 p-6 text-center text-[0.9375rem] text-stone-500">No ingredients yet — search above to add the first one.</p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {ings.map((i) => {
                const m = forGrams(i.food, i.grams);
                return (
                  <li key={i.key} className="flex flex-wrap items-center gap-3 py-2">
                    <DietDot diet={i.food.diet} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{i.food.name}</div>
                      <MacroPills m={m} compact noFiber={i.food.fiber == null} />
                    </div>
                    <div className="flex items-center gap-1">
                      <input type="number" min={1} step={5} className="input w-24" value={i.grams}
                        onChange={(e) => setIngs((xs) => xs.map((x) => (x.key === i.key ? { ...x, grams: Math.max(0, Number(e.target.value)) } : x)))} />
                      <span className="text-sm text-stone-500">g</span>
                    </div>
                    {i.food.servings?.length > 0 && (
                      <select className="input w-auto text-xs" value="" onChange={(e) => {
                        const s = i.food.servings.find((x) => x.id === e.target.value);
                        if (s) setIngs((xs) => xs.map((x) => (x.key === i.key ? { ...x, grams: s.amount } : x)));
                      }}>
                        <option value="">Use serving…</option>
                        {i.food.servings.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                    )}
                    <button className="rounded-lg p-1 text-stone-300 hover:bg-rose-50 hover:text-rose-600" onClick={() => setIngs((xs) => xs.filter((x) => x.key !== i.key))}>✕</button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card h-fit space-y-4 p-5 lg:sticky lg:top-4">
          <div>
            <div className="label">Whole dish · {fmt(totalGrams)} g</div>
            <MacroPills m={total} />
          </div>
          <div>
            <div className="label">Per portion (÷ {portions})</div>
            <div className="text-3xl font-bold">{fmt(per.calories)} <span className="text-base font-normal text-stone-500">kcal</span></div>
            <div className="mt-2 grid grid-cols-4 gap-2 text-center text-sm">
              <div className="rounded-xl bg-blue-50 p-2"><div className="font-semibold text-protein">{fmt(per.protein, 1)}g</div><div className="text-xs text-stone-500">Protein</div></div>
              <div className="rounded-xl bg-amber-50 p-2"><div className="font-semibold text-amber-700">{fmt(per.carbs, 1)}g</div><div className="text-xs text-stone-500">Carbs</div></div>
              <div className="rounded-xl bg-rose-50 p-2"><div className="font-semibold text-fat">{fmt(per.fat, 1)}g</div><div className="text-xs text-stone-500">Fat</div></div>
              <div className="rounded-xl bg-violet-50 p-2"><div className="font-semibold text-fiber">{fmt(per.fiber, 1)}g</div><div className="text-xs text-stone-500">Fiber</div></div>
            </div>
            {noFiberCount > 0 && (
              <p className="mt-2 text-xs text-stone-400">Fiber excludes {noFiberCount} ingredient{noFiberCount > 1 ? "s" : ""} with no fiber value in the database.</p>
            )}
          </div>
          <ErrorNote error={error} />
          <button className="btn-primary w-full" onClick={save} disabled={busy}>{busy && <Spinner />}Save dish</button>
        </div>
      </div>
    </div>
  );
}
