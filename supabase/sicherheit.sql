-- ============================================================
--  Fundus – Sicherheits-Nachbesserung (Dez. 2026)
--  Einmal im SQL Editor ausführen. Kann gefahrlos wiederholt werden.
-- ============================================================

-- 1) Import-Schlüssel sind privat: Familienmitglieder sehen von den
--    anderen nur Name und Kennung, den eigenen Schlüssel holt die App
--    über die Funktion fundus_my_token().
revoke select on public.fundus_members from authenticated;
grant select (user_id, name, created_at) on public.fundus_members to authenticated;

create or replace function public.fundus_my_token() returns text
language sql stable security definer set search_path = public as $$
  select import_token from public.fundus_members where user_id = auth.uid();
$$;

-- 2) Schlüssel erneuern, falls er in falsche Hände geraten ist.
--    Der alte Schlüssel gilt danach sofort nicht mehr.
create or replace function public.fundus_new_token() returns text
language sql volatile security definer set search_path = public as $$
  update public.fundus_members
     set import_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
   where user_id = auth.uid()
  returning import_token;
$$;

revoke execute on function public.fundus_my_token(), public.fundus_new_token() from public, anon;
grant execute on function public.fundus_my_token(), public.fundus_new_token() to authenticated;

-- 3) Kleinigkeiten, die der Supabase-Sicherheitsberater bemängelt
alter function public.touch_updated_at() set search_path = public;
revoke execute on function public.is_fundus_member() from public, anon;
grant execute on function public.is_fundus_member() to authenticated;
