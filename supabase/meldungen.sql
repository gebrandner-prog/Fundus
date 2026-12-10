-- ============================================================
--  Fundus – Fehlermeldungen im Eingang wegwischen (Dez. 2026)
--  Einmal im SQL Editor ausführen. Kann gefahrlos wiederholt werden.
--
--  Familienmitglieder dürfen eine Meldung entfernen, wenn der Import
--  fehlgeschlagen ist oder kein Rezept ergeben hat. Laufende Importe
--  und Importe mit Rezepten bleiben unangetastet.
-- ============================================================

create or replace function public.fundus_dismiss_import(p_import uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_fundus_member() then return false; end if;
  delete from public.fundus_imports
   where id = p_import
     and (status = 'fehler' or (status = 'fertig' and recipe_count = 0));
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke execute on function public.fundus_dismiss_import(uuid) from public, anon;
grant execute on function public.fundus_dismiss_import(uuid) to authenticated;
