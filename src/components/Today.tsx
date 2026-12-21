import { useCallback, useEffect, useRef, useState } from "react";
import type { Goals, LogEntry, Meal } from "../lib/nutrition";
import { MEALS, MEAL_LABEL, fmt, macroEnergySplit, sum } from "../lib/nutrition";
import { deleteLog, logsBetween } from "../lib/api";
import { ErrorNote, Icon, MacroPills, ProgressBar, Rings, Spinner, Toast } from "./ui";

const SOURCE: Record<LogEntry["source"], { icon: string; bg: string; label: string }> = {
  photo: { icon: "📷", bg: "bg-blue-50", label: "From a meal photo" },
  search: { icon: "🔎", bg: "bg-stone-100", label: "From search" },
  recipe: { icon: "🍳", bg: "bg-amber-50", label: "From a recipe" },
  label: { icon: "🏷️", bg: "bg-violet-50", label: "From a nutrition label" },
};
const MEAL_ICON: Record<Meal, string> = { breakfast: "☀️", lunch: "🍛", dinner: "🌙", snack: "🍎" };

const C = { cal: "#34c759", protein: "#007aff", carbs: "#ff9500", fat: "#ff2d55", fiber: "#af52de" };

export default function Today({
  date, goals, refreshKey, onAddFood,
}: { date: string; goals: Goals; refreshKey: number; onAddFood: (meal?: Meal) => void }) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<LogEntry | null>(null); // removed, waiting for undo window
  const timer = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    setLoading(true);
    try { setLogs(await logsBetween(date, date)); setError(null); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [date]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const commitDelete = useCallback(async (l: LogEntry) => {
    try { await deleteLog(l.id); } catch (e) { setError((e as Error).message); load(); }
  }, [load]);

  // Flush a pending delete if the user leaves the screen or changes day.
  const pendingRef = useRef<LogEntry | null>(null);
  pendingRef.current = pending;
  useEffect(() => () => { window.clearTimeout(timer.current); if (pendingRef.current) commitDelete(pendingRef.current); }, [date, commitDelete]);

  function remove(l: LogEntry) {
    if (pending) { window.clearTimeout(timer.current); commitDelete(pending); }
    setLogs((ls) => ls.filter((x) => x.id !== l.id));
    setPending(l);
    timer.current = window.setTimeout(() => { commitDelete(l); setPending(null); }, 5000);
  }
  function undo() {
    if (!pending) return;
    window.clearTimeout(timer.current);
    setLogs((ls) => [...ls, pending].sort((a, b) => a.created_at.localeCompare(b.created_at)));
    setPending(null);
  }

  const total = sum(logs);
  const noFiber = logs.filter((l) => l.fiber == null).length;
  const split = macroEnergySplit(total);
  const remaining = goals.goal_calories - total.calories;
  const energy = total.protein * 4 + total.carbs * 4 + total.fat * 9;

  return (
    <div className="space-y-5">
      <ErrorNote error={error} />

      <div className="grid gap-4 md:grid-cols-[1fr_1.15fr]">
        {/* Summary */}
        <section className="card p-5">
          <div className="flex items-center gap-5">
            <div className="relative shrink-0">
              <Rings size={148} rings={[
                { label: "Calories", value: total.calories, goal: goals.goal_calories, color: C.cal },
                { label: "Protein", value: total.protein, goal: goals.goal_protein, color: C.protein },
                { label: "Fiber", value: total.fiber, goal: goals.goal_fiber, color: C.fiber },
              ]} />
            </div>
            <div className="min-w-0 space-y-3">
              <div>
                <div className={`text-[2rem] leading-none font-bold tracking-tight tabular-nums ${remaining < 0 ? "text-fat" : "text-stone-900"}`}>
                  {fmt(Math.abs(remaining))}
                </div>
                <div className="mt-1 text-[0.875rem] text-stone-500">kcal {remaining < 0 ? "over goal" : "left"} · {fmt(total.calories)} eaten</div>
              </div>
              <ul className="space-y-1 text-[0.8125rem]">
                <RingLegend color={C.cal} label="Calories" value={`${fmt(total.calories)} / ${fmt(goals.goal_calories)}`} />
                <RingLegend color={C.protein} label="Protein" value={`${fmt(total.protein)} / ${fmt(goals.goal_protein)} g`} />
                <RingLegend color={C.fiber} label="Fiber" value={`${fmt(total.fiber, 1)} / ${fmt(goals.goal_fiber)} g`}
                  note={noFiber > 0 ? `${noFiber} item${noFiber > 1 ? "s" : ""} without fiber data` : undefined} />
              </ul>
            </div>
          </div>

          {/* Energy split */}
          <div className="mt-5">
            <div className="mb-1.5 flex justify-between text-[0.8125rem] text-stone-500">
              <span>Where your energy came from</span>
            </div>
            <div className="flex h-2.5 overflow-hidden rounded-full bg-stone-100">
              {energy > 0 && <>
                <span style={{ width: `${split.protein}%`, background: C.protein }} />
                <span style={{ width: `${split.carbs}%`, background: C.carbs }} />
                <span style={{ width: `${split.fat}%`, background: C.fat }} />
              </>}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] text-stone-600 tabular-nums">
              {([[C.protein, "Protein", split.protein], [C.carbs, "Carbs", split.carbs], [C.fat, "Fat", split.fat]] as const).map(([c, l, v]) => (
                <span key={l} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l} {v}%</span>
              ))}
            </div>
          </div>
        </section>

        {/* Goals */}
        <section className="card space-y-3.5 p-5">
          <h2 className="section-title">Today's goals</h2>
          <ProgressBar label="Calories" value={total.calories} goal={goals.goal_calories} unit="kcal" color={C.cal} />
          <ProgressBar label="Protein" value={total.protein} goal={goals.goal_protein} unit="g" color={C.protein} />
          <ProgressBar label="Carbs" value={total.carbs} goal={goals.goal_carbs} unit="g" color={C.carbs} />
          <ProgressBar label="Fat" value={total.fat} goal={goals.goal_fat} unit="g" color={C.fat} />
          <ProgressBar label="Fiber" value={total.fiber} goal={goals.goal_fiber} unit="g" color={C.fiber} />
        </section>
      </div>

      {/* Meals */}
      <div className="grid gap-4 md:grid-cols-2">
        {MEALS.map((meal) => {
          const items = logs.filter((l) => l.meal === meal);
          const t = sum(items);
          return (
            <section key={meal} className="card overflow-hidden">
              <div className="flex items-center gap-3 px-4 pt-4 pb-2">
                <span className="text-xl" aria-hidden>{MEAL_ICON[meal]}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="section-title">{MEAL_LABEL[meal]}</h3>
                  <div className="text-[0.8125rem] text-stone-500 tabular-nums">
                    {items.length ? `${fmt(t.calories)} kcal · P ${fmt(t.protein)}g · ${fmt(t.fiber, 1)}g fiber` : "Nothing logged yet"}
                  </div>
                </div>
                <button onClick={() => onAddFood(meal)} aria-label={`Add to ${MEAL_LABEL[meal]}`}
                  className="pressable grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-600 hover:bg-brand-100">
                  <Icon name="plus" className="h-5 w-5" strokeWidth={2.4} />
                </button>
              </div>
              {loading ? (
                <div className="py-5 text-center text-stone-400"><Spinner /></div>
              ) : items.length > 0 && (
                <ul className="pb-2">
                  {items.map((l, i) => (
                    <li key={l.id} className="group relative flex items-start gap-3 px-4 py-2.5 hover:bg-stone-50">
                      {i > 0 && <span className="absolute top-0 right-0 left-[3.75rem] h-px bg-stone-200/70" />}
                      <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-[0.65rem] text-[0.95rem] ${SOURCE[l.source].bg}`} title={SOURCE[l.source].label}>
                        {SOURCE[l.source].icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <div className="min-w-0 flex-1 truncate text-[0.9375rem] font-medium">{l.name}</div>
                          <div className="shrink-0 text-[0.9375rem] font-semibold tabular-nums">{fmt(l.calories)}<span className="ml-0.5 text-[0.75rem] font-normal text-stone-500">kcal</span></div>
                        </div>
                        <div className="mb-1.5 text-[0.8125rem] text-stone-500">{l.quantity_label ?? (l.grams ? `${fmt(l.grams)} g` : "")}</div>
                        <MacroPills m={l} compact noFiber={l.fiber == null} />
                      </div>
                      <button onClick={() => remove(l)} title="Remove" aria-label={`Remove ${l.name}`}
                        className="pressable mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-stone-400 hover:bg-rose-50 hover:text-fat md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100">
                        <Icon name="trash" className="h-[1.1rem] w-[1.1rem]" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      {!loading && logs.length === 0 && (
        <div className="py-2 text-center text-[0.9375rem] text-stone-500">
          Nothing logged for this day. <button className="font-semibold text-brand-600 hover:underline" onClick={() => onAddFood()}>Add your first meal</button>
        </div>
      )}

      {pending && (
        <Toast>
          <span className="max-w-[14rem] truncate">Removed {pending.name}</span>
          <button className="rounded-full bg-stone-900 px-3.5 py-1 text-[0.875rem] font-semibold text-white" onClick={undo}>Undo</button>
        </Toast>
      )}
    </div>
  );
}

function RingLegend({ color, label, value, note }: { color: string; label: string; value: string; note?: string }) {
  return (
    <li className="flex items-start gap-2">
      <span className="mt-[0.3rem] h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      <span>
        <span className="font-medium text-stone-800">{label}</span> <span className="text-stone-500 tabular-nums">{value}</span>
        {note && <span className="block text-[0.75rem] text-stone-400">{note}</span>}
      </span>
    </li>
  );
}
