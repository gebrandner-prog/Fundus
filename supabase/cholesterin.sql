-- Fundus v18: Wirkung auf den Cholesterinspiegel (von Claude eingeschätzt)
alter table public.recipes add column if not exists chol text check (chol is null or chol in ('senkend', 'neutral', 'erhoehend'));
alter table public.recipes add column if not exists chol_note text;
