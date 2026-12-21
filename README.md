# 🥗 Thali — an AI macro tracker built for Indian food

> A weekend project: snap a photo of your plate (or a packaged food's nutrition label) and get calories, protein, carbs, fat and fiber — backed by a 5,000-dish Indian nutrient database.

Most calorie apps are built around Western packaged foods and barcode scans. They struggle with a plate of dal, two rotis and a katori of sabzi. **Thali** is designed for how Indians actually eat: home-cooked dishes, katori/roti-sized portions, and the occasional packet of masala oats.

<p align="center">
  <img src="docs/screenshots/diary-desktop.png" alt="Diary — daily rings, goal progress and meals" width="100%">
</p>

---

## ✨ What it does

| | Feature | How it works |
|---|---|---|
| 📷 | **Snap a meal** | Upload or take a photo. Gemini identifies each dish and estimates its weight, then every dish is matched against the nutrient database. Review, tweak grams, log in one tap. |
| 🏷️ | **Scan a nutrition label** | Photograph the "Nutritional Information" table on any pack. Gemini acts purely as **OCR** — it reads the printed numbers (per 100 g / per serving, converting kJ → kcal). You confirm the values and enter how much you ate, in grams or servings. |
| 🔎 | **Search 5,000+ foods** | Typo-tolerant search in English or Hindi (e.g. *"paneer makhani"*, *"rajma chawal"*), with real serving sizes like *"1 katori (150 g)"* or *"2 chapatis (80 g)"*. |
| 🍳 | **Home recipes** | Enter a dish's ingredients once; Thali sums the nutrients, splits them per portion, and lets you log portions any day. |
| 📒 | **Daily diary** | Activity-style rings for calories, protein and fiber; progress against goals; energy split; per-meal breakdown; delete with **undo**. |
| 📈 | **Insights** | 7/14/30/90-day trends: calories vs goal, macros per day, protein trend, streaks, top foods, and plain-English nudges ("Protein is averaging 61 g/day — only 47% of your goal…"). |
| 🎯 | **Goals** | Set daily targets or let the app suggest them from your weight and aim (lose / maintain / gain). |

### Honest data, not fake zeros
Many foods in public datasets have no fiber value. Instead of silently counting them as 0 g, Thali stores fiber as **unknown** and shows **"n/a"**, and the diary tells you how many items lack fiber data, so the totals stay trustworthy.

---

## 📸 Screenshots

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/diary-mobile.png" alt="Diary on mobile"><br><sub><b>Diary (mobile)</b> — rings, goals, energy split</sub></td>
    <td width="33%"><img src="docs/screenshots/label-scan-mobile.png" alt="Nutrition label scan"><br><sub><b>Label scan</b> — Gemini reads the label; you confirm and pick the quantity</sub></td>
    <td width="33%"><img src="docs/screenshots/search-mobile.png" alt="Food search"><br><sub><b>Search</b> — fuzzy, bilingual search across 5,000+ foods</sub></td>
  </tr>
</table>

<img src="docs/screenshots/insights-desktop.png" alt="Insights dashboard" width="100%">
<sub><b>Insights</b> — trends, macro breakdown, protein vs goal, top foods and automatic tips</sub>

<img src="docs/screenshots/recipes-desktop.png" alt="Home recipes" width="100%">
<sub><b>My recipes</b> — a home-cooked dish summed from its ingredients and logged per portion</sub>

---

## 🧠 How it works

```mermaid
flowchart LR
    U[User] -->|photo of plate / label| FE[React app]
    U -->|search, recipes, goals| FE
    FE -->|image + mode| EF[Supabase Edge Function<br/>detect-food · Deno]
    EF -->|structured JSON prompt| G[Google Gemini<br/>vision model]
    G -->|dishes + grams<br/>or label values| EF
    EF --> FE
    FE -->|search_foods RPC<br/>fuzzy match| DB[(Supabase Postgres<br/>5,000 foods · diary · recipes)]
    FE -->|log entries| DB
    DB -->|views: daily_totals,<br/>recipe_totals| FE
```

**1. Meal photo → nutrients**
1. The browser downsizes the photo to a 1024 px JPEG on a canvas, which keeps uploads small and fast on mobile data.
2. A Supabase Edge Function sends it to Gemini with a **JSON response schema**, so the model must return `[{ name, search_terms[], quantity_description, estimated_grams, confidence }]`. No fragile text parsing.
3. Each dish is matched in Postgres with a ranked fuzzy search (exact name, then phrase, then all words in any order, then trigram similarity). The top candidates are offered so you can switch to the right match.
4. Nutrients are computed from the per-100 g values and **snapshotted** into the diary entry, so editing the database later never rewrites your history.

**2. Nutrition label → OCR**
- The same function in `label` mode uses a strict OCR prompt (temperature 0). It copies printed numbers only and returns `null` for anything not printed.
- Server-side normalisation cleans the values. If a label lists only per-serving values, it derives per-100 g from the serving size.
- The user always sees and can edit the numbers before logging. The AI never writes to the diary on its own.

**3. Reliability**
- Gemini calls go through a model fallback chain (`gemini-flash-latest`, then `gemini-flash-lite-latest`) with per-call timeouts, retries on 429/5xx and an overall deadline.
- The UI shows a live elapsed timer and a "retrying with a backup model…" hint instead of a spinner that hangs forever.
- The API key lives only as a server-side secret. The browser never sees it.

---

## 🛠️ Tech stack

| Layer | Tools |
|---|---|
| Frontend | **React 19**, **TypeScript**, **Vite**, **Tailwind CSS v4**, Recharts |
| Backend | **Supabase**: Postgres 17, Row Level Security, `pg_trgm` fuzzy search, SQL views, Deno **Edge Functions** |
| AI | **Google Gemini** (vision, structured JSON output) |
| Design | Apple Human Interface–inspired: system font, segmented controls, translucent tab bar, spring-like motion, `prefers-reduced-motion` / `-transparency` / `-contrast` support |
| Hosting | Static frontend on Vercel |

### Database at a glance
| Object | Purpose |
|---|---|
| `foods` | 5,020 Indian foods; nutrients per 100 g, Hindi names, aliases, serving sizes (`jsonb`), generated search column + GIN trigram index |
| `food_logs` | Diary entries with nutrient snapshot, meal, and source (`photo` / `label` / `search` / `recipe`) |
| `recipes`, `recipe_ingredients` | Home-cooked dishes |
| `settings` | Daily goals |
| `daily_totals`, `recipe_totals` | Aggregation views (`security_invoker`) |
| `search_foods(q, lim)` | Ranked fuzzy-search function |

The full schema is in [`supabase/schema.sql`](supabase/schema.sql).

---

## 🚀 Run it yourself

**Prerequisites:** Node 20+, a free [Supabase](https://supabase.com) project, a [Google AI Studio](https://aistudio.google.com) API key.

1. **Database**: open the Supabase SQL editor and run `supabase/schema.sql`. Then load your nutrient data into the `foods` table (columns: `id, name, hindi_name, aliases, category, diet, calories, protein, carbs, fat, fiber, servings`, all values per 100 g).
2. **Edge Function**: deploy `supabase/functions/detect-food` and add your Gemini key as a secret:
   ```bash
   npx supabase functions deploy detect-food --project-ref <your-project-ref>
   npx supabase secrets set GEMINI_API_KEY=<your-key> --project-ref <your-project-ref>
   ```
3. **Frontend**: copy `.env.example` to `.env`, fill in your project URL and publishable key, then:
   ```bash
   npm install
   npm run dev        # http://localhost:5173
   ```

> ⚠️ This is a single-user personal project with **no login**, so the database policies are open. Add Supabase Auth and per-user RLS before sharing a deployment publicly.

---

## 📁 Project structure

```
src/
  App.tsx                 app shell: large titles, date navigator, tab bar
  components/
    Today.tsx             diary: rings, goals, meals, undo delete
    AddFood.tsx           meal photo + search flows
    LabelScan.tsx         nutrition-label OCR flow
    Recipes.tsx           home recipes editor + logging
    Analytics.tsx         insights dashboard
    GoalsSettings.tsx     goals + goal calculator
    ui.tsx                shared UI: Segmented, Rings, Toast, Icon, MacroPills…
  lib/
    api.ts                Supabase queries + Edge Function calls
    nutrition.ts          types and nutrient maths
    image.ts              client-side image downscaling
supabase/
  schema.sql              database schema
  functions/detect-food/  Gemini Edge Function (meal + label modes)
```

---

## 🗺️ Ideas for next

- Per-user accounts (Supabase Auth + RLS)
- Barcode scanning for packaged foods
- Fill fiber gaps in the dataset
- Weekly email summary
