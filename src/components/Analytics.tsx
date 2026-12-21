import { useEffect, useMemo, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { Goals, LogEntry } from "../lib/nutrition";
import { addDays, fmt, isoDate, macroEnergySplit, scale, sum } from "../lib/nutrition";
import type { DayTotal } from "../lib/api";
import { dailyTotals, logsBetween } from "../lib/api";
import { ErrorNote, Segmented, Spinner } from "./ui";

const RANGES = [7, 14, 30, 90];

export default function Analytics({ goals, refreshKey, onOpenDay }: { goals: Goals; refreshKey: number; onOpenDay: (d: string) => void }) {
  const [range, setRange] = useState(7);
  const [days, setDays] = useState<DayTotal[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const to = isoDate();
  const from = addDays(to, -(range - 1));

  useEffect(() => {
    let live = true;
    setLoading(true);
    Promise.all([dailyTotals(from, to), logsBetween(from, to)])
      .then(([d, l]) => { if (live) { setDays(d); setLogs(l); setError(null); } })
      .catch((e) => live && setError((e as Error).message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [from, to, refreshKey]);

  const series = useMemo(() => {
    const byDate = new Map(days.map((d) => [d.log_date, d]));
    return Array.from({ length: range }, (_, i) => {
      const date = addDays(from, i);
      const d = byDate.get(date);
      const [y, m, dd] = date.split("-").map(Number);
      const label = new Date(y, m - 1, dd).toLocaleDateString(undefined, range <= 14 ? { weekday: "short", day: "numeric" } : { day: "numeric", month: "short" });
      return { date, label, calories: d?.calories ?? 0, protein: d?.protein ?? 0, carbs: d?.carbs ?? 0, fat: d?.fat ?? 0, fiber: d?.fiber ?? 0, logged: !!d };
    });
  }, [days, from, range]);

  const logged = series.filter((s) => s.logged);
  const n = logged.length || 1;
  const avg = scale(sum(logged), 1 / n);
  const split = macroEnergySplit(avg);
  const onTarget = logged.filter((s) => Math.abs(s.calories - goals.goal_calories) <= goals.goal_calories * 0.1).length;
  const proteinHit = logged.filter((s) => s.protein >= goals.goal_protein * 0.9).length;
  const fiberHit = logged.filter((s) => s.fiber >= goals.goal_fiber * 0.9).length;

  let streak = 0;
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i].logged) streak++;
    else if (i === series.length - 1) continue; // today not logged yet doesn't break the streak
    else break;
  }

  const topFoods = useMemo(() => {
    const m = new Map<string, { name: string; calories: number; protein: number; count: number }>();
    for (const l of logs) {
      const cur = m.get(l.name) ?? { name: l.name, calories: 0, protein: 0, count: 0 };
      cur.calories += l.calories; cur.protein += l.protein; cur.count++;
      m.set(l.name, cur);
    }
    return [...m.values()].sort((a, b) => b.calories - a.calories).slice(0, 8);
  }, [logs]);

  const insights: string[] = [];
  if (logged.length) {
    const pPct = Math.round((avg.protein / goals.goal_protein) * 100);
    insights.push(pPct < 80
      ? `Protein is averaging ${fmt(avg.protein)} g/day — only ${pPct}% of your ${fmt(goals.goal_protein)} g goal. Paneer, dal, curd, eggs or chicken can close the gap.`
      : `Protein is averaging ${fmt(avg.protein)} g/day (${pPct}% of goal) — nice work.`);
    const calDiff = avg.calories - goals.goal_calories;
    insights.push(Math.abs(calDiff) <= goals.goal_calories * 0.1
      ? `Calories average ${fmt(avg.calories)} kcal — right around your goal.`
      : `Calories average ${fmt(avg.calories)} kcal, ${fmt(Math.abs(calDiff))} kcal ${calDiff > 0 ? "above" : "below"} your goal.`);
    if (split.fat > 35) insights.push(`Fat supplies ${split.fat}% of your energy (guideline 20–35%). Watch ghee, oil and fried snacks.`);
    if (split.carbs > 65) insights.push(`Carbs supply ${split.carbs}% of your energy — consider swapping some rice/roti for protein or veggies.`);
    if (avg.fiber < goals.goal_fiber * 0.7) insights.push(`Fiber is ${fmt(avg.fiber)} g/day vs a ${fmt(goals.goal_fiber)} g goal — add sabzi, salads, whole dals or fruit.`);
    if (logged.length < range) insights.push(`You logged ${logged.length} of ${range} days. Averages only count logged days.`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[0.9375rem] text-stone-500">Your trends over the last {range} days.</p>
        <Segmented value={String(range)} onChange={(v) => setRange(Number(v) as typeof range)} className="w-full sm:w-72"
          options={RANGES.map((r) => [String(r), `${r} days`] as const)} />
      </div>
      <ErrorNote error={error} />
      {loading ? (
        <div className="py-16 text-center text-stone-400"><Spinner className="h-6 w-6" /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Avg calories" value={`${fmt(avg.calories)}`} sub={`goal ${fmt(goals.goal_calories)} kcal`} />
            <Stat label="Avg protein" value={`${fmt(avg.protein)} g`} sub={`goal ${fmt(goals.goal_protein)} g`} />
            <Stat label="Avg fiber" value={`${fmt(avg.fiber, 1)} g`} sub={`goal ${fmt(goals.goal_fiber)} g · hit ${fiberHit}×`} />
            <Stat label="Days on target" value={`${onTarget}/${logged.length}`} sub="calories within ±10%" />
            <Stat wide label="Logging streak" value={`${streak} day${streak !== 1 ? "s" : ""}`} sub={`protein goal hit ${proteinHit}×`} />
          </div>

          <div className="card p-5">
            <h3 className="mb-3 section-title">Calories per day</h3>
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={series} onClick={(s) => { const i = Number((s as { activeIndex?: unknown; activeTooltipIndex?: unknown })?.activeIndex ?? (s as { activeTooltipIndex?: unknown })?.activeTooltipIndex); if (Number.isInteger(i) && series[i]) onOpenDay(series[i].date); }}>
                  <CartesianGrid vertical={false} stroke="#e5e5ea" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 11 }} width={40} />
                  <Tooltip formatter={(v) => [`${fmt(Number(v))} kcal`, "Calories"]} cursor={{ fill: "#f2f2f7" }} />
                  <ReferenceLine ifOverflow="extendDomain" y={goals.goal_calories} stroke="#34c759" strokeDasharray="4 4" label={{ value: "Goal", position: "right", fontSize: 11, fill: "#34c759" }} />
                  <Bar dataKey="calories" fill="#34c759" radius={[6, 6, 0, 0]} className="cursor-pointer" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1 text-xs text-stone-400">Click a bar to open that day.</p>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="card p-5">
              <h3 className="mb-3 section-title">Macros per day (g)</h3>
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={series}>
                    <CartesianGrid vertical={false} stroke="#e5e5ea" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                    <YAxis tick={{ fontSize: 11 }} width={40} />
                    <Tooltip formatter={(v, k) => [`${fmt(Number(v), 1)} g`, String(k)]} cursor={{ fill: "#f2f2f7" }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="carbs" name="Carbs" stackId="m" fill="#ff9500" />
                    <Bar dataKey="fat" name="Fat" stackId="m" fill="#ff2d55" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="protein" name="Protein" fill="#007aff" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card p-5">
              <h3 className="mb-3 section-title">Protein vs goal (g)</h3>
              <div className="h-64">
                <ResponsiveContainer>
                  <LineChart data={series}>
                    <CartesianGrid vertical={false} stroke="#e5e5ea" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                    <YAxis tick={{ fontSize: 11 }} width={40} />
                    <Tooltip formatter={(v) => [`${fmt(Number(v), 1)} g`, "Protein"]} />
                    <ReferenceLine ifOverflow="extendDomain" y={goals.goal_protein} stroke="#007aff" strokeDasharray="4 4" />
                    <Line type="monotone" dataKey="protein" name="Protein" stroke="#007aff" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="card p-5">
              <h3 className="mb-3 section-title">What the numbers say</h3>
              {insights.length ? (
                <ul className="space-y-2.5 text-[0.9375rem] leading-relaxed text-stone-700">
                  {insights.map((t, i) => <li key={i} className="flex gap-2.5"><span className="mt-[0.55rem] h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" /><span>{t}</span></li>)}
                </ul>
              ) : <p className="text-sm text-stone-500">Log a few meals to see insights here.</p>}
              {logged.length > 0 && (
                <div className="mt-4">
                  <div className="mb-1.5 text-[0.8125rem] font-medium text-stone-500">Average energy split</div>
                  <div className="flex h-2.5 overflow-hidden rounded-full bg-stone-100">
                    <div className="bg-protein" style={{ width: `${split.protein}%` }} />
                    <div className="bg-carbs" style={{ width: `${split.carbs}%` }} />
                    <div className="bg-fat" style={{ width: `${split.fat}%` }} />
                  </div>
                  <div className="mt-1 flex justify-between text-xs text-stone-500">
                    <span>Protein {split.protein}%</span><span>Carbs {split.carbs}%</span><span>Fat {split.fat}%</span>
                  </div>
                </div>
              )}
            </div>
            <div className="card p-5">
              <h3 className="mb-3 section-title">Top foods by calories</h3>
              {topFoods.length ? (
                <ul className="space-y-3">
                  {topFoods.map((f) => {
                    const max = topFoods[0].calories || 1;
                    return (
                      <li key={f.name}>
                        <div className="flex justify-between text-[0.9375rem]"><span className="truncate pr-2 font-medium">{f.name} <span className="text-stone-400">×{f.count}</span></span><span className="shrink-0 text-stone-500 tabular-nums">{fmt(f.calories)} kcal</span></div>
                        <div className="mt-1.5 h-1.5 rounded-full bg-stone-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${(f.calories / max) * 100}%` }} /></div>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="text-sm text-stone-500">Nothing logged in this period.</p>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, sub, wide }: { label: string; value: string; sub: string; wide?: boolean }) {
  return (
    <div className={`card p-4 ${wide ? "col-span-2 md:col-span-1" : ""}`}>
      <div className="text-[0.8125rem] font-medium text-stone-500">{label}</div>
      <div className="mt-1 text-[1.625rem] leading-tight font-bold tracking-tight tabular-nums">{value}</div>
      <div className="mt-0.5 text-[0.75rem] text-stone-400">{sub}</div>
    </div>
  );
}
