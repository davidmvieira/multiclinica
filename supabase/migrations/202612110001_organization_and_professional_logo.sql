-- Seção 12: Identidade Visual (Logo da Clínica e Logo do Profissional)
alter table public.organizations
  add column if not exists logo_url text;

alter table public.professionals
  add column if not exists logo_url text;

notify pgrst, 'reload schema';
