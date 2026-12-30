-- Online-Speicher für den Beetplan. Einmal im Supabase-Dashboard unter "SQL Editor" ausführen.
-- Ohne Anmeldung: Jeder mit dem Link zur App darf den Plan lesen und ändern.
-- Soll nur noch der eigene Benutzer ändern dürfen: supabase/login.sql ausführen (danach nicht mehr dieses Skript).
-- Mehrfaches Ausführen schadet nicht.

create table if not exists public.bed_plans (
  season text primary key check (season ~ '^\d{4}$'),
  beds jsonb not null check (jsonb_typeof(beds) = 'array'),
  -- Fotos je Beet, die beim Speichern in src/beds_data.json standen (siehe src/utils/cloud.ts)
  base_images jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.bed_plans enable row level security;

revoke all on public.bed_plans from anon, authenticated;
grant select, insert, update, delete on public.bed_plans to anon, authenticated;

drop policy if exists "Jeder darf lesen" on public.bed_plans;
drop policy if exists "Nur Gärtner ändern" on public.bed_plans;
drop policy if exists "Jeder darf ändern" on public.bed_plans;
create policy "Jeder darf ändern" on public.bed_plans
  for all to anon, authenticated using (true) with check (true);
