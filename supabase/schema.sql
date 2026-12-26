-- Thali — database schema (Supabase / Postgres 17)
-- Run once in the Supabase SQL editor of a fresh project. `foods` starts empty and fills itself as you use the app.

create extension if not exists pg_trgm with schema extensions;
create extension if not exists fuzzystrmatch with schema extensions;

-- Immutable helper so the generated search column is allowed
create or replace function public.arr_text(text[]) returns text
language sql immutable parallel safe set search_path = '' as $$ select array_to_string($1, ' ') $$;

-- ------------------------------------------------------------------ food library
-- Grows by itself: every Gemini result (search or meal photo) and every named label is stored here and reused.
-- Nutrients are per 100 g (or 100 ml). fiber is NULL when unknown (shown as "n/a").
create table public.foods (
  id text primary key default gen_random_uuid()::text,
  name text not null check (length(btrim(name)) between 1 and 120),
  name_key text generated always as (lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))) stored unique,
  hindi_name text,
  aliases text[] not null default '{}',        -- other names and spellings, including what was typed
  category text,
  diet text,                                   -- 'veg' | 'egg' | 'non-veg'
  unit text not null default 'g' check (unit in ('g','ml')),
  calories numeric not null default 0 check (calories >= 0),
  protein numeric not null default 0 check (protein >= 0),
  carbs numeric not null default 0 check (carbs >= 0),
  fat numeric not null default 0 check (fat >= 0),
  fiber numeric check (fiber >= 0),
  servings jsonb not null default '[]',        -- [{id, label, amount}] e.g. {"id":"s1","label":"1 cup (150 ml)","amount":150}
  source text not null check (source in ('search','photo','label')),
  verified boolean not null default false,     -- from a label, or corrected by the user
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_text text generated always as (
    lower(name || ' ' || coalesce(hindi_name,'') || ' ' || public.arr_text(aliases))
  ) stored
);
alter table public.foods enable row level security;
create policy "foods read" on public.foods for select to anon, authenticated using (true);
create policy "foods add" on public.foods for insert to anon, authenticated with check (true);
create policy "foods correct" on public.foods for update to anon, authenticated using (true) with check (true);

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

-- ------------------------------------------------------------------ typo-tolerant search
-- How well a typed word matches a food word: exact > starts with > contains > small typo > sounds alike.
create or replace function public.word_score(q text, w text)
returns real language sql immutable parallel safe
set search_path = extensions, pg_catalog
as $$
  select case
    when q = w then 1.0
    when length(q) >= 2 and starts_with(w, q) then 0.9
    when length(w) >= 3 and starts_with(q, w) and length(q) - length(w) <= 2 then 0.75
    when length(q) >= 4 and position(q in w) > 0 then 0.7
    when length(q) > 40 or length(w) > 40 then 0
    -- a missing middle letter in a short word: "ot" = oat, "dl" = dal
    when length(q) = 2 and length(w) = 3 and left(q,1) = left(w,1) and right(q,1) = right(w,1) then 0.55
    when length(q) >= 3 and left(q,1) = left(w,1)
      and levenshtein(q, w) <= (case when length(q) <= 5 then 1 else 2 end) then 0.6
    when length(q) >= 5 and levenshtein(q, w) <= 1 then 0.57
    when length(q) >= 3 and left(q,1) = left(w,1) and length(dmetaphone(q)) >= 2
      and dmetaphone(q) = dmetaphone(w) and levenshtein(q, w) <= greatest(2, length(w) / 2) then 0.55
    when length(q) >= 6 and levenshtein(q, left(w, length(q))) <= 1 then 0.55
    else 0 end::real
$$;

create or replace function public.search_foods(q text, lim int default 15)
returns setof public.foods language sql stable
set search_path = public, extensions
as $$
  with raw as (
    select w from regexp_split_to_table(lower(q), '[^[:alnum:]]+') w where w <> ''
  ),
  words as (
    select distinct w from raw
    where (length(w) > 1 and w not in ('with','and','of','the','in'))
       or not exists (select 1 from raw r2 where length(r2.w) > 1 and r2.w not in ('with','and','of','the','in'))
  ),
  full_q as (select lower(btrim(regexp_replace(q, '\s+', ' ', 'g'))) as s, (select string_agg(w, '') from raw) as compact),
  scored as (
    select f.id,
      greatest(
        (select avg(best) from (
          select max(public.word_score(words.w, fw)) as best
          from words cross join regexp_split_to_table(f.search_text, '[^[:alnum:]]+') fw
          where fw <> '' group by words.w) b),
        case when length(full_q.compact) >= 4
          and regexp_replace(f.search_text, '[^[:alnum:]]+', '', 'g') like '%' || full_q.compact || '%' then 0.85 else 0 end,
        -- whole name with spaces ignored: "supr you" = SuperYou
        case when length(full_q.compact) between 6 and 60 and length(f.name_key) <= 60
          and extensions.levenshtein(full_q.compact, regexp_replace(f.name_key, '[^[:alnum:]]+', '', 'g'))
              <= (case when length(full_q.compact) < 9 then 1 else 2 end) then 0.6 else 0 end
      ) as score,
      f.name_key = full_q.s as exact_name,
      full_q.s = any (f.aliases) as exact_alias,
      extensions.similarity(full_q.s, f.name_key) as sim
    from public.foods f, full_q
    where full_q.compact is not null
  )
  select f.* from scored s join public.foods f on f.id = s.id
  where s.score > 0.5 or s.exact_name or s.exact_alias
  order by s.exact_name desc, s.exact_alias desc, s.score desc, s.sim desc, f.verified desc, length(f.name)
  limit least(greatest(lim,1),50);
$$;

-- ------------------------------------------------------------------ add to the library
-- One row per name. mode: 'keep'    = an existing food wins (meal photos)
--                         'refresh' = replaces an earlier AI estimate, never verified values (AI search)
--                         'replace' = the new values win (scanned labels)
create or replace function public.save_food(p jsonb, mode text default 'refresh')
returns setof public.foods language plpgsql
set search_path = public
as $$
declare
  key text := lower(btrim(regexp_replace(p->>'name', '\s+', ' ', 'g')));
  new_aliases text[];
  hit public.foods;
begin
  if key is null or key = '' then raise exception 'A food needs a name'; end if;
  if mode not in ('keep','refresh','replace') then raise exception 'Unknown mode %', mode; end if;
  select coalesce(array_agg(distinct a), '{}') into new_aliases from (
    select lower(btrim(x)) a from jsonb_array_elements_text(coalesce(p->'aliases','[]'::jsonb)) x) t
    where a <> '' and a <> key and length(a) <= 60;

  if mode = 'keep' then
    select * into hit from public.foods f where f.name_key = key or key = any (f.aliases)
      order by (f.name_key = key) desc, f.verified desc, f.created_at limit 1;
    if found then return next hit; return; end if;
  end if;

  return query
  insert into public.foods as f (name, hindi_name, aliases, category, diet, unit, calories, protein, carbs, fat, fiber, servings, source, verified)
  values (btrim(p->>'name'), nullif(p->>'hindi_name',''), new_aliases, p->>'category', p->>'diet', coalesce(p->>'unit','g'),
    coalesce((p->>'calories')::numeric,0), coalesce((p->>'protein')::numeric,0), coalesce((p->>'carbs')::numeric,0),
    coalesce((p->>'fat')::numeric,0), (p->>'fiber')::numeric, coalesce(p->'servings','[]'::jsonb),
    p->>'source', coalesce((p->>'verified')::boolean,false))
  on conflict (name_key) do update set
    aliases = (select coalesce(array_agg(distinct a), '{}') from unnest(f.aliases || excluded.aliases) a),
    hindi_name = coalesce(f.hindi_name, excluded.hindi_name),
    category = coalesce(f.category, excluded.category),
    diet = coalesce(f.diet, excluded.diet),
    unit = case when mode = 'replace' or (mode = 'refresh' and not f.verified) then excluded.unit else f.unit end,
    calories = case when mode = 'replace' or (mode = 'refresh' and not f.verified) then excluded.calories else f.calories end,
    protein = case when mode = 'replace' or (mode = 'refresh' and not f.verified) then excluded.protein else f.protein end,
    carbs = case when mode = 'replace' or (mode = 'refresh' and not f.verified) then excluded.carbs else f.carbs end,
    fat = case when mode = 'replace' or (mode = 'refresh' and not f.verified) then excluded.fat else f.fat end,
    fiber = case when mode = 'replace' or (mode = 'refresh' and not f.verified) then excluded.fiber else f.fiber end,
    servings = case when mode = 'replace' or (mode = 'refresh' and not f.verified) then excluded.servings else f.servings end,
    source = case when mode = 'replace' then excluded.source else f.source end,
    verified = f.verified or excluded.verified,
    updated_at = now()
  returning f.*;
end $$;

grant execute on function public.search_foods(text,int), public.save_food(jsonb,text) to anon, authenticated;
