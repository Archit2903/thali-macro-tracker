// Gemini vision helper for the Thali app. Two modes:
//   mode "meal"  (default): detect foods + estimated grams in a meal photo.
//   mode "label": read a packaged-food nutrition label (OCR) and return values per 100 g/ml.
// Requires the GEMINI_API_KEY secret. Optional GEMINI_MODEL (default gemini-flash-latest).
// Called with the project publishable key (no user login in this app).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// ---------------------------------------------------------------- meal photo
const MEAL_PROMPT = `You are a nutrition assistant specialised in Indian cuisine.
Identify every distinct food or dish visible in this photo. For each one give:
- name: the common dish name as it would appear in an Indian food database (e.g. "Paneer Butter Masala", "Jeera Rice", "Butter Naan", "Boiled Egg"). Use English names, not brand names unless a package is clearly visible.
- search_terms: 1-3 alternative/simpler names to look the dish up by (e.g. ["paneer makhani", "paneer curry"]).
- quantity_description: a human portion like "1 katori", "2 rotis", "1 plate".
- estimated_grams: your best estimate of the edible weight in grams of that portion, using plate/bowl size as a reference.
- confidence: 0 to 1.
Do not list plates, cutlery or garnishes under 5 g. If no food is visible, return an empty items array.`;

const MEAL_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          search_terms: { type: "ARRAY", items: { type: "STRING" } },
          quantity_description: { type: "STRING" },
          estimated_grams: { type: "NUMBER" },
          confidence: { type: "NUMBER" },
        },
        required: ["name", "estimated_grams"],
      },
    },
  },
  required: ["items"],
};

// ---------------------------------------------------------------- nutrition label
const LABEL_PROMPT = `This image should show a packaged food's nutrition facts / nutritional information table.
Act as precise OCR: copy the numbers exactly as printed. Do not estimate or invent values.
Return:
- is_label: false if no nutrition table is readable.
- product_name: the product name if visible on the pack, else null.
- unit: "ml" if the table is per 100 ml / the product is a liquid, otherwise "g".
- serving_size: the serving size in g or ml as printed (number only), or null if not printed.
- serving_description: the serving as printed, e.g. "1 bar (30 g)", "2 biscuits", or null.
- per_100: values from the "per 100 g" / "per 100 ml" column, or null if the label has no such column.
- per_serving: values from the "per serving" column, or null if the label has no such column.
For both columns: calories in kcal (if only kJ is printed, divide by 4.184), protein, carbs (total carbohydrate), fat (total fat) and fiber (dietary fibre) in grams. Use null for any nutrient that is not printed.
- warnings: a short note if anything was unclear (blurry, cut off, ambiguous column), else null.`;

const NUTRIENTS = {
  type: "OBJECT",
  nullable: true,
  properties: {
    calories: { type: "NUMBER", nullable: true },
    protein: { type: "NUMBER", nullable: true },
    carbs: { type: "NUMBER", nullable: true },
    fat: { type: "NUMBER", nullable: true },
    fiber: { type: "NUMBER", nullable: true },
  },
};

const LABEL_SCHEMA = {
  type: "OBJECT",
  properties: {
    is_label: { type: "BOOLEAN" },
    product_name: { type: "STRING", nullable: true },
    unit: { type: "STRING", enum: ["g", "ml"] },
    serving_size: { type: "NUMBER", nullable: true },
    serving_description: { type: "STRING", nullable: true },
    per_100: NUTRIENTS,
    per_serving: NUTRIENTS,
    warnings: { type: "STRING", nullable: true },
  },
  required: ["is_label", "unit"],
};

type Nutr = { calories: number | null; protein: number | null; carbs: number | null; fat: number | null; fiber: number | null };
const KEYS = ["calories", "protein", "carbs", "fat", "fiber"] as const;

function cleanNutr(v: unknown): Nutr | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const out = {} as Nutr;
  let any = false;
  for (const k of KEYS) {
    const n = o[k] == null ? null : Number(o[k]);
    out[k] = n == null || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100) / 100;
    if (out[k] != null) any = true;
  }
  return any ? out : null;
}

function normalizeLabel(p: Record<string, unknown>) {
  const servingSize = Number(p.serving_size) > 0 ? Number(p.serving_size) : null;
  const perServing = cleanNutr(p.per_serving);
  let per100 = cleanNutr(p.per_100);
  let derived = false;
  // Label printed only per serving: convert to per 100 using the serving size.
  if (!per100 && perServing && servingSize) {
    per100 = {} as Nutr;
    for (const k of KEYS) per100[k] = perServing[k] == null ? null : Math.round((perServing[k]! / servingSize) * 10000) / 100;
    derived = true;
  }
  return {
    is_label: Boolean(p.is_label) && (per100 != null || perServing != null),
    product_name: p.product_name ? String(p.product_name).trim() : null,
    unit: p.unit === "ml" ? "ml" : "g",
    serving_size: servingSize,
    serving_description: p.serving_description ? String(p.serving_description) : null,
    per_100: per100,
    per_serving: perServing,
    per_100_derived: derived,
    warnings: p.warnings ? String(p.warnings) : null,
  };
}

// ---------------------------------------------------------------- handler
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return json({ error: "GEMINI_API_KEY secret is not set on this Supabase project." }, 500);
  // Primary model first, then a lighter fallback when Google reports overload (429/503), a timeout, or a missing model (404).
  // Aliases (*-latest) always point at a current model, so they don't go stale when Google retires versions.
  const models = [...new Set([
    Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest",
    "gemini-flash-lite-latest",
  ])];

  let image: string, mimeType: string, mode: "meal" | "label";
  try {
    const body = await req.json();
    image = String(body.image || "").replace(/^data:[^;]+;base64,/, "");
    mimeType = String(body.mimeType || "image/jpeg");
    mode = body.mode === "label" ? "label" : "meal";
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (!image) return json({ error: "Missing image (base64)" }, 400);
  if (image.length > 14_000_000) return json({ error: "Image too large (max ~10 MB)" }, 413);
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(mimeType)) return json({ error: "Unsupported image type" }, 400);

  const payload = JSON.stringify({
    contents: [{
      role: "user",
      parts: [{ inline_data: { mime_type: mimeType, data: image } }, { text: mode === "label" ? LABEL_PROMPT : MEAL_PROMPT }],
    }],
    generationConfig: {
      temperature: mode === "label" ? 0 : 0.2,
      responseMimeType: "application/json",
      responseSchema: mode === "label" ? LABEL_SCHEMA : MEAL_SCHEMA,
    },
  });
  const RETRYABLE = new Set([404, 408, 429, 500, 503, 504]);
  const deadline = Date.now() + 55_000; // stay well under the Edge Function wall-clock limit

  let res: Response | null = null;
  let model = models[0];
  let lastStatus = 0, lastDetail = "";
  outer: for (const m of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining < 5_000) break outer;
      model = m;
      try {
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: payload,
            signal: AbortSignal.timeout(Math.min(25_000, remaining)),
          },
        );
      } catch (e) {
        res = null;
        lastStatus = 504;
        lastDetail = `Request to ${m} timed out or failed: ${(e as Error).message}`;
        console.error(lastDetail);
        break; // slow model: move on to the lighter fallback instead of waiting again
      }
      if (res.ok) break outer;
      lastStatus = res.status;
      lastDetail = await res.text();
      console.error("Gemini error", m, res.status, lastDetail.slice(0, 300));
      if (!RETRYABLE.has(res.status)) {
        return json({ error: `Gemini API error (${res.status})`, detail: lastDetail.slice(0, 500) }, 502);
      }
      if (res.status === 404) break; // model not available: go straight to the next one
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  if (!res?.ok) {
    return json({
      error: [429, 503, 504].includes(lastStatus)
        ? "Gemini is busy right now. Please try again in a minute, or use Search foods."
        : `Gemini API error (${lastStatus})`,
      detail: lastDetail.slice(0, 500),
    }, 502);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
  try {
    const parsed = JSON.parse(text);
    if (mode === "label") return json({ label: normalizeLabel(parsed), model });
    const items = (parsed.items ?? []).map((i: Record<string, unknown>) => ({
      name: String(i.name ?? "").trim(),
      search_terms: Array.isArray(i.search_terms) ? i.search_terms.map(String) : [],
      quantity_description: i.quantity_description ? String(i.quantity_description) : null,
      estimated_grams: Math.max(1, Math.round(Number(i.estimated_grams) || 100)),
      confidence: typeof i.confidence === "number" ? i.confidence : null,
    })).filter((i: { name: string }) => i.name);
    return json({ items, model });
  } catch {
    return json({ error: "Could not parse Gemini response", raw: text.slice(0, 500) }, 502);
  }
});
