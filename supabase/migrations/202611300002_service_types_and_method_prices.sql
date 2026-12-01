-- Seção 11: Duração por unidade, especialidades por unidade, tipos de atendimento em Configurações
-- e valores diferenciados por modalidade de pagamento no Financeiro

alter table public.professional_units
  add column if not exists default_duration_minutes integer
  check (default_duration_minutes is null or (default_duration_minutes between 10 and 240));

alter table public.professional_specialties
  add column if not exists unit_ids jsonb;

alter table public.professional_specialties
  add column if not exists unit_durations jsonb not null default '{}'::jsonb;

alter table public.services
  add column if not exists unit_id uuid references public.units(id) on delete set null;

alter table public.services
  add column if not exists professional_id uuid references public.professionals(id) on delete set null;

alter table public.services
  add column if not exists billing_origin text not null default 'particular_single';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.services'::regclass
      and conname = 'services_billing_origin_check'
  ) then
    alter table public.services
      add constraint services_billing_origin_check
      check (billing_origin in ('particular_single', 'particular_package', 'insurance'));
  end if;
end $$;

alter table public.services
  add column if not exists package_sessions_count integer not null default 1
  check (package_sessions_count >= 1 and package_sessions_count <= 200);

do $$
begin
  if to_regclass('public.financial_price_items') is not null then
    alter table public.financial_price_items
      add column if not exists method_prices_cents jsonb not null default '{}'::jsonb;

    drop policy if exists "Finance catalog managers can manage price items" on public.financial_price_items;
    create policy "Finance catalog managers can manage price items"
      on public.financial_price_items for all
      using (public.can_manage_finance(organization_id))
      with check (public.can_manage_finance(organization_id));
  end if;
end $$;

notify pgrst, 'reload schema';
