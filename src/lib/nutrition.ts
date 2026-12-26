export type Serving = { id: string; label: string; amount: number };

export type Food = {
  id: string;
  name: string;
  hindi_name: string | null;
  aliases: string[];
  category: string | null;
  diet: string | null;
  calories: number; // per 100 g (or ml)
  protein: number;
  carbs: number;
  fat: number;
  fiber: number | null;
  unit: "g" | "ml"; // nutrients are per 100 of this unit
  servings: Serving[];
  source: "search" | "photo" | "label"; // where it came from: AI search, a meal photo or a scanned label
  verified: boolean; // from a label, or corrected by the user
};

export type Macros = { calories: number; protein: number; carbs: number; fat: number; fiber: number };
/** Same, but fiber may be unknown (null = N/A in the database). */
export type MacrosN = Omit<Macros, "fiber"> & { fiber: number | null };

export type Meal = "breakfast" | "lunch" | "dinner" | "snack";
export const MEALS: Meal[] = ["breakfast", "lunch", "dinner", "snack"];
export const MEAL_LABEL: Record<Meal, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snacks",
};

export type LogEntry = MacrosN & {
  id: string;
  log_date: string;
  meal: Meal;
  source: "photo" | "search" | "recipe" | "label";
  food_id: string | null;
  recipe_id: string | null;
  name: string;
  grams: number | null;
  quantity_label: string | null;
  created_at: string;
};

export type Goals = {
  goal_calories: number;
  goal_protein: number;
  goal_carbs: number;
  goal_fat: number;
  goal_fiber: number;
};

export const DEFAULT_GOALS: Goals = {
  goal_calories: 2000,
  goal_protein: 120,
  goal_carbs: 220,
  goal_fat: 65,
  goal_fiber: 30,
};

export const ZERO: Macros = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Nutrients for `grams` of a food whose values are per 100 g. */
export function forGrams(food: Pick<Food, "calories" | "protein" | "carbs" | "fat" | "fiber">, grams: number): Macros {
  const f = grams / 100;
  return {
    calories: r1(Number(food.calories) * f),
    protein: r1(Number(food.protein) * f),
    carbs: r1(Number(food.carbs) * f),
    fat: r1(Number(food.fat) * f),
    fiber: r1(Number(food.fiber ?? 0) * f),
  };
}

export function sum(list: { [K in keyof Macros]?: number | null }[]): Macros {
  return list.reduce<Macros>(
    (a, m) => ({
      calories: r1(a.calories + Number(m.calories ?? 0)),
      protein: r1(a.protein + Number(m.protein ?? 0)),
      carbs: r1(a.carbs + Number(m.carbs ?? 0)),
      fat: r1(a.fat + Number(m.fat ?? 0)),
      fiber: r1(a.fiber + Number(m.fiber ?? 0)),
    }),
    { ...ZERO },
  );
}

export function scale(m: Macros, k: number): Macros {
  return {
    calories: r1(m.calories * k),
    protein: r1(m.protein * k),
    carbs: r1(m.carbs * k),
    fat: r1(m.fat * k),
    fiber: r1(m.fiber * k),
  };
}

/** Fiber to store: null (N/A) when the food has no fiber value in the database. */
export function fiberOrNull(food: Pick<Food, "fiber">, m: Macros): number | null {
  return food.fiber == null ? null : m.fiber;
}

/** Calories coming from each macro (4/4/9 kcal per g). */
export function macroEnergySplit(m: Macros) {
  const p = m.protein * 4, c = m.carbs * 4, f = m.fat * 9;
  const t = p + c + f || 1;
  return { protein: Math.round((p / t) * 100), carbs: Math.round((c / t) * 100), fat: Math.round((f / t) * 100) };
}

/** Local-time YYYY-MM-DD (avoids UTC date drift for IST users). */
export function isoDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split("-").map(Number);
  return isoDate(new Date(y, m - 1, d + n));
}

export function prettyDate(iso: string) {
  const today = isoDate();
  if (iso === today) return "Today";
  if (iso === addDays(today, -1)) return "Yesterday";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

export function guessMeal(date = new Date()): Meal {
  const h = date.getHours();
  if (h < 11) return "breakfast";
  if (h < 16) return "lunch";
  if (h >= 19) return "dinner";
  return "snack";
}

export const fmt = (n: number, d = 0) =>
  Number(n ?? 0).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: 0 });
