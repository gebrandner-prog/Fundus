-- Fundus v15: Kalorien pro Portion (von Claude geschätzt)
alter table public.recipes add column if not exists kcal integer check (kcal is null or kcal between 1 and 5000);
