import { useEffect, useState } from "react";
import type { Goals, Meal } from "./lib/nutrition";
import { DEFAULT_GOALS, addDays, isoDate } from "./lib/nutrition";
import { getGoals } from "./lib/api";
import Today from "./components/Today";
import AddFood from "./components/AddFood";
import Recipes from "./components/Recipes";
import Analytics from "./components/Analytics";
import GoalsSettings from "./components/GoalsSettings";
import { Icon } from "./components/ui";

type Tab = "today" | "add" | "recipes" | "insights" | "goals";
const TABS: { id: Tab; label: string; title: string; icon: Parameters<typeof Icon>[0]["name"] }[] = [
  { id: "today", label: "Diary", title: "Diary", icon: "diary" },
  { id: "add", label: "Add", title: "Add food", icon: "add" },
  { id: "recipes", label: "Recipes", title: "My recipes", icon: "recipes" },
  { id: "insights", label: "Insights", title: "Insights", icon: "insights" },
  { id: "goals", label: "Goals", title: "Goals", icon: "goals" },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("today");
  const [date, setDate] = useState(isoDate());
  const [goals, setGoals] = useState<Goals>(DEFAULT_GOALS);
  const [refreshKey, setRefreshKey] = useState(0);
  const [addMeal, setAddMeal] = useState<Meal | undefined>(undefined);
  const bump = () => setRefreshKey((k) => k + 1);

  useEffect(() => { getGoals().then(setGoals).catch(() => {}); }, []);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [tab]);

  const go = (t: Tab) => { if (t !== "add") setAddMeal(undefined); setTab(t); };
  const today = isoDate();
  const showDate = tab === "today" || tab === "add" || tab === "recipes";
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <div className="min-h-screen pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">
      {/* Compact translucent top bar (desktop nav lives here) */}
      <header className="glass hairline-b sticky top-0 z-20">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-4 px-4 md:px-6">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-[0.6rem] bg-gradient-to-br from-brand-400 to-brand-600 text-[1.05rem] shadow-sm">🥗</span>
            <span className="text-[1.0625rem] font-semibold tracking-tight">Thali</span>
          </div>
          <nav className="ml-auto hidden items-center gap-1 md:flex" aria-label="Sections">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => go(t.id)} aria-current={tab === t.id ? "page" : undefined}
                className={`pressable flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.875rem] font-medium ${
                  tab === t.id ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-200/70"}`}>
                <Icon name={t.icon} className="h-4 w-4" strokeWidth={2} />{t.title}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5 md:px-6 md:pt-8">
        {/* Large title + date */}
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            {showDate && <div className="mb-0.5 text-[0.8125rem] font-semibold uppercase tracking-wide text-stone-500">{dayLabel(date, today)}</div>}
            <h1 className="large-title">{current.title}</h1>
          </div>
          {showDate && (
            <div className="flex items-center gap-2">
              {date !== today && <button className="btn-ghost px-3 py-1.5 text-[0.875rem] text-brand-600" onClick={() => setDate(today)}>Today</button>}
              <div className="flex items-center rounded-full bg-white p-1 shadow-[0_0.5px_1px_rgb(0_0_0/0.06),0_4px_14px_-6px_rgb(0_0_0/0.12)]">
                <button className="pressable grid h-8 w-8 place-items-center rounded-full text-stone-600 hover:bg-stone-100" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">
                  <Icon name="chevronL" className="h-4 w-4" strokeWidth={2.2} />
                </button>
                <label className="relative cursor-pointer rounded-full px-2.5 py-1 text-[0.9375rem] font-semibold tabular-nums hover:bg-stone-100">
                  {new Date(date + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                  <input type="date" className="absolute inset-0 cursor-pointer opacity-0" value={date} max={today} aria-label="Pick a date"
                    onChange={(e) => e.target.value && setDate(e.target.value)} />
                </label>
                <button className="pressable grid h-8 w-8 place-items-center rounded-full text-stone-600 hover:bg-stone-100 disabled:opacity-30" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} aria-label="Next day">
                  <Icon name="chevronR" className="h-4 w-4" strokeWidth={2.2} />
                </button>
              </div>
            </div>
          )}
        </div>

        <div key={tab} className="animate-enter">
          {tab === "today" && <Today date={date} goals={goals} refreshKey={refreshKey} onAddFood={(m) => { setAddMeal(m); setTab("add"); }} />}
          {tab === "add" && <AddFood date={date} initialMeal={addMeal} onLogged={bump} />}
          {tab === "recipes" && <Recipes date={date} onLogged={bump} />}
          {tab === "insights" && <Analytics goals={goals} refreshKey={refreshKey} onOpenDay={(d) => { setDate(d); go("today"); }} />}
          {tab === "goals" && <GoalsSettings goals={goals} onSaved={setGoals} />}
        </div>
      </main>

      {/* Translucent bottom tab bar (phones) */}
      <nav className="glass hairline-t fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Sections">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button key={t.id} onClick={() => go(t.id)} aria-current={active ? "page" : undefined}
              className={`pressable flex flex-col items-center gap-0.5 pt-2 pb-1.5 text-[0.6875rem] font-medium ${active ? "text-brand-600" : "text-stone-500"}`}>
              {t.id === "add" ? (
                <span className={`grid h-7 w-11 place-items-center rounded-full ${active ? "bg-brand-600 text-white" : "bg-stone-900 text-white"}`}>
                  <Icon name="add" className="h-4.5 w-4.5" strokeWidth={2.4} />
                </span>
              ) : (
                <Icon name={t.icon} className="h-7 w-7 p-0.5" strokeWidth={active ? 2.2 : 1.7} />
              )}
              {t.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

function dayLabel(date: string, today: string) {
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  return new Date(date + "T00:00:00").toLocaleDateString(undefined, { weekday: "long" });
}
