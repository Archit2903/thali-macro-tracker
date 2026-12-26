import { supabase } from "./supabase";
import type { Food, Goals, LogEntry, MacrosN, Meal, Serving } from "./nutrition";
import { DEFAULT_GOALS } from "./nutrition";

const num = <T extends Record<string, unknown>>(row: T, keys: string[]) => {
  const out: Record<string, unknown> = { ...row };
  for (const k of keys) if (out[k] != null) out[k] = Number(out[k]);
  return out;
};
const MACRO_KEYS = ["calories", "protein", "carbs", "fat", "fiber", "grams", "portions", "total_grams"];

function normalizeFood(row: Record<string, unknown>): Food {
  return num(row, MACRO_KEYS) as unknown as Food;
}

// ---------- Foods (the library built from Gemini results and scanned labels) ----------
export async function searchFoods(q: string, limit = 15): Promise<Food[]> {
  if (!q.trim()) return [];
  const { data, error } = await supabase.rpc("search_foods", { q, lim: limit });
  if (error) throw error;
  return (data ?? []).map(normalizeFood);
}

/** Ask Gemini for a food that isn't in the library. The function saves the answer, so next time the search finds it. */
export async function findFoodWithAI(query: string, ingredient = false): Promise<Food> {
  const data = await invokeVision({ mode: "search", query, ingredient });
  return normalizeFood(data.food);
}

/** Store the user's own numbers for a food, so they are used from now on. */
export async function saveCorrection(f: Food) {
  const { calories, protein, carbs, fat, fiber } = f;
  const { error } = await supabase
    .from("foods")
    .update({ calories, protein, carbs, fat, fiber, verified: true, updated_at: new Date().toISOString() })
    .eq("id", f.id);
  if (error) throw error;
}

/** Add a scanned label to the library (or update the food with the same name). Returns its id. */
export async function saveLabelFood(f: MacrosN & { name: string; unit: "g" | "ml"; servings: Serving[] }): Promise<string> {
  const { data, error } = await supabase.rpc("save_food", { p: { ...f, source: "label", verified: true }, mode: "replace" });
  if (error) throw error;
  return data[0].id;
}

// ---------- Food log ----------
export type NewLog = MacrosN & {
  log_date: string;
  meal: Meal;
  source: LogEntry["source"];
  food_id?: string | null;
  recipe_id?: string | null;
  name: string;
  grams?: number | null;
  quantity_label?: string | null;
};

export async function addLogs(rows: NewLog[]) {
  const { error } = await supabase.from("food_logs").insert(rows);
  if (error) throw error;
}

export async function deleteLog(id: string) {
  const { error } = await supabase.from("food_logs").delete().eq("id", id);
  if (error) throw error;
}

export async function logsBetween(from: string, to: string): Promise<LogEntry[]> {
  const { data, error } = await supabase
    .from("food_logs")
    .select("*")
    .gte("log_date", from)
    .lte("log_date", to)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => num(r, MACRO_KEYS) as unknown as LogEntry);
}

export type DayTotal = MacrosN & { log_date: string; entries: number; entries_without_fiber: number };
export async function dailyTotals(from: string, to: string): Promise<DayTotal[]> {
  const { data, error } = await supabase
    .from("daily_totals")
    .select("log_date,calories,protein,carbs,fat,fiber,entries,entries_without_fiber")
    .gte("log_date", from)
    .lte("log_date", to)
    .order("log_date");
  if (error) throw error;
  return (data ?? []).map((r) => num(r, [...MACRO_KEYS, "entries", "entries_without_fiber"]) as unknown as DayTotal);
}

// ---------- Goals ----------
export async function getGoals(): Promise<Goals> {
  const { data, error } = await supabase.from("settings").select("*").eq("id", 1).maybeSingle();
  if (error) throw error;
  if (!data) return DEFAULT_GOALS;
  return num(data, ["goal_calories", "goal_protein", "goal_carbs", "goal_fat", "goal_fiber"]) as unknown as Goals;
}

export async function saveGoals(g: Goals) {
  const { goal_calories, goal_protein, goal_carbs, goal_fat, goal_fiber } = g;
  const { error } = await supabase
    .from("settings")
    .update({ goal_calories, goal_protein, goal_carbs, goal_fat, goal_fiber, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) throw error;
}

// ---------- Recipes ----------
export type RecipeSummary = MacrosN & {
  recipe_id: string;
  ingredients_without_fiber: number;
  name: string;
  portions: number;
  total_grams: number;
  created_at: string;
};

export type RecipeIngredient = { food: Food; grams: number };

export async function listRecipes(): Promise<RecipeSummary[]> {
  const { data, error } = await supabase.from("recipe_totals").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => num(r, [...MACRO_KEYS, "ingredients_without_fiber"]) as unknown as RecipeSummary);
}

export async function getRecipeIngredients(recipeId: string): Promise<RecipeIngredient[]> {
  const { data, error } = await supabase
    .from("recipe_ingredients")
    .select("grams, position, food:foods(*)")
    .eq("recipe_id", recipeId)
    .order("position");
  if (error) throw error;
  return (data ?? []).map((r) => ({
    grams: Number(r.grams),
    food: normalizeFood(r.food as unknown as Record<string, unknown>),
  }));
}

export async function saveRecipe(
  input: { id?: string; name: string; portions: number; ingredients: { food_id: string; grams: number }[] },
): Promise<string> {
  let id = input.id;
  if (id) {
    const { error } = await supabase.from("recipes").update({ name: input.name, portions: input.portions }).eq("id", id);
    if (error) throw error;
    const del = await supabase.from("recipe_ingredients").delete().eq("recipe_id", id);
    if (del.error) throw del.error;
  } else {
    const { data, error } = await supabase
      .from("recipes")
      .insert({ name: input.name, portions: input.portions })
      .select("id")
      .single();
    if (error) throw error;
    id = data.id as string;
  }
  if (input.ingredients.length) {
    const { error } = await supabase
      .from("recipe_ingredients")
      .insert(input.ingredients.map((i, position) => ({ recipe_id: id, food_id: i.food_id, grams: i.grams, position })));
    if (error) throw error;
  }
  return id!;
}

export async function deleteRecipe(id: string) {
  const { error } = await supabase.from("recipes").delete().eq("id", id);
  if (error) throw error;
}

// ---------- Gemini via Edge Function ----------
export type DetectedItem = {
  name: string;
  search_terms: string[];
  quantity_description: string | null;
  estimated_grams: number;
  confidence: number | null;
  food: Food | null; // already saved in the library
};

/** Calls the Gemini edge function, with a client-side timeout and readable errors. */
async function invokeVision(body: Record<string, unknown>) {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error("Gemini took too long (over 75 s). It may be overloaded — please try again.")), 75_000),
  );
  const { data, error } = await Promise.race([
    supabase.functions.invoke("detect-food", { body }),
    timeout,
  ]);
  if (error) {
    // Surface the function's JSON error message if there is one
    let msg = error.message;
    const ctx = (error as { context?: Response }).context;
    try {
      const body = await ctx?.json();
      if (body?.error) msg = body.error + (body.detail ? ` — ${String(body.detail).slice(0, 200)}` : "");
    } catch {
      /* non-JSON body */
    }
    throw new Error(msg);
  }
  return data;
}

export async function detectFoods(imageBase64: string, mimeType: string): Promise<DetectedItem[]> {
  const data = await invokeVision({ image: imageBase64, mimeType, mode: "meal" });
  return (data.items as DetectedItem[]).map((i) => ({ ...i, food: i.food && normalizeFood(i.food as unknown as Record<string, unknown>) }));
}

// ---------- Nutrition label OCR ----------
export type LabelNutrients = { calories: number | null; protein: number | null; carbs: number | null; fat: number | null; fiber: number | null };
export type LabelReading = {
  is_label: boolean;
  product_name: string | null;
  unit: "g" | "ml";
  serving_size: number | null;
  serving_description: string | null;
  per_100: LabelNutrients | null;
  per_serving: LabelNutrients | null;
  per_100_derived: boolean;
  warnings: string | null;
};

export async function readLabel(imageBase64: string, mimeType: string): Promise<LabelReading> {
  const data = await invokeVision({ image: imageBase64, mimeType, mode: "label" });
  return data.label as LabelReading;
}

/** The food saved for a detected dish, followed by similar ones already in the library. */
export async function matchDetected(item: DetectedItem): Promise<Food[]> {
  const similar = await searchFoods(item.name, 6);
  return item.food ? [item.food, ...similar.filter((f) => f.id !== item.food!.id)] : similar;
}
