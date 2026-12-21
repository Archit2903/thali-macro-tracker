-- Thali — database schema (Supabase / Postgres 17)
-- Run once in the Supabase SQL editor of a fresh project, then load your nutrient data into `foods`.

create extension if not exists pg_trgm with schema extensions;

-- Immutable helper so the generated search column is allowed
create or replace function public.arr_text(text[]) returns text
language sql immutable parallel safe set search_path = '' as $$ select array_to_string($1, ' ') $$;

-- ------------------------------------------------------------------ nutrient reference DB
-- All nutrient values are per 100 g. fiber is NULL when the source has no value (shown as "n/a").
create table public.foods (
  id text primary key,
  name text not null,
  hindi_name text,
  aliases text[] not null default '{}',
  category text,
  diet text,                                   -- 'veg' | 'non-veg'
  calories numeric not null default 0,
  protein numeric not null default 0,
  carbs numeric not null default 0,
  fat numeric not null default 0,
  fiber numeric,
  servings jsonb not null default '[]',        -- [{id, label, amount}] e.g. {"id":"bowl","label":"1 bowl (150 g)","amount":150}
  search_text text generated always as (
    lower(name || ' ' || coalesce(hindi_name,'') || ' ' || public.arr_text(aliases))
  ) stored
);
create index foods_search_trgm on public.foods using gin (search_text extensions.gin_trgm_ops);
alter table public.foods enable row level security;
create policy "foods readable" on public.foods for select to anon, authenticated using (true);

-- ------------------------------------------------------------------ goals (single-user)
create table public.settings (
  id int primary key default 1 check (id = 1),
  goal_calories numeric not null default 2000,
  goal_protein numeric not null default 120,
  goal_carbs numeric not null default 220,
  goal_fat numeric not null default 65,
  goal_fiber numeric not null default 30,
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1);
alter table public.settings enable row level security;
create policy "settings read" on public.settings for select to anon, authenticated using (true);
create policy "settings update" on public.settings for update to anon, authenticated using (id = 1) with check (id = 1);

-- ------------------------------------------------------------------ home-cooked recipes
create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  portions numeric not null default 1 check (portions > 0),
  created_at timestamptz not null default now()
);
alter table public.recipes enable row level security;
create policy "recipes open" on public.recipes for all to anon, authenticated using (true) with check (true);

create table public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  food_id text not null references public.foods(id),
  grams numeric not null check (grams > 0),
  position int not null default 0
);
create index recipe_ingredients_recipe on public.recipe_ingredients(recipe_id);
create index recipe_ingredients_food on public.recipe_ingredients(food_id);
alter table public.recipe_ingredients enable row level security;
create policy "recipe ingredients open" on public.recipe_ingredients for all to anon, authenticated using (true) with check (true);

-- ------------------------------------------------------------------ diary
-- Nutrients are snapshotted at log time, so later edits to foods/recipes don't rewrite history.
create table public.food_logs (
  id uuid primary key default gen_random_uuid(),
  log_date date not null default current_date,
  meal text not null default 'snack' check (meal in ('breakfast','lunch','dinner','snack')),
  source text not null default 'search' check (source in ('photo','search','recipe','label')),
  food_id text references public.foods(id) on delete set null,
  recipe_id uuid references public.recipes(id) on delete set null,
  name text not null,
  grams numeric,
  quantity_label text,
  calories numeric not null default 0,
  protein numeric not null default 0,
  carbs numeric not null default 0,
  fat numeric not null default 0,
  fiber numeric,
  created_at timestamptz not null default now()
);
create index food_logs_date on public.food_logs(log_date);
create index food_logs_food on public.food_logs(food_id);
create index food_logs_recipe on public.food_logs(recipe_id);
alter table public.food_logs enable row level security;
create policy "food logs open" on public.food_logs for all to anon, authenticated using (true) with check (true);

-- ------------------------------------------------------------------ views
create view public.daily_totals with (security_invoker = true) as
select log_date,
  round(sum(calories),1) as calories, round(sum(protein),1) as protein,
  round(sum(carbs),1) as carbs, round(sum(fat),1) as fat, round(sum(fiber),1) as fiber,
  count(*) as entries,
  count(*) filter (where fiber is null) as entries_without_fiber
from public.food_logs group by log_date;

create view public.recipe_totals with (security_invoker = true) as
select r.id as recipe_id, r.name, r.portions, r.created_at,
  coalesce(sum(i.grams),0) as total_grams,
  coalesce(round(sum(f.calories*i.grams/100),1),0) as calories,
  coalesce(round(sum(f.protein*i.grams/100),1),0) as protein,
  coalesce(round(sum(f.carbs*i.grams/100),1),0) as carbs,
  coalesce(round(sum(f.fat*i.grams/100),1),0) as fat,
  round(sum(f.fiber*i.grams/100),1) as fiber,
  count(i.id) filter (where f.fiber is null) as ingredients_without_fiber
from public.recipes r
left join public.recipe_ingredients i on i.recipe_id = r.id
left join public.foods f on f.id = i.food_id
group by r.id;

-- ------------------------------------------------------------------ fuzzy search
-- Ranking: exact name > whole phrase > all words (any order) > most words > trigram similarity > shorter name.
create or replace function public.search_foods(q text, lim int default 15)
returns setof public.foods
language sql stable
set search_path = public, extensions
as $$
  with t as (
    select lower(trim(q)) as s,
           array(select w from unnest(regexp_split_to_array(lower(trim(q)), '\s+')) w where length(w) > 2) as words
  ),
  c as (
    select f.*, t.s as s,
      (f.search_text like '%' || t.s || '%') as phrase,
      coalesce((select bool_and(f.search_text like '%' || w || '%') from unnest(t.words) w), false) as all_words,
      (select count(*) from unnest(t.words) w where f.search_text like '%' || w || '%') as hits
    from public.foods f, t
    where length(t.s) > 0 and (
      f.search_text like '%' || t.s || '%'
      or t.s <% f.search_text
      or exists (select 1 from unnest(t.words) w where f.search_text like '%' || w || '%')
    )
  )
  select id, name, hindi_name, aliases, category, diet, calories, protein, carbs, fat, fiber, servings, search_text
  from c
  order by
    (lower(name) = s) desc,
    phrase desc,
    all_words desc,
    hits desc,
    extensions.word_similarity(s, search_text) desc,
    extensions.similarity(s, lower(name)) desc,
    length(name) asc
  limit least(greatest(lim,1),50);
$$;
grant execute on function public.search_foods(text,int) to anon, authenticated;
