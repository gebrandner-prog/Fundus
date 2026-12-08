-- ============================================================
--  Fundus – Datenbank-Schema für Supabase
--  Läuft im selben Supabase-Projekt wie die Bibliothek.
--  Einmal im Supabase-Dashboard unter „SQL Editor“ einfügen
--  und auf „Run“ klicken. Mehrfaches Ausführen schadet nicht.
-- ============================================================

-- ------------------------------------------------------------
--  Familienmitglieder: Wer hier eingetragen ist, sieht den
--  gemeinsamen Fundus. Jede Person bekommt einen eigenen
--  Import-Schlüssel für den iPhone-Kurzbefehl.
-- ------------------------------------------------------------
create table if not exists public.fundus_members (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  name          text not null,
  import_token  text not null unique
                default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  created_at    timestamptz not null default now()
);

-- Hilfsfunktion: Ist die angemeldete Person Familienmitglied?
create or replace function public.is_fundus_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.fundus_members where user_id = auth.uid());
$$;

-- ------------------------------------------------------------
--  Rezepte
-- ------------------------------------------------------------
create table if not exists public.recipes (
  id              uuid primary key default gen_random_uuid(),
  created_by      uuid default auth.uid() references auth.users(id) on delete set null,
  status          text not null default 'eingang'
                  check (status in ('eingang', 'fundus', 'verworfen')),

  title           text not null,
  summary         text,
  category        text,
  tags            text[] not null default '{}',
  minutes         int,
  servings        int,
  ingredients     jsonb not null default '[]',   -- [{amount, unit, name, note}]
  steps           jsonb not null default '[]',   -- ["Schritt 1", ...]
  thermomix       boolean not null default false,

  ampel           text check (ampel in ('gruen', 'gelb', 'rot')),
  daily_dozen     jsonb not null default '{}',   -- {"bohnen":1, "blattgruen":1, ...} pro Portion
  health_note     text,
  health_tip      text,

  source_account  text,
  source_url      text,
  ai_flags        text[] not null default '{}',  -- z. B. "Mengen ergänzt"
  images          text[] not null default '{}',  -- Pfade im Speicher-Bucket "fundus"
  duplicate_of    uuid references public.recipes(id) on delete set null,
  import_id       uuid,

  favorite        boolean not null default false,
  notes           text,
  last_cooked     date,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists recipes_status on public.recipes (status, created_at desc);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists recipes_touch on public.recipes;
create trigger recipes_touch before update on public.recipes
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------------
--  Sterne: jede Person bewertet jedes Rezept einmal (1–5)
-- ------------------------------------------------------------
create table if not exists public.recipe_ratings (
  recipe_id   uuid not null references public.recipes(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  stars       int not null check (stars between 1 and 5),
  updated_at  timestamptz not null default now(),
  primary key (recipe_id, user_id)
);

-- ------------------------------------------------------------
--  Importe: zeigt in der App „wird gelesen …“ und Fehler an
-- ------------------------------------------------------------
create table if not exists public.fundus_imports (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete set null,
  status        text not null default 'laeuft' check (status in ('laeuft', 'fertig', 'fehler')),
  image_count   int not null default 0,
  recipe_count  int not null default 0,
  message       text,
  created_at    timestamptz not null default now()
);

-- ------------------------------------------------------------
--  Zugriffsschutz: Nur Familienmitglieder sehen etwas.
-- ------------------------------------------------------------
alter table public.fundus_members  enable row level security;
alter table public.recipes         enable row level security;
alter table public.recipe_ratings  enable row level security;
alter table public.fundus_imports  enable row level security;

grant select on public.fundus_members to authenticated;
grant select, insert, update, delete on public.recipes to authenticated;
grant select, insert, update, delete on public.recipe_ratings to authenticated;
grant select on public.fundus_imports to authenticated;
-- Die Import-Funktion arbeitet mit dem geheimen Schlüssel (Rolle service_role).
-- Neuere Supabase-Projekte vergeben dieser Rolle keine Rechte mehr automatisch.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.fundus_members, public.recipes, public.recipe_ratings, public.fundus_imports to service_role;
revoke all on public.fundus_members, public.recipes, public.recipe_ratings, public.fundus_imports from anon;

drop policy if exists "Familie sieht Mitglieder"   on public.fundus_members;
drop policy if exists "Familie liest Rezepte"       on public.recipes;
drop policy if exists "Familie legt Rezepte an"     on public.recipes;
drop policy if exists "Familie ändert Rezepte"      on public.recipes;
drop policy if exists "Familie löscht Rezepte"      on public.recipes;
drop policy if exists "Familie liest Sterne"        on public.recipe_ratings;
drop policy if exists "eigene Sterne setzen"        on public.recipe_ratings;
drop policy if exists "eigene Sterne ändern"        on public.recipe_ratings;
drop policy if exists "eigene Sterne löschen"       on public.recipe_ratings;
drop policy if exists "Familie sieht Importe"       on public.fundus_imports;

create policy "Familie sieht Mitglieder" on public.fundus_members for select using (public.is_fundus_member());
create policy "Familie liest Rezepte"    on public.recipes for select using (public.is_fundus_member());
create policy "Familie legt Rezepte an"  on public.recipes for insert with check (public.is_fundus_member());
create policy "Familie ändert Rezepte"   on public.recipes for update using (public.is_fundus_member()) with check (public.is_fundus_member());
create policy "Familie löscht Rezepte"   on public.recipes for delete using (public.is_fundus_member());
create policy "Familie liest Sterne"     on public.recipe_ratings for select using (public.is_fundus_member());
create policy "eigene Sterne setzen"     on public.recipe_ratings for insert with check (user_id = auth.uid() and public.is_fundus_member());
create policy "eigene Sterne ändern"     on public.recipe_ratings for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "eigene Sterne löschen"    on public.recipe_ratings for delete using (user_id = auth.uid());
create policy "Familie sieht Importe"    on public.fundus_imports for select using (public.is_fundus_member());

-- ------------------------------------------------------------
--  Speicher für die Screenshots (privat, nur für die Familie)
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('fundus', 'fundus', false)
on conflict (id) do nothing;

drop policy if exists "Fundus-Bilder lesen"    on storage.objects;
drop policy if exists "Fundus-Bilder hochladen" on storage.objects;
drop policy if exists "Fundus-Bilder löschen"  on storage.objects;

create policy "Fundus-Bilder lesen"     on storage.objects for select using (bucket_id = 'fundus' and public.is_fundus_member());
create policy "Fundus-Bilder hochladen" on storage.objects for insert with check (bucket_id = 'fundus' and public.is_fundus_member());
create policy "Fundus-Bilder löschen"   on storage.objects for delete using (bucket_id = 'fundus' and public.is_fundus_member());

-- ============================================================
--  Familienmitglieder eintragen (nach dem Anlegen der Personen
--  unter Authentication → Users). E-Mail-Adressen anpassen und
--  die Zeilen ohne „--“ davor ausführen:
--
-- insert into public.fundus_members (user_id, name)
--   select id, 'Gerhard' from auth.users where email = 'DEINE-EMAIL'
--   on conflict (user_id) do nothing;
-- ============================================================
