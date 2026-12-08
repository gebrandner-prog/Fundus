-- ============================================================
--  Fundus – Persönliches „Tägliches Dutzend“ (Dez. 2026)
--  Einmal im SQL Editor ausführen. Kann gefahrlos wiederholt werden.
--
--  Pro Person und Tag eine Zeile mit den abgehakten Portionen,
--  z. B. {"bohnen": 2, "beeren": 1, "getraenke": 4}.
--  Jede Person sieht und ändert NUR ihre eigenen Einträge.
-- ============================================================

create table if not exists public.daily_dozen_log (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day        date not null,
  counts     jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.daily_dozen_log enable row level security;
grant select, insert, update, delete on public.daily_dozen_log to authenticated;
revoke all on public.daily_dozen_log from anon;

drop policy if exists "Eigenes Dutzend" on public.daily_dozen_log;
create policy "Eigenes Dutzend" on public.daily_dozen_log
  for all using (user_id = auth.uid() and public.is_fundus_member())
  with check (user_id = auth.uid() and public.is_fundus_member());
