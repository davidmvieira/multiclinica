-- Seção 12: Identidade Visual (Logo da Clínica e Logo do Profissional)
alter table public.organizations
  add column if not exists logo_url text;

alter table public.professionals
  add column if not exists logo_url text;

drop policy if exists "Org owner can update organization" on public.organizations;
drop policy if exists "Org admins can update organization" on public.organizations;
create policy "Org admins can update organization"
  on public.organizations for update
  using (auth.uid() = owner_user_id or public.is_org_admin(id))
  with check (auth.uid() = owner_user_id or public.is_org_admin(id));

notify pgrst, 'reload schema';
