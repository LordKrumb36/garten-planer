-- Nur für später: Ändern erst nach Anmeldung. Reihenfolge:
-- 1. supabase/setup.sql ist schon gelaufen.
-- 2. Unter Authentication > Users den eigenen Benutzer anlegen: Nur er darf danach ändern.
-- 3. Dieses Skript ausführen.
-- 4. LOGIN_REQUIRED in src/utils/cloud.ts auf true setzen und die App neu veröffentlichen.

create table if not exists public.garden_editors (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.bed_plans enable row level security;
alter table public.garden_editors enable row level security;

revoke all on public.bed_plans, public.garden_editors from anon, authenticated;
grant select on public.bed_plans to anon, authenticated;
grant insert, update, delete on public.bed_plans to authenticated;
grant select on public.garden_editors to authenticated;

drop policy if exists "Jeder darf ändern" on public.bed_plans;
drop policy if exists "Jeder darf lesen" on public.bed_plans;
create policy "Jeder darf lesen" on public.bed_plans
  for select to anon, authenticated using (true);

drop policy if exists "Eigener Eintrag" on public.garden_editors;
create policy "Eigener Eintrag" on public.garden_editors
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Nur Gärtner ändern" on public.bed_plans;
create policy "Nur Gärtner ändern" on public.bed_plans
  for all to authenticated
  using (exists (select 1 from public.garden_editors where user_id = (select auth.uid())))
  with check (exists (select 1 from public.garden_editors where user_id = (select auth.uid())));

-- Der zuerst angelegte Benutzer darf ändern
do $$
begin
  if not exists (select 1 from public.garden_editors) then
    insert into public.garden_editors select id from auth.users order by created_at limit 1;
    if not found then
      raise exception 'Bitte zuerst unter Authentication > Users einen Benutzer anlegen.';
    end if;
  end if;
end $$;
