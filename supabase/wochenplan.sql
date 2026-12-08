-- ============================================================
--  Fundus – Wochenplan und Einkaufsliste (Erweiterung, Dez. 2026)
--  Einmal im SQL Editor ausführen. Kann gefahrlos wiederholt werden.
-- ============================================================

-- Gerichte der Woche: gemeinsam für die ganze Familie
create table if not exists public.week_plan (
  id          uuid primary key default gen_random_uuid(),
  recipe_id   uuid not null references public.recipes(id) on delete cascade,
  portions    int not null default 4 check (portions between 1 and 24),
  day         int check (day between 1 and 7),          -- 1 = Montag, leer = noch offen
  done        boolean not null default false,          -- schon gekocht
  added_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- Einkaufsliste: abgehakte Zutaten und selbst ergänzte Einträge.
-- Die Zutaten selbst rechnet die App aus dem Wochenplan aus.
create table if not exists public.shopping_items (
  key         text primary key,                        -- "z:linsen|g" (Zutat) oder "x:…" (eigener Eintrag)
  label       text,                                    -- nur bei eigenen Einträgen
  manual      boolean not null default false,
  checked     boolean not null default false,
  updated_at  timestamptz not null default now()
);

alter table public.week_plan      enable row level security;
alter table public.shopping_items enable row level security;

grant select, insert, update, delete on public.week_plan, public.shopping_items to authenticated;
revoke all on public.week_plan, public.shopping_items from anon;

drop policy if exists "Familie plant Woche"    on public.week_plan;
drop policy if exists "Familie kauft ein"      on public.shopping_items;
create policy "Familie plant Woche" on public.week_plan
  for all using (public.is_fundus_member()) with check (public.is_fundus_member());
create policy "Familie kauft ein" on public.shopping_items
  for all using (public.is_fundus_member()) with check (public.is_fundus_member());
