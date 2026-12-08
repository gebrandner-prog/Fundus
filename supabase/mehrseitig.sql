-- ============================================================
--  Fundus – Mehrere Seiten per Kurzbefehl (Dez. 2026)
--  Einmal im SQL Editor ausführen. Kann gefahrlos wiederholt werden.
--
--  Schickt der Kurzbefehl kurz hintereinander mehrere Bildschirmfotos,
--  sammelt Fundus sie zu EINEM Import. Erst wenn 25 Sekunden keine
--  weitere Seite kommt, liest Claude alle Seiten gemeinsam.
-- ============================================================

-- 1) Neuer Zustand „sammelt“ und Zeitpunkt der letzten Seite
alter table public.fundus_imports drop constraint if exists fundus_imports_status_check;
alter table public.fundus_imports add constraint fundus_imports_status_check
  check (status in ('sammelt', 'laeuft', 'fertig', 'fehler'));
alter table public.fundus_imports add column if not exists last_page_at timestamptz;

-- 2) Zwischenablage für die Seiten, bis Claude sie liest.
--    Nur die Import-Funktion kommt dran (keine Regeln für die App),
--    nach dem Lesen werden die Seiten sofort gelöscht.
create table if not exists public.fundus_import_pages (
  id         bigint generated always as identity primary key,
  import_id  uuid not null references public.fundus_imports(id) on delete cascade,
  media_type text not null,
  b64        text not null,
  created_at timestamptz not null default now()
);
alter table public.fundus_import_pages enable row level security;
revoke all on public.fundus_import_pages from anon, authenticated;
grant all on public.fundus_import_pages to service_role;

-- 3) Seite ablegen: an einen offenen Sammel-Import anhängen oder einen neuen beginnen.
--    Die Zeilensperre (for update) verhindert, dass eine Seite verloren geht,
--    während Claude gerade zu lesen beginnt.
create or replace function public.fundus_add_page(p_user uuid, p_type text, p_b64 text)
returns table (out_import uuid, out_page int, out_new boolean)
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_count int;
begin
  select i.id into v_id from public.fundus_imports i
   where i.user_id = p_user and i.status = 'sammelt' and i.created_at > now() - interval '3 minutes'
   order by i.created_at desc limit 1
   for update;
  if v_id is null then
    insert into public.fundus_imports (user_id, status, image_count, last_page_at)
    values (p_user, 'sammelt', 1, now()) returning id into v_id;
    insert into public.fundus_import_pages (import_id, media_type, b64) values (v_id, p_type, p_b64);
    return query select v_id, 1, true;
  else
    update public.fundus_imports set image_count = image_count + 1, last_page_at = now()
     where id = v_id returning image_count into v_count;
    insert into public.fundus_import_pages (import_id, media_type, b64) values (v_id, p_type, p_b64);
    return query select v_id, v_count, false;
  end if;
end $$;

-- 4) Sammeln beenden, wenn 25 s Ruhe war (oder nach spätestens 75 s).
--    Liefert true, wenn dieser Aufruf den Import übernommen hat.
create or replace function public.fundus_claim(p_import uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.fundus_imports set status = 'laeuft'
   where id = p_import and status = 'sammelt'
     and (last_page_at < now() - interval '25 seconds' or created_at < now() - interval '75 seconds');
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke execute on function public.fundus_add_page(uuid, text, text), public.fundus_claim(uuid) from public, anon, authenticated;
grant execute on function public.fundus_add_page(uuid, text, text), public.fundus_claim(uuid) to service_role;
