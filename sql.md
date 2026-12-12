# Scripts SQL do Projeto (Supabase / PostgreSQL)

Execute os scripts abaixo no **SQL Editor** do painel do Supabase (ou via Supabase CLI usando os arquivos em `supabase/migrations/`).

---

## 1. Planos e Assinaturas (`public.plans` e `public.subscriptions`)

Cria a tabela de planos (`Free`, `Inicial`, `Pro` e `On Demand`) com as capacidades de profissionais e pacientes, a tabela de vínculo da assinatura por usuário (`subscriptions`), as políticas de Row Level Security (RLS) e o gatilho automático no cadastro (`auth.users`).

```sql
create extension if not exists pgcrypto;

create table if not exists public.plans (
  slug text primary key,
  name text not null,
  description text not null,
  max_professionals integer,
  max_patients integer,
  is_on_demand boolean not null default false,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.plans (
  slug,
  name,
  description,
  max_professionals,
  max_patients,
  is_on_demand,
  sort_order,
  is_active
)
values
  (
    'free',
    'Free',
    'Para começar no consultório individual com gestão essencial.',
    1,
    5,
    false,
    1,
    true
  ),
  (
    'inicial',
    'Inicial',
    'Para pequenas clínicas em crescimento com equipe reduzida.',
    3,
    15,
    false,
    2,
    true
  ),
  (
    'pro',
    'Pro',
    'Para clínicas estruturadas com maior volume de atendimentos.',
    5,
    50,
    false,
    3,
    true
  ),
  (
    'on_demand',
    'On Demand',
    'Capacidade sob medida acima de 5 profissionais e 50 pacientes.',
    null,
    null,
    true,
    4,
    true
  )
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  max_professionals = excluded.max_professionals,
  max_patients = excluded.max_patients,
  is_on_demand = excluded.is_on_demand,
  sort_order = excluded.sort_order,
  is_active = excluded.is_active;

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null unique,
  plan_slug text references public.plans(slug) not null default 'free',
  account_name text,
  status text not null default 'active' check (status in ('active', 'pending_contact', 'canceled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;

drop policy if exists "Anyone can view active plans" on public.plans;
create policy "Anyone can view active plans"
  on public.plans for select
  using (is_active = true);

drop policy if exists "Users can view their own subscription" on public.subscriptions;
create policy "Users can view their own subscription"
  on public.subscriptions for select
  using (auth.uid() = user_id);

drop policy if exists "Users can create their own subscription" on public.subscriptions;
create policy "Users can create their own subscription"
  on public.subscriptions for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own subscription" on public.subscriptions;
create policy "Users can update their own subscription"
  on public.subscriptions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.set_subscription_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_subscriptions_updated_at on public.subscriptions;
create trigger trg_subscriptions_updated_at
  before update on public.subscriptions
  for each row
  execute function public.set_subscription_updated_at();

create or replace function public.handle_new_user_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_slug text;
  resolved_slug text;
  resolved_status text;
  resolved_name text;
begin
  requested_slug := coalesce(new.raw_user_meta_data->>'plan_slug', 'free');
  resolved_name := nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), '');

  select slug into resolved_slug
  from public.plans
  where slug = requested_slug and is_active = true
  limit 1;

  if resolved_slug is null then
    resolved_slug := 'free';
  end if;

  resolved_status := case
    when resolved_slug = 'on_demand' then 'pending_contact'
    else 'active'
  end;

  insert into public.subscriptions (user_id, plan_slug, account_name, status)
  values (new.id, resolved_slug, resolved_name, resolved_status)
  on conflict (user_id) do nothing;

  return new;
exception
  when others then
    return new;
end;
$$;

drop trigger if exists on_auth_user_created_subscription on auth.users;
create trigger on_auth_user_created_subscription
  after insert on auth.users
  for each row
  execute function public.handle_new_user_subscription();
```

---

## 2. Tarefas iniciais da clínica (`public.todos`)

Tabela utilizada na primeira integração do painel `/dashboard`.

```sql
create table if not exists public.todos (
  id bigint generated by default as identity primary key,
  user_id uuid references auth.users(id) on delete cascade not null default auth.uid(),
  title text not null check (char_length(title) > 0),
  is_complete boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.todos enable row level security;

drop policy if exists "Users can view their own todos" on public.todos;
create policy "Users can view their own todos"
  on public.todos for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own todos" on public.todos;
create policy "Users can insert their own todos"
  on public.todos for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own todos" on public.todos;
create policy "Users can update their own todos"
  on public.todos for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own todos" on public.todos;
create policy "Users can delete their own todos"
  on public.todos for delete
  using (auth.uid() = user_id);
```

---

## 3. Agenda Multiprofissional (`organizations`, `units`, `professionals`, `schedules`, `appointments` e auditoria)

Estrutura multi-tenant completa para o módulo de agenda em `/agenda`, contemplando agendas independentes por profissional, múltiplas especialidades, gestão delegada com permissões granulares, regras de disponibilidade, bloqueios, agendamentos e trilha de auditoria.

> Também disponível em `supabase/migrations/202611250001_create_agenda_multiprofissional.sql`.

```sql
create extension if not exists pgcrypto;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references auth.users(id) on delete cascade,
  name text not null default 'Minha Clínica',
  timezone text not null default 'America/Sao_Paulo',
  created_at timestamptz not null default now()
);

alter table public.organizations add column if not exists owner_user_id uuid references auth.users(id) on delete cascade;
alter table public.organizations add column if not exists name text default 'Minha Clínica';
alter table public.organizations add column if not exists timezone text not null default 'America/Sao_Paulo';
alter table public.organizations add column if not exists created_at timestamptz not null default now();

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'organizations' and column_name = 'owner_id'
  ) then
    execute 'update public.organizations set owner_user_id = owner_id where owner_user_id is null';
  elsif exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'organizations' and column_name = 'user_id'
  ) then
    execute 'update public.organizations set owner_user_id = user_id where owner_user_id is null';
  end if;
end $$;

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  name text not null default 'Unidade Matriz',
  address text,
  timezone text not null default 'America/Sao_Paulo',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.units add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.units add column if not exists name text default 'Unidade Matriz';
alter table public.units add column if not exists address text;
alter table public.units add column if not exists timezone text not null default 'America/Sao_Paulo';
alter table public.units add column if not exists is_active boolean not null default true;
alter table public.units add column if not exists created_at timestamptz not null default now();

create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  unit_id uuid references public.units(id) on delete set null,
  role text not null default 'admin' check (role in ('admin', 'unit_manager', 'reception', 'professional', 'delegated_manager')),
  display_name text,
  email text,
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

alter table public.organization_members add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.organization_members add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.organization_members add column if not exists unit_id uuid references public.units(id) on delete set null;
alter table public.organization_members add column if not exists role text not null default 'admin';
alter table public.organization_members add column if not exists display_name text;
alter table public.organization_members add column if not exists email text;
alter table public.organization_members add column if not exists created_at timestamptz not null default now();

create table if not exists public.specialties (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  name text not null,
  color text not null default '#059669',
  created_at timestamptz not null default now(),
  unique (organization_id, name)
);

alter table public.specialties add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.specialties add column if not exists name text;
alter table public.specialties add column if not exists color text not null default '#059669';
alter table public.specialties add column if not exists created_at timestamptz not null default now();

create table if not exists public.professionals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  unit_id uuid references public.units(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  name text not null default 'Profissional',
  email text,
  color text not null default '#059669',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.professionals add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.professionals add column if not exists unit_id uuid references public.units(id) on delete set null;
alter table public.professionals add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.professionals add column if not exists name text default 'Profissional';
alter table public.professionals add column if not exists email text;
alter table public.professionals add column if not exists color text not null default '#059669';
alter table public.professionals add column if not exists is_active boolean not null default true;
alter table public.professionals add column if not exists created_at timestamptz not null default now();

create table if not exists public.professional_specialties (
  professional_id uuid references public.professionals(id) on delete cascade not null,
  specialty_id uuid references public.specialties(id) on delete cascade not null,
  primary key (professional_id, specialty_id)
);

create table if not exists public.schedules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  unit_id uuid references public.units(id) on delete set null,
  professional_id uuid references public.professionals(id) on delete cascade not null unique,
  name text not null,
  slot_duration_minutes integer not null default 60 check (slot_duration_minutes between 10 and 240),
  min_advance_minutes integer not null default 0 check (min_advance_minutes >= 0),
  allow_overbooking boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.schedules add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.schedules add column if not exists unit_id uuid references public.units(id) on delete set null;
alter table public.schedules add column if not exists professional_id uuid references public.professionals(id) on delete cascade;
alter table public.schedules add column if not exists name text;
alter table public.schedules add column if not exists slot_duration_minutes integer not null default 60;
alter table public.schedules add column if not exists min_advance_minutes integer not null default 0;
alter table public.schedules add column if not exists allow_overbooking boolean not null default false;
alter table public.schedules add column if not exists is_active boolean not null default true;
alter table public.schedules add column if not exists created_at timestamptz not null default now();

create table if not exists public.schedule_managers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  schedule_id uuid references public.schedules(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade,
  manager_name text not null,
  manager_email text not null,
  role text not null default 'delegated_manager' check (role in ('admin', 'unit_manager', 'reception', 'professional', 'delegated_manager')),
  can_view boolean not null default true,
  can_manage_appointments boolean not null default true,
  can_manage_availability boolean not null default false,
  can_manage_blocks boolean not null default false,
  created_at timestamptz not null default now(),
  unique (schedule_id, manager_email)
);

alter table public.schedule_managers add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.schedule_managers add column if not exists schedule_id uuid references public.schedules(id) on delete cascade;
alter table public.schedule_managers add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.schedule_managers add column if not exists manager_name text;
alter table public.schedule_managers add column if not exists manager_email text;
alter table public.schedule_managers add column if not exists role text not null default 'delegated_manager';
alter table public.schedule_managers add column if not exists can_view boolean not null default true;
alter table public.schedule_managers add column if not exists can_manage_appointments boolean not null default true;
alter table public.schedule_managers add column if not exists can_manage_availability boolean not null default false;
alter table public.schedule_managers add column if not exists can_manage_blocks boolean not null default false;
alter table public.schedule_managers add column if not exists created_at timestamptz not null default now();
create unique index if not exists uq_schedule_managers_schedule_email on public.schedule_managers (schedule_id, manager_email);

create table if not exists public.availability_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  schedule_id uuid references public.schedules(id) on delete cascade not null,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null,
  break_start time,
  break_end time,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (schedule_id, day_of_week)
);

alter table public.availability_rules add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.availability_rules add column if not exists schedule_id uuid references public.schedules(id) on delete cascade;
alter table public.availability_rules add column if not exists day_of_week smallint;
alter table public.availability_rules add column if not exists start_time time;
alter table public.availability_rules add column if not exists end_time time;
alter table public.availability_rules add column if not exists break_start time;
alter table public.availability_rules add column if not exists break_end time;
alter table public.availability_rules add column if not exists is_active boolean not null default true;
alter table public.availability_rules add column if not exists created_at timestamptz not null default now();
create unique index if not exists uq_availability_rules_schedule_day on public.availability_rules (schedule_id, day_of_week);

create table if not exists public.schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  unit_id uuid references public.units(id) on delete set null,
  schedule_id uuid references public.schedules(id) on delete cascade,
  title text not null,
  reason text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_recurring boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

alter table public.schedule_blocks add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.schedule_blocks add column if not exists unit_id uuid references public.units(id) on delete set null;
alter table public.schedule_blocks add column if not exists schedule_id uuid references public.schedules(id) on delete cascade;
alter table public.schedule_blocks add column if not exists title text;
alter table public.schedule_blocks add column if not exists reason text;
alter table public.schedule_blocks add column if not exists starts_at timestamptz;
alter table public.schedule_blocks add column if not exists ends_at timestamptz;
alter table public.schedule_blocks add column if not exists is_recurring boolean not null default false;
alter table public.schedule_blocks add column if not exists created_by uuid references auth.users(id) on delete set null;
alter table public.schedule_blocks add column if not exists created_at timestamptz not null default now();

create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  name text not null default 'Paciente',
  phone text,
  email text,
  created_at timestamptz not null default now()
);

alter table public.patients add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.patients add column if not exists name text default 'Paciente';
alter table public.patients add column if not exists phone text;
alter table public.patients add column if not exists email text;
alter table public.patients add column if not exists created_at timestamptz not null default now();

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'patients' and column_name = 'full_name'
  ) then
    execute 'update public.patients set name = full_name where (name is null or name = ''Paciente'') and full_name is not null';
    execute $fn$
      create or replace function public.sync_patients_name_fields()
      returns trigger
      language plpgsql
      as $trg$
      begin
        new.name := coalesce(nullif(trim(new.name), ''), new.full_name, 'Paciente');
        new.full_name := coalesce(nullif(trim(new.full_name), ''), new.name);
        return new;
      end;
      $trg$;
    $fn$;
    execute 'drop trigger if exists trg_sync_patients_name on public.patients';
    execute 'create trigger trg_sync_patients_name before insert or update on public.patients for each row execute function public.sync_patients_name_fields()';
  end if;
end $$;

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  specialty_id uuid references public.specialties(id) on delete set null,
  name text not null,
  duration_minutes integer not null default 60 check (duration_minutes between 10 and 240),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.services add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.services add column if not exists specialty_id uuid references public.specialties(id) on delete set null;
alter table public.services add column if not exists name text;
alter table public.services add column if not exists duration_minutes integer not null default 60;
alter table public.services add column if not exists is_active boolean not null default true;
alter table public.services add column if not exists created_at timestamptz not null default now();

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  unit_id uuid references public.units(id) on delete set null,
  schedule_id uuid references public.schedules(id) on delete cascade,
  professional_id uuid references public.professionals(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete restrict,
  service_id uuid references public.services(id) on delete set null,
  specialty_id uuid references public.specialties(id) on delete set null,
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'pending' check (
    status in (
      'pending',
      'awaiting_confirmation',
      'confirmed',
      'awaiting_service',
      'in_service',
      'completed',
      'canceled',
      'no_show'
    )
  ),
  is_fit_in boolean not null default false,
  recurrence_group_id uuid,
  notes_admin text,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.appointments add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.appointments add column if not exists unit_id uuid references public.units(id) on delete set null;
alter table public.appointments add column if not exists schedule_id uuid references public.schedules(id) on delete cascade;
alter table public.appointments add column if not exists professional_id uuid references public.professionals(id) on delete cascade;
alter table public.appointments add column if not exists patient_id uuid references public.patients(id) on delete restrict;
alter table public.appointments add column if not exists service_id uuid references public.services(id) on delete set null;
alter table public.appointments add column if not exists specialty_id uuid references public.specialties(id) on delete set null;
alter table public.appointments add column if not exists starts_at timestamptz;
alter table public.appointments add column if not exists ends_at timestamptz;
alter table public.appointments add column if not exists status text not null default 'pending';
alter table public.appointments add column if not exists is_fit_in boolean not null default false;
alter table public.appointments add column if not exists recurrence_group_id uuid;
alter table public.appointments add column if not exists notes_admin text;
alter table public.appointments add column if not exists created_by uuid references auth.users(id) on delete set null;
alter table public.appointments add column if not exists updated_by uuid references auth.users(id) on delete set null;
alter table public.appointments add column if not exists created_at timestamptz not null default now();
alter table public.appointments add column if not exists updated_at timestamptz not null default now();

create table if not exists public.appointment_audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  appointment_id uuid references public.appointments(id) on delete set null,
  schedule_id uuid references public.schedules(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text,
  action text not null,
  previous_values jsonb,
  new_values jsonb,
  created_at timestamptz not null default now()
);

alter table public.appointment_audit_logs add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.appointment_audit_logs add column if not exists appointment_id uuid references public.appointments(id) on delete set null;
alter table public.appointment_audit_logs add column if not exists schedule_id uuid references public.schedules(id) on delete set null;
alter table public.appointment_audit_logs add column if not exists actor_user_id uuid references auth.users(id) on delete set null;
alter table public.appointment_audit_logs add column if not exists actor_email text;
alter table public.appointment_audit_logs add column if not exists action text;
alter table public.appointment_audit_logs add column if not exists previous_values jsonb;
alter table public.appointment_audit_logs add column if not exists new_values jsonb;
alter table public.appointment_audit_logs add column if not exists created_at timestamptz not null default now();

create index if not exists idx_appointments_org_starts on public.appointments (organization_id, starts_at);
create index if not exists idx_appointments_schedule_starts on public.appointments (schedule_id, starts_at);
create index if not exists idx_schedule_blocks_org_starts on public.schedule_blocks (organization_id, starts_at);
create index if not exists idx_audit_logs_org_created on public.appointment_audit_logs (organization_id, created_at desc);

create or replace function public.is_org_member(target_org_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organizations o where o.id = target_org_id and o.owner_user_id = auth.uid())
  or exists (select 1 from public.organization_members m where m.organization_id = target_org_id and m.user_id = auth.uid());
$$;

create or replace function public.is_org_admin(target_org_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organizations o where o.id = target_org_id and o.owner_user_id = auth.uid())
  or exists (select 1 from public.organization_members m where m.organization_id = target_org_id and m.user_id = auth.uid() and m.role in ('admin', 'unit_manager'));
$$;

create or replace function public.can_operate_schedule(target_schedule_id uuid, permission_type text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.schedules s join public.organizations o on o.id = s.organization_id
    where s.id = target_schedule_id and o.owner_user_id = auth.uid()
  )
  or exists (
    select 1 from public.schedules s join public.organization_members m on m.organization_id = s.organization_id
    where s.id = target_schedule_id and m.user_id = auth.uid()
      and (m.role = 'admin' or (m.role = 'unit_manager' and (m.unit_id is null or m.unit_id = s.unit_id)))
  )
  or exists (
    select 1 from public.schedules s join public.professionals p on p.id = s.professional_id
    where s.id = target_schedule_id and p.user_id = auth.uid()
      and permission_type in ('view', 'appointments', 'availability', 'blocks')
  )
  or exists (
    select 1 from public.schedule_managers sm
    where sm.schedule_id = target_schedule_id
      and (sm.user_id = auth.uid() or lower(sm.manager_email) = lower(coalesce(auth.jwt()->>'email', '')))
      and (
        (permission_type = 'view' and sm.can_view)
        or (permission_type = 'appointments' and sm.can_manage_appointments)
        or (permission_type = 'availability' and sm.can_manage_availability)
        or (permission_type = 'blocks' and sm.can_manage_blocks)
      )
  );
$$;

alter table public.organizations enable row level security;
alter table public.units enable row level security;
alter table public.organization_members enable row level security;
alter table public.specialties enable row level security;
alter table public.professionals enable row level security;
alter table public.professional_specialties enable row level security;
alter table public.schedules enable row level security;
alter table public.schedule_managers enable row level security;
alter table public.availability_rules enable row level security;
alter table public.schedule_blocks enable row level security;
alter table public.patients enable row level security;
alter table public.services enable row level security;
alter table public.appointments enable row level security;
alter table public.appointment_audit_logs enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'organizations',
        'units',
        'organization_members',
        'specialties',
        'professionals',
        'professional_specialties',
        'schedules',
        'schedule_managers',
        'availability_rules',
        'schedule_blocks',
        'patients',
        'services',
        'appointments',
        'appointment_audit_logs'
      )
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

drop policy if exists "Org members can select organization" on public.organizations;
create policy "Org members can select organization" on public.organizations for select using (auth.uid() = owner_user_id or public.is_org_member(id));
drop policy if exists "Users can create own organization" on public.organizations;
create policy "Users can create own organization" on public.organizations for insert with check (auth.uid() = owner_user_id);
drop policy if exists "Org owner can update organization" on public.organizations;
create policy "Org owner can update organization" on public.organizations for update using (auth.uid() = owner_user_id);

drop policy if exists "Org members can select members" on public.organization_members;
create policy "Org members can select members" on public.organization_members for select using (public.is_org_member(organization_id));
drop policy if exists "Org admins can manage members" on public.organization_members;
create policy "Org admins can manage members" on public.organization_members for all using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));

drop policy if exists "Org members can view units" on public.units;
create policy "Org members can view units" on public.units for select using (public.is_org_member(organization_id));
drop policy if exists "Org admins can manage units" on public.units;
create policy "Org admins can manage units" on public.units for all using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));

drop policy if exists "Org members can view specialties" on public.specialties;
create policy "Org members can view specialties" on public.specialties for select using (public.is_org_member(organization_id));
drop policy if exists "Org admins can manage specialties" on public.specialties;
create policy "Org admins can manage specialties" on public.specialties for all using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));

drop policy if exists "Org members can view services" on public.services;
create policy "Org members can view services" on public.services for select using (public.is_org_member(organization_id));
drop policy if exists "Org admins can manage services" on public.services;
create policy "Org admins can manage services" on public.services for all using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));

drop policy if exists "Org members can view patients" on public.patients;
create policy "Org members can view patients" on public.patients for select using (public.is_org_member(organization_id));
drop policy if exists "Org members can manage patients" on public.patients;
create policy "Org members can manage patients" on public.patients for all using (public.is_org_member(organization_id)) with check (public.is_org_member(organization_id));

drop policy if exists "Org members can view professionals" on public.professionals;
create policy "Org members can view professionals" on public.professionals for select using (public.is_org_member(organization_id));
drop policy if exists "Org admins can manage professionals" on public.professionals;
create policy "Org admins can manage professionals" on public.professionals for all using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));

drop policy if exists "Org members can view professional specialties" on public.professional_specialties;
create policy "Org members can view professional specialties" on public.professional_specialties for select using (exists (select 1 from public.professionals p where p.id = professional_id and public.is_org_member(p.organization_id)));
drop policy if exists "Org admins can manage professional specialties" on public.professional_specialties;
create policy "Org admins can manage professional specialties" on public.professional_specialties for all using (exists (select 1 from public.professionals p where p.id = professional_id and public.is_org_admin(p.organization_id))) with check (exists (select 1 from public.professionals p where p.id = professional_id and public.is_org_admin(p.organization_id)));

drop policy if exists "Authorized users can view schedules" on public.schedules;
create policy "Authorized users can view schedules" on public.schedules for select using (public.can_operate_schedule(id, 'view'));
drop policy if exists "Org admins can manage schedules" on public.schedules;
create policy "Org admins can manage schedules" on public.schedules for all using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));

drop policy if exists "Authorized users can view schedule managers" on public.schedule_managers;
create policy "Authorized users can view schedule managers" on public.schedule_managers for select using (public.can_operate_schedule(schedule_id, 'view'));
drop policy if exists "Org admins can manage schedule managers" on public.schedule_managers;
create policy "Org admins can manage schedule managers" on public.schedule_managers for all using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));

drop policy if exists "Authorized users can view availability" on public.availability_rules;
create policy "Authorized users can view availability" on public.availability_rules for select using (public.can_operate_schedule(schedule_id, 'view'));
drop policy if exists "Authorized users can manage availability" on public.availability_rules;
create policy "Authorized users can manage availability" on public.availability_rules for all using (public.can_operate_schedule(schedule_id, 'availability')) with check (public.can_operate_schedule(schedule_id, 'availability'));

drop policy if exists "Org members can view blocks" on public.schedule_blocks;
create policy "Org members can view blocks" on public.schedule_blocks for select using ((schedule_id is null and public.is_org_member(organization_id)) or (schedule_id is not null and public.can_operate_schedule(schedule_id, 'view')));
drop policy if exists "Authorized users can manage blocks" on public.schedule_blocks;
create policy "Authorized users can manage blocks" on public.schedule_blocks for all using ((schedule_id is null and public.is_org_admin(organization_id)) or (schedule_id is not null and public.can_operate_schedule(schedule_id, 'blocks'))) with check ((schedule_id is null and public.is_org_admin(organization_id)) or (schedule_id is not null and public.can_operate_schedule(schedule_id, 'blocks')));

drop policy if exists "Authorized users can view appointments" on public.appointments;
create policy "Authorized users can view appointments" on public.appointments for select using (public.can_operate_schedule(schedule_id, 'view'));
drop policy if exists "Authorized users can insert appointments" on public.appointments;
create policy "Authorized users can insert appointments" on public.appointments for insert with check (public.can_operate_schedule(schedule_id, 'appointments'));
drop policy if exists "Authorized users can update appointments" on public.appointments;
create policy "Authorized users can update appointments" on public.appointments for update using (public.can_operate_schedule(schedule_id, 'appointments')) with check (public.can_operate_schedule(schedule_id, 'appointments'));

drop policy if exists "Authorized users can view audit logs" on public.appointment_audit_logs;
create policy "Authorized users can view audit logs" on public.appointment_audit_logs for select using (public.is_org_admin(organization_id) or (schedule_id is not null and public.can_operate_schedule(schedule_id, 'view')));
drop policy if exists "Org members can insert audit logs" on public.appointment_audit_logs;
create policy "Org members can insert audit logs" on public.appointment_audit_logs for insert with check (public.is_org_member(organization_id));

notify pgrst, 'reload schema';
```

---

## 4. Massa completa de dados para teste (`/dashboard` e `/agenda`)

Cria um cadastro completo vinculado ao usuário autenticado em `auth.users` (plano `pro`, clínica, 2 unidades, 4 especialidades, 4 serviços, 4 profissionais com agendas independentes, jornada semanal seg–sex, gestor delegado, 6 pacientes, bloqueio recorrente `Clínica fechada` 12:00–13:00, bloqueio pontual e agendamentos distribuídos na semana atual).

> Execute após rodar as seções **1, 2 e 3**. Caso utilize outro e-mail de login, altere `v_target_email` na primeira linha do bloco `do $$`.

```sql
do $$
declare
  v_target_email text := 'manguera.david@gmail.com';
  v_user_id uuid;
  v_user_email text;
  v_org_id uuid;
  v_unit_matriz uuid;
  v_unit_jardins uuid;

  v_spec_fisio uuid;
  v_spec_nutri uuid;
  v_spec_estetica uuid;
  v_spec_psico uuid;

  v_svc_fisio uuid;
  v_svc_nutri uuid;
  v_svc_estetica uuid;
  v_svc_psico uuid;

  v_prof_camila uuid;
  v_prof_bruno uuid;
  v_prof_leticia uuid;
  v_prof_thiago uuid;

  v_sched_camila uuid;
  v_sched_bruno uuid;
  v_sched_leticia uuid;
  v_sched_thiago uuid;

  v_pat_sofia uuid;
  v_pat_ricardo uuid;
  v_pat_maria uuid;
  v_pat_pedro uuid;
  v_pat_beatriz uuid;
  v_pat_gabriel uuid;

  v_appt_id uuid;
  v_monday date;
  v_day integer;
begin
  -- 1. Localizar usuário em auth.users
  select id, email
    into v_user_id, v_user_email
  from auth.users
  where lower(email) = lower(v_target_email)
  limit 1;

  if v_user_id is null then
    select id, email
      into v_user_id, v_user_email
    from auth.users
    order by created_at asc
    limit 1;
  end if;

  if v_user_id is null then
    raise exception 'Nenhum usuário encontrado em auth.users. Crie uma conta em /login antes de executar o seed.';
  end if;

  -- Compatibilidade com tabela public.patients legada que possua full_name NOT NULL
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'patients' and column_name = 'full_name'
  ) then
    execute 'update public.patients set name = full_name where (name is null or name = ''Paciente'') and full_name is not null';
    execute $fn$
      create or replace function public.sync_patients_name_fields()
      returns trigger
      language plpgsql
      as $trg$
      begin
        new.name := coalesce(nullif(trim(new.name), ''), new.full_name, 'Paciente');
        new.full_name := coalesce(nullif(trim(new.full_name), ''), new.name);
        return new;
      end;
      $trg$;
    $fn$;
    execute 'drop trigger if exists trg_sync_patients_name on public.patients';
    execute 'create trigger trg_sync_patients_name before insert or update on public.patients for each row execute function public.sync_patients_name_fields()';
  end if;

  -- 2. Garantir assinatura no plano Pro (até 5 profissionais e 50 pacientes) para testar múltiplas agendas
  if exists (select 1 from public.plans where slug = 'pro') then
    insert into public.subscriptions (user_id, plan_slug, account_name, status)
    values (v_user_id, 'pro', 'Clínica Iatris Multiprofissional', 'active')
    on conflict (user_id) do update
      set plan_slug = 'pro',
          status = 'active',
          updated_at = now();
  end if;

  -- 3. Criar ou reutilizar organização do usuário
  select id into v_org_id
  from public.organizations
  where owner_user_id = v_user_id
  order by created_at asc
  limit 1;

  if v_org_id is null then
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'organizations' and column_name = 'slug'
    ) then
      execute 'insert into public.organizations (owner_user_id, name, slug, timezone) values ($1, $2, $3, $4) returning id'
        into v_org_id
        using v_user_id, 'Clínica Iatris Multiprofissional', 'clinica-iatris-' || left(v_user_id::text, 8), 'America/Sao_Paulo';
    else
      insert into public.organizations (owner_user_id, name, timezone)
      values (v_user_id, 'Clínica Iatris Multiprofissional', 'America/Sao_Paulo')
      returning id into v_org_id;
    end if;
  end if;

  -- 4. Unidades
  select id into v_unit_matriz
  from public.units
  where organization_id = v_org_id and name = 'Unidade Matriz'
  limit 1;

  if v_unit_matriz is null then
    insert into public.units (organization_id, name, address, timezone, is_active)
    values (v_org_id, 'Unidade Matriz', 'Av. Paulista, 1200 — Bela Vista', 'America/Sao_Paulo', true)
    returning id into v_unit_matriz;
  end if;

  select id into v_unit_jardins
  from public.units
  where organization_id = v_org_id and name = 'Unidade Jardins'
  limit 1;

  if v_unit_jardins is null then
    insert into public.units (organization_id, name, address, timezone, is_active)
    values (v_org_id, 'Unidade Jardins', 'Rua Oscar Freire, 450 — Jardins', 'America/Sao_Paulo', true)
    returning id into v_unit_jardins;
  end if;

  -- 5. Vincular usuário como administrador da organização
  insert into public.organization_members (organization_id, user_id, unit_id, role, display_name, email)
  values (v_org_id, v_user_id, v_unit_matriz, 'admin', 'Administrador da Clínica', v_user_email)
  on conflict (organization_id, user_id) do update
    set role = 'admin',
        unit_id = excluded.unit_id,
        email = excluded.email;

  -- 6. Especialidades
  insert into public.specialties (organization_id, name, color)
  values (v_org_id, 'Fisioterapia', '#059669')
  on conflict (organization_id, name) do update set color = excluded.color
  returning id into v_spec_fisio;

  insert into public.specialties (organization_id, name, color)
  values (v_org_id, 'Nutrição', '#0284C7')
  on conflict (organization_id, name) do update set color = excluded.color
  returning id into v_spec_nutri;

  insert into public.specialties (organization_id, name, color)
  values (v_org_id, 'Estética', '#D97706')
  on conflict (organization_id, name) do update set color = excluded.color
  returning id into v_spec_estetica;

  insert into public.specialties (organization_id, name, color)
  values (v_org_id, 'Psicologia', '#7C3AED')
  on conflict (organization_id, name) do update set color = excluded.color
  returning id into v_spec_psico;

  -- 7. Serviços / Procedimentos
  if not exists (select 1 from public.services where organization_id = v_org_id) then
    insert into public.services (organization_id, specialty_id, name, duration_minutes, is_active)
    values (v_org_id, v_spec_fisio, 'Sessão de Fisioterapia', 60, true)
    returning id into v_svc_fisio;

    insert into public.services (organization_id, specialty_id, name, duration_minutes, is_active)
    values (v_org_id, v_spec_nutri, 'Consulta Nutricional', 60, true)
    returning id into v_svc_nutri;

    insert into public.services (organization_id, specialty_id, name, duration_minutes, is_active)
    values (v_org_id, v_spec_estetica, 'Procedimento Estético', 60, true)
    returning id into v_svc_estetica;

    insert into public.services (organization_id, specialty_id, name, duration_minutes, is_active)
    values (v_org_id, v_spec_psico, 'Sessão de Psicoterapia', 50, true)
    returning id into v_svc_psico;
  else
    select id into v_svc_fisio from public.services where organization_id = v_org_id and specialty_id = v_spec_fisio limit 1;
    select id into v_svc_nutri from public.services where organization_id = v_org_id and specialty_id = v_spec_nutri limit 1;
    select id into v_svc_estetica from public.services where organization_id = v_org_id and specialty_id = v_spec_estetica limit 1;
    select id into v_svc_psico from public.services where organization_id = v_org_id and specialty_id = v_spec_psico limit 1;
  end if;

  -- 8. Profissionais + Agendas Independentes + Disponibilidade + Gestor Delegado (se ainda não existirem)
  if not exists (select 1 from public.professionals where organization_id = v_org_id) then
    insert into public.professionals (organization_id, unit_id, user_id, name, email, color, is_active)
    values (v_org_id, v_unit_matriz, v_user_id, 'Dra. Camila Mendes', v_user_email, '#059669', true)
    returning id into v_prof_camila;

    insert into public.professionals (organization_id, unit_id, user_id, name, email, color, is_active)
    values (v_org_id, v_unit_matriz, null, 'Dr. Bruno Cardoso', 'bruno.nutri@clinica.local', '#0284C7', true)
    returning id into v_prof_bruno;

    insert into public.professionals (organization_id, unit_id, user_id, name, email, color, is_active)
    values (v_org_id, v_unit_jardins, null, 'Dra. Letícia Souza', 'leticia.estetica@clinica.local', '#D97706', true)
    returning id into v_prof_leticia;

    insert into public.professionals (organization_id, unit_id, user_id, name, email, color, is_active)
    values (v_org_id, v_unit_matriz, null, 'Dr. Thiago Barbosa', 'thiago.psico@clinica.local', '#7C3AED', true)
    returning id into v_prof_thiago;

    -- Vínculo profissional <-> especialidades (Dra. Camila atua em 2 especialidades)
    insert into public.professional_specialties (professional_id, specialty_id)
    values
      (v_prof_camila, v_spec_fisio),
      (v_prof_camila, v_spec_estetica),
      (v_prof_bruno, v_spec_nutri),
      (v_prof_leticia, v_spec_estetica),
      (v_prof_thiago, v_spec_psico)
    on conflict do nothing;

    -- Agendas independentes
    insert into public.schedules (organization_id, unit_id, professional_id, name, slot_duration_minutes, is_active)
    values (v_org_id, v_unit_matriz, v_prof_camila, 'Agenda — Dra. Camila Mendes', 60, true)
    returning id into v_sched_camila;

    insert into public.schedules (organization_id, unit_id, professional_id, name, slot_duration_minutes, is_active)
    values (v_org_id, v_unit_matriz, v_prof_bruno, 'Agenda — Dr. Bruno Cardoso', 60, true)
    returning id into v_sched_bruno;

    insert into public.schedules (organization_id, unit_id, professional_id, name, slot_duration_minutes, is_active)
    values (v_org_id, v_unit_jardins, v_prof_leticia, 'Agenda — Dra. Letícia Souza', 60, true)
    returning id into v_sched_leticia;

    insert into public.schedules (organization_id, unit_id, professional_id, name, slot_duration_minutes, is_active)
    values (v_org_id, v_unit_matriz, v_prof_thiago, 'Agenda — Dr. Thiago Barbosa', 50, true)
    returning id into v_sched_thiago;

    -- Disponibilidade semanal (segunda a sexta 08:00-18:00 com intervalo 12:00-13:00)
    for v_day in 1..5 loop
      insert into public.availability_rules (organization_id, schedule_id, day_of_week, start_time, end_time, break_start, break_end, is_active)
      values
        (v_org_id, v_sched_camila,  v_day, '08:00', '18:00', '12:00', '13:00', true),
        (v_org_id, v_sched_bruno,   v_day, '08:00', '18:00', '12:00', '13:00', true),
        (v_org_id, v_sched_leticia, v_day, '09:00', '18:00', '12:00', '13:00', true),
        (v_org_id, v_sched_thiago,  v_day, '08:00', '17:00', '12:00', '13:00', true)
      on conflict (schedule_id, day_of_week) do nothing;
    end loop;

    -- Gestão compartilhada (Recepção com permissão de visualizar e agendar)
    insert into public.schedule_managers (
      organization_id, schedule_id, manager_name, manager_email, role,
      can_view, can_manage_appointments, can_manage_availability, can_manage_blocks
    )
    values
      (v_org_id, v_sched_camila, 'Recepção Central', 'recepcao@clinica.local', 'reception', true, true, false, false),
      (v_org_id, v_sched_bruno,  'Recepção Central', 'recepcao@clinica.local', 'reception', true, true, false, false),
      (v_org_id, v_sched_leticia,'Recepção Central', 'recepcao@clinica.local', 'reception', true, true, false, false)
    on conflict (schedule_id, manager_email) do nothing;

    -- 9. Pacientes de teste
    insert into public.patients (organization_id, name, phone, email)
    values (v_org_id, 'Sofia Lima', '(11) 99123-4501', 'sofia.lima@teste.local')
    returning id into v_pat_sofia;

    insert into public.patients (organization_id, name, phone, email)
    values (v_org_id, 'Ricardo Moreira', '(11) 99234-5602', 'ricardo.moreira@teste.local')
    returning id into v_pat_ricardo;

    insert into public.patients (organization_id, name, phone, email)
    values (v_org_id, 'Maria Santos', '(11) 99345-6703', 'maria.santos@teste.local')
    returning id into v_pat_maria;

    insert into public.patients (organization_id, name, phone, email)
    values (v_org_id, 'Pedro Ferreira', '(11) 99456-7804', 'pedro.ferreira@teste.local')
    returning id into v_pat_pedro;

    insert into public.patients (organization_id, name, phone, email)
    values (v_org_id, 'Beatriz Campos', '(11) 99567-8905', 'beatriz.campos@teste.local')
    returning id into v_pat_beatriz;

    insert into public.patients (organization_id, name, phone, email)
    values (v_org_id, 'Gabriel Oliveira', '(11) 99678-9006', 'gabriel.oliveira@teste.local')
    returning id into v_pat_gabriel;

    -- 10. Bloqueios (Clínica fechada recorrente 12:00-13:00 + Reunião clínica na quarta)
    v_monday := date_trunc('week', (now() at time zone 'America/Sao_Paulo'))::date;

    insert into public.schedule_blocks (
      organization_id, unit_id, schedule_id, title, reason, starts_at, ends_at, is_recurring, created_by
    )
    values (
      v_org_id,
      v_unit_matriz,
      null,
      'Clínica fechada',
      'Intervalo de almoço',
      ((v_monday + time '12:00') at time zone 'America/Sao_Paulo'),
      ((v_monday + time '13:00') at time zone 'America/Sao_Paulo'),
      true,
      v_user_id
    );

    insert into public.schedule_blocks (
      organization_id, unit_id, schedule_id, title, reason, starts_at, ends_at, is_recurring, created_by
    )
    values (
      v_org_id,
      v_unit_matriz,
      v_sched_bruno,
      'Reunião clínica',
      'Alinhamento multidisciplinar',
      (((v_monday + 2) + time '11:00') at time zone 'America/Sao_Paulo'),
      (((v_monday + 2) + time '12:00') at time zone 'America/Sao_Paulo'),
      false,
      v_user_id
    );

    -- 11. Agendamentos distribuídos na semana atual (segunda a sexta)
    insert into public.appointments (
      organization_id, unit_id, schedule_id, professional_id, patient_id, service_id, specialty_id,
      starts_at, ends_at, status, is_fit_in, notes_admin, created_by, updated_by
    )
    values
      -- Segunda-feira
      (v_org_id, v_unit_matriz,  v_sched_camila,  v_prof_camila,  v_pat_sofia,   v_svc_fisio,    v_spec_fisio,
       ((v_monday + time '08:00') at time zone 'America/Sao_Paulo'),
       ((v_monday + time '09:00') at time zone 'America/Sao_Paulo'),
       'confirmed', false, 'Primeira sessão da semana', v_user_id, v_user_id),
      (v_org_id, v_unit_matriz,  v_sched_bruno,   v_prof_bruno,   v_pat_ricardo, v_svc_nutri,    v_spec_nutri,
       ((v_monday + time '08:00') at time zone 'America/Sao_Paulo'),
       ((v_monday + time '09:00') at time zone 'America/Sao_Paulo'),
       'awaiting_confirmation', false, null, v_user_id, v_user_id),
      (v_org_id, v_unit_jardins, v_sched_leticia, v_prof_leticia, v_pat_maria,   v_svc_estetica, v_spec_estetica,
       ((v_monday + time '10:00') at time zone 'America/Sao_Paulo'),
       ((v_monday + time '11:00') at time zone 'America/Sao_Paulo'),
       'confirmed', false, null, v_user_id, v_user_id),
      (v_org_id, v_unit_matriz,  v_sched_thiago,  v_prof_thiago,  v_pat_pedro,   v_svc_psico,    v_spec_psico,
       ((v_monday + time '14:00') at time zone 'America/Sao_Paulo'),
       ((v_monday + time '14:50') at time zone 'America/Sao_Paulo'),
       'pending', false, 'Confirmar recepção 15 min antes', v_user_id, v_user_id),

      -- Terça-feira
      (v_org_id, v_unit_matriz,  v_sched_camila,  v_prof_camila,  v_pat_beatriz, v_svc_fisio,    v_spec_fisio,
       (((v_monday + 1) + time '09:00') at time zone 'America/Sao_Paulo'),
       (((v_monday + 1) + time '10:00') at time zone 'America/Sao_Paulo'),
       'completed', false, null, v_user_id, v_user_id),
      (v_org_id, v_unit_matriz,  v_sched_bruno,   v_prof_bruno,   v_pat_gabriel, v_svc_nutri,    v_spec_nutri,
       (((v_monday + 1) + time '09:00') at time zone 'America/Sao_Paulo'),
       (((v_monday + 1) + time '10:00') at time zone 'America/Sao_Paulo'),
       'in_service', false, null, v_user_id, v_user_id),
      (v_org_id, v_unit_matriz,  v_sched_thiago,  v_prof_thiago,  v_pat_sofia,   v_svc_psico,    v_spec_psico,
       (((v_monday + 1) + time '15:00') at time zone 'America/Sao_Paulo'),
       (((v_monday + 1) + time '15:50') at time zone 'America/Sao_Paulo'),
       'awaiting_service', false, null, v_user_id, v_user_id),

      -- Quarta-feira
      (v_org_id, v_unit_matriz,  v_sched_camila,  v_prof_camila,  v_pat_maria,   v_svc_fisio,    v_spec_fisio,
       (((v_monday + 2) + time '10:00') at time zone 'America/Sao_Paulo'),
       (((v_monday + 2) + time '11:00') at time zone 'America/Sao_Paulo'),
       'confirmed', false, null, v_user_id, v_user_id),
      (v_org_id, v_unit_jardins, v_sched_leticia, v_prof_leticia, v_pat_beatriz, v_svc_estetica, v_spec_estetica,
       (((v_monday + 2) + time '14:00') at time zone 'America/Sao_Paulo'),
       (((v_monday + 2) + time '15:00') at time zone 'America/Sao_Paulo'),
       'confirmed', true, 'Encaixe autorizado pela coordenação', v_user_id, v_user_id),

      -- Quinta-feira
      (v_org_id, v_unit_matriz,  v_sched_bruno,   v_prof_bruno,   v_pat_pedro,   v_svc_nutri,    v_spec_nutri,
       (((v_monday + 3) + time '08:00') at time zone 'America/Sao_Paulo'),
       (((v_monday + 3) + time '09:00') at time zone 'America/Sao_Paulo'),
       'confirmed', false, null, v_user_id, v_user_id),
      (v_org_id, v_unit_matriz,  v_sched_camila,  v_prof_camila,  v_pat_ricardo, v_svc_fisio,    v_spec_fisio,
       (((v_monday + 3) + time '16:00') at time zone 'America/Sao_Paulo'),
       (((v_monday + 3) + time '17:00') at time zone 'America/Sao_Paulo'),
       'awaiting_confirmation', false, null, v_user_id, v_user_id),

      -- Sexta-feira
      (v_org_id, v_unit_jardins, v_sched_leticia, v_prof_leticia, v_pat_sofia,   v_svc_estetica, v_spec_estetica,
       (((v_monday + 4) + time '11:00') at time zone 'America/Sao_Paulo'),
       (((v_monday + 4) + time '12:00') at time zone 'America/Sao_Paulo'),
       'confirmed', false, null, v_user_id, v_user_id),
      (v_org_id, v_unit_matriz,  v_sched_thiago,  v_prof_thiago,  v_pat_gabriel, v_svc_psico,    v_spec_psico,
       (((v_monday + 4) + time '14:00') at time zone 'America/Sao_Paulo'),
       (((v_monday + 4) + time '14:50') at time zone 'America/Sao_Paulo'),
       'canceled', false, 'Cancelado com aviso prévio', v_user_id, v_user_id);

    -- 12. Registro inicial de auditoria
    select id into v_appt_id
    from public.appointments
    where organization_id = v_org_id
    order by starts_at asc
    limit 1;

    insert into public.appointment_audit_logs (
      organization_id, appointment_id, schedule_id, actor_user_id, actor_email, action, new_values
    )
    values (
      v_org_id,
      v_appt_id,
      v_sched_camila,
      v_user_id,
      v_user_email,
      'create_appointment',
      jsonb_build_object('source', 'seed_teste', 'status', 'confirmed')
    );
  end if;

  -- 13. Tarefas iniciais de exemplo para o /dashboard
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'todos') then
    if not exists (select 1 from public.todos where user_id = v_user_id) then
      insert into public.todos (user_id, title, is_complete)
      values
        (v_user_id, 'Confirmar retornos de Fisioterapia da semana', false),
        (v_user_id, 'Revisar disponibilidade da Unidade Jardins', false),
        (v_user_id, 'Validar permissões da recepção na agenda', true);
    end if;
  end if;
end $$;
```

---

## 5. Configurações Administrativas (Cadastro de usuários, vínculo automático e campos extras de unidades e profissionais)

Atualiza `organization_members`, `units` e `professionals` para suportar gestão completa em `/configuracoes`, incluindo pré-cadastro/vínculo automático de usuários por e-mail e controle de status ativo/inativo.

> Também disponível em `supabase/migrations/202611250002_admin_settings_users_units.sql`.

```sql
alter table public.organization_members alter column user_id drop not null;
alter table public.organization_members add column if not exists phone text;
alter table public.organization_members add column if not exists is_active boolean not null default true;
alter table public.organization_members add column if not exists invite_status text not null default 'active';
alter table public.organization_members add column if not exists updated_at timestamptz not null default now();

create unique index if not exists uq_org_members_org_email
  on public.organization_members (organization_id, lower(email))
  where email is not null;

alter table public.units add column if not exists phone text;
alter table public.professionals add column if not exists phone text;
alter table public.professionals add column if not exists council_number text;

create or replace function public.is_org_member(target_org_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organizations o
    where o.id = target_org_id and o.owner_user_id = auth.uid()
  )
  or exists (
    select 1 from public.organization_members m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and m.is_active is distinct from false
  );
$$;

create or replace function public.is_org_admin(target_org_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organizations o
    where o.id = target_org_id and o.owner_user_id = auth.uid()
  )
  or exists (
    select 1 from public.organization_members m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and m.is_active is distinct from false
      and m.role in ('admin', 'unit_manager')
  );
$$;

drop policy if exists "Org owner can update organization" on public.organizations;
create policy "Org owner can update organization"
  on public.organizations for update
  using (auth.uid() = owner_user_id or public.is_org_admin(id))
  with check (auth.uid() = owner_user_id or public.is_org_admin(id));

create or replace function public.link_auth_user_to_org_member(
  target_org_id uuid,
  member_email text
)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid;
  v_clean_email text;
begin
  if not public.is_org_admin(target_org_id) then
    raise exception 'Permissão negada para vincular membros nesta clínica.';
  end if;

  v_clean_email := lower(trim(coalesce(member_email, '')));
  if v_clean_email = '' then
    return false;
  end if;

  select id into v_uid
  from auth.users
  where lower(email) = v_clean_email
  limit 1;

  if v_uid is null then
    return false;
  end if;

  update public.organization_members
  set user_id = v_uid,
      invite_status = 'active',
      updated_at = now()
  where organization_id = target_org_id
    and lower(email) = v_clean_email
    and user_id is null;

  update public.professionals
  set user_id = v_uid
  where organization_id = target_org_id
    and lower(email) = v_clean_email
    and user_id is null;

  update public.schedule_managers
  set user_id = v_uid
  where organization_id = target_org_id
    and lower(manager_email) = v_clean_email
    and user_id is null;

  return true;
end;
$$;

create or replace function public.claim_pending_org_memberships()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_email text;
  v_count integer := 0;
begin
  v_uid := auth.uid();
  v_email := lower(trim(coalesce(auth.jwt()->>'email', '')));

  if v_uid is null or v_email = '' then
    return 0;
  end if;

  update public.organization_members
  set user_id = v_uid,
      invite_status = 'active',
      updated_at = now()
  where lower(email) = v_email
    and user_id is null;

  get diagnostics v_count = row_count;

  update public.professionals
  set user_id = v_uid
  where lower(email) = v_email
    and user_id is null;

  update public.schedule_managers
  set user_id = v_uid
  where lower(manager_email) = v_email
    and user_id is null;

  return v_count;
end;
$$;

create or replace function public.handle_link_org_member_on_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
begin
  v_email := lower(trim(coalesce(new.email, '')));
  if v_email = '' then
    return new;
  end if;

  update public.organization_members
  set user_id = new.id,
      invite_status = 'active',
      updated_at = now()
  where lower(email) = v_email
    and user_id is null;

  update public.professionals
  set user_id = new.id
  where lower(email) = v_email
    and user_id is null;

  update public.schedule_managers
  set user_id = new.id
  where lower(manager_email) = v_email
    and user_id is null;

  return new;
exception
  when others then
    return new;
end;
$$;

drop trigger if exists on_auth_user_created_link_members on auth.users;
create trigger on_auth_user_created_link_members
  after insert on auth.users
  for each row
  execute function public.handle_link_org_member_on_signup();

notify pgrst, 'reload schema';
```

---

## 6. Multi-clínica, múltiplas unidades por profissional e atualização direta de senha (sem envio de e-mail)

Permite associar o mesmo profissional a múltiplas clínicas e múltiplas unidades (`professional_units`), confirma contas criadas por administradores sem depender de SMTP e adiciona a função `direct_reset_password_by_email` para atualização direta de senha na tela de login enquanto o envio de e-mail não estiver configurado.

> Também disponível em `supabase/migrations/202611250003_multiclinic_direct_reset.sql`.

```sql
create extension if not exists pgcrypto;

create table if not exists public.professional_units (
  professional_id uuid references public.professionals(id) on delete cascade not null,
  unit_id uuid references public.units(id) on delete cascade not null,
  created_at timestamptz not null default now(),
  primary key (professional_id, unit_id)
);

insert into public.professional_units (professional_id, unit_id)
select p.id, p.unit_id
from public.professionals p
where p.unit_id is not null
on conflict (professional_id, unit_id) do nothing;

alter table public.professional_units enable row level security;

drop policy if exists "Org members can view professional units" on public.professional_units;
create policy "Org members can view professional units"
  on public.professional_units for select
  using (
    exists (
      select 1 from public.professionals p
      where p.id = professional_id and public.is_org_member(p.organization_id)
    )
  );

drop policy if exists "Org admins can manage professional units" on public.professional_units;
create policy "Org admins can manage professional units"
  on public.professional_units for all
  using (
    exists (
      select 1 from public.professionals p
      where p.id = professional_id and public.is_org_admin(p.organization_id)
    )
  )
  with check (
    exists (
      select 1 from public.professionals p
      where p.id = professional_id and public.is_org_admin(p.organization_id)
    )
  );

create or replace function public.claim_pending_org_memberships()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_email text;
  v_count integer := 0;
  v_prof record;
begin
  v_uid := auth.uid();
  v_email := lower(trim(coalesce(auth.jwt()->>'email', '')));

  if v_uid is null or v_email = '' then
    return 0;
  end if;

  update public.organization_members
  set user_id = v_uid,
      invite_status = 'active',
      updated_at = now()
  where lower(email) = v_email
    and user_id is null;

  get diagnostics v_count = row_count;

  for v_prof in
    select distinct on (p.organization_id)
      p.organization_id,
      p.unit_id,
      p.name
    from public.professionals p
    where lower(p.email) = v_email
      and not exists (
        select 1 from public.organization_members m
        where m.organization_id = p.organization_id
          and (m.user_id = v_uid or lower(m.email) = v_email)
      )
  loop
    insert into public.organization_members (
      organization_id, user_id, unit_id, role, display_name, email, is_active, invite_status
    )
    values (
      v_prof.organization_id, v_uid, v_prof.unit_id, 'professional', v_prof.name, v_email, true, 'active'
    )
    on conflict (organization_id, user_id) do nothing;
    v_count := v_count + 1;
  end loop;

  update public.professionals
  set user_id = v_uid
  where lower(email) = v_email
    and user_id is null;

  update public.schedule_managers
  set user_id = v_uid
  where lower(manager_email) = v_email
    and user_id is null;

  return v_count;
end;
$$;

create or replace function public.handle_link_org_member_on_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_prof record;
begin
  v_email := lower(trim(coalesce(new.email, '')));
  if v_email = '' then
    return new;
  end if;

  update public.organization_members
  set user_id = new.id,
      invite_status = 'active',
      updated_at = now()
  where lower(email) = v_email
    and user_id is null;

  for v_prof in
    select distinct on (p.organization_id)
      p.organization_id,
      p.unit_id,
      p.name
    from public.professionals p
    where lower(p.email) = v_email
      and not exists (
        select 1 from public.organization_members m
        where m.organization_id = p.organization_id
          and (m.user_id = new.id or lower(m.email) = v_email)
      )
  loop
    insert into public.organization_members (
      organization_id, user_id, unit_id, role, display_name, email, is_active, invite_status
    )
    values (
      v_prof.organization_id, new.id, v_prof.unit_id, 'professional', v_prof.name, v_email, true, 'active'
    )
    on conflict (organization_id, user_id) do nothing;
  end loop;

  update public.professionals
  set user_id = new.id
  where lower(email) = v_email
    and user_id is null;

  update public.schedule_managers
  set user_id = new.id
  where lower(manager_email) = v_email
    and user_id is null;

  return new;
exception
  when others then
    return new;
end;
$$;

create or replace function public.confirm_org_member_auth_user(
  target_org_id uuid,
  member_email text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_clean_email text;
  v_uid uuid;
begin
  if not public.is_org_admin(target_org_id) then
    raise exception 'Permissão negada.';
  end if;

  v_clean_email := lower(trim(coalesce(member_email, '')));
  if v_clean_email = '' then
    return false;
  end if;

  select id into v_uid
  from auth.users
  where lower(email) = v_clean_email
  limit 1;

  if v_uid is null then
    return false;
  end if;

  update auth.users
  set email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = v_uid;

  perform public.link_auth_user_to_org_member(target_org_id, v_clean_email);
  return true;
end;
$$;

create or replace function public.direct_reset_password_by_email(
  target_email text,
  new_password text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_clean_email text;
  v_uid uuid;
  v_prof record;
begin
  v_clean_email := lower(trim(coalesce(target_email, '')));
  if v_clean_email = '' or char_length(coalesce(new_password, '')) < 6 then
    return false;
  end if;

  select id into v_uid
  from auth.users
  where lower(email) = v_clean_email
  limit 1;

  if v_uid is null then
    return false;
  end if;

  update auth.users
  set encrypted_password = crypt(new_password, gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = v_uid;

  update public.organization_members
  set user_id = v_uid,
      invite_status = 'active',
      updated_at = now()
  where lower(email) = v_clean_email
    and user_id is null;

  for v_prof in
    select distinct on (p.organization_id)
      p.organization_id,
      p.unit_id,
      p.name
    from public.professionals p
    where lower(p.email) = v_clean_email
      and not exists (
        select 1 from public.organization_members m
        where m.organization_id = p.organization_id
          and (m.user_id = v_uid or lower(m.email) = v_clean_email)
      )
  loop
    insert into public.organization_members (
      organization_id, user_id, unit_id, role, display_name, email, is_active, invite_status
    )
    values (
      v_prof.organization_id, v_uid, v_prof.unit_id, 'professional', v_prof.name, v_clean_email, true, 'active'
    )
    on conflict (organization_id, user_id) do nothing;
  end loop;

  update public.professionals
  set user_id = v_uid
  where lower(email) = v_clean_email
    and user_id is null;

  update public.schedule_managers
  set user_id = v_uid
  where lower(manager_email) = v_clean_email
    and user_id is null;

  return true;
end;
$$;

grant execute on function public.claim_pending_org_memberships() to authenticated;
grant execute on function public.confirm_org_member_auth_user(uuid, text) to authenticated;
grant execute on function public.direct_reset_password_by_email(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
```

---

## 7. Gestão Única de Pacientes e Prontuário Longitudinal Imutável (EP02)

Adiciona prevenção de duplicidades por CPF na mesma organização (aceitando pacientes sem CPF com identificador alternativo ou responsável legal), as 6 situações operacionais de atendimento, auditoria imutável de alterações cadastrais (`patient_audit_logs`), prontuário longitudinal categorizado (`medical_records`: Registros Clínicos, Registros Administrativos e Documentos Anexados) com bloqueio de alteração/exclusão de registros clínicos concluídos no banco de dados e notas corretivas rastreáveis (`medical_record_addenda`).

> Também disponível em `supabase/migrations/202611260001_patients_and_medical_records.sql`.

```sql
create extension if not exists pgcrypto;

-- 1. Evolução da tabela public.patients (dados pessoais, contatos, emergência, responsável legal e situação operacional)
alter table public.patients add column if not exists social_name text;
alter table public.patients add column if not exists cpf text;
alter table public.patients add column if not exists cpf_digits text;
alter table public.patients add column if not exists has_no_cpf boolean not null default false;
alter table public.patients add column if not exists alt_identifier_type text;
alter table public.patients add column if not exists alt_identifier_value text;
alter table public.patients add column if not exists birth_date date;
alter table public.patients add column if not exists gender text;
alter table public.patients add column if not exists secondary_phone text;
alter table public.patients add column if not exists address_zip text;
alter table public.patients add column if not exists address_street text;
alter table public.patients add column if not exists address_number text;
alter table public.patients add column if not exists address_complement text;
alter table public.patients add column if not exists address_neighborhood text;
alter table public.patients add column if not exists address_city text;
alter table public.patients add column if not exists address_state text;
alter table public.patients add column if not exists legal_guardian_name text;
alter table public.patients add column if not exists legal_guardian_relationship text;
alter table public.patients add column if not exists legal_guardian_phone text;
alter table public.patients add column if not exists legal_guardian_cpf text;
alter table public.patients add column if not exists emergency_contact_name text;
alter table public.patients add column if not exists emergency_contact_relationship text;
alter table public.patients add column if not exists emergency_contact_phone text;
alter table public.patients add column if not exists status text not null default 'em_avaliacao';
alter table public.patients add column if not exists notes text;
alter table public.patients add column if not exists updated_at timestamptz not null default now();
alter table public.patients add column if not exists updated_by uuid references auth.users(id) on delete set null;

update public.patients
set cpf_digits = nullif(regexp_replace(coalesce(cpf, ''), '\D', '', 'g'), '')
where cpf is not null
  and (cpf_digits is null or cpf_digits = '');

update public.patients
set status = 'em_avaliacao'
where status is null
   or status not in (
     'em_avaliacao',
     'em_tratamento',
     'em_acompanhamento',
     'alta',
     'inativo',
     'desistencia'
   );

do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.patients'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.patients drop constraint if exists %I', c.conname);
  end loop;

  alter table public.patients
    add constraint patients_status_check
    check (status in (
      'em_avaliacao',
      'em_tratamento',
      'em_acompanhamento',
      'alta',
      'inativo',
      'desistencia'
    ));
end $$;

do $$
begin
  if not exists (
    select 1
    from public.patients
    where cpf_digits is not null and cpf_digits <> ''
    group by organization_id, cpf_digits
    having count(*) > 1
  ) then
    execute 'create unique index if not exists uq_patients_org_cpf_digits on public.patients (organization_id, cpf_digits) where cpf_digits is not null and cpf_digits <> ''''';
  end if;
end $$;

create index if not exists idx_patients_org_status on public.patients (organization_id, status);
create index if not exists idx_patients_org_name on public.patients (organization_id, name);

create or replace function public.sync_patients_cpf_and_updated()
returns trigger
language plpgsql
as $$
begin
  if new.cpf is not null and trim(new.cpf) <> '' then
    new.cpf_digits := nullif(regexp_replace(new.cpf, '\D', '', 'g'), '');
  else
    new.cpf := null;
    new.cpf_digits := null;
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_patients_cpf_and_updated on public.patients;
create trigger trg_sync_patients_cpf_and_updated
  before insert or update on public.patients
  for each row execute function public.sync_patients_cpf_and_updated();

-- 2. Auditoria de alterações cadastrais de pacientes
create table if not exists public.patient_audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_name text,
  actor_email text,
  action text not null check (action in ('created', 'updated', 'status_changed')),
  changed_fields jsonb not null default '[]'::jsonb,
  previous_values jsonb,
  new_values jsonb,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_patient_audit_logs_patient
  on public.patient_audit_logs (organization_id, patient_id, created_at desc);

create or replace function public.prevent_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Registros de auditoria são somente leitura e não podem ser modificados ou excluídos.'
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_immutable_patient_audit_logs on public.patient_audit_logs;
create trigger trg_immutable_patient_audit_logs
  before update or delete on public.patient_audit_logs
  for each row execute function public.prevent_audit_mutation();

-- 3. Prontuário Longitudinal Categorizado
create table if not exists public.medical_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  appointment_id uuid references public.appointments(id) on delete set null,
  professional_id uuid references public.professionals(id) on delete set null,
  category text not null check (category in ('clinical', 'administrative', 'document')),
  record_type text not null default 'evolucao',
  title text not null,
  content text not null,
  occurred_at timestamptz not null default now(),
  is_finalized boolean not null default true,
  finalized_at timestamptz,
  finalized_by uuid references auth.users(id) on delete set null,
  author_user_id uuid references auth.users(id) on delete set null,
  author_name text not null,
  author_email text,
  document_url text,
  document_name text,
  document_mime text,
  document_size_bytes integer,
  document_data_url text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_medical_records_patient_occurred
  on public.medical_records (organization_id, patient_id, occurred_at desc, created_at desc);

create or replace function public.enforce_medical_record_immutability()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_finalized or old.category = 'clinical' then
      raise exception 'Registros clínicos e registros concluídos do prontuário são imutáveis e não podem ser excluídos.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.is_finalized then
      raise exception 'Registros concluídos do prontuário não podem ser alterados diretamente. Utilize uma nota corretiva.'
        using errcode = '42501';
    end if;
    new.updated_at := now();
    if new.is_finalized and not old.is_finalized then
      new.finalized_at := coalesce(new.finalized_at, now());
      new.finalized_by := coalesce(new.finalized_by, auth.uid());
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_medical_record_immutability on public.medical_records;
create trigger trg_enforce_medical_record_immutability
  before update or delete on public.medical_records
  for each row execute function public.enforce_medical_record_immutability();

-- 4. Notas Corretivas (Adendos Rastreáveis e Imutáveis)
create table if not exists public.medical_record_addenda (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  record_id uuid references public.medical_records(id) on delete restrict not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  author_user_id uuid references auth.users(id) on delete set null,
  author_name text not null,
  author_email text,
  justification text not null,
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_medical_record_addenda_record
  on public.medical_record_addenda (record_id, created_at asc);

drop trigger if exists trg_immutable_medical_record_addenda on public.medical_record_addenda;
create trigger trg_immutable_medical_record_addenda
  before update or delete on public.medical_record_addenda
  for each row execute function public.prevent_audit_mutation();

-- 5. Função auxiliar de autoria clínica + RLS
create or replace function public.can_author_clinical_record(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organizations o
    where o.id = target_org_id
      and o.owner_user_id = auth.uid()
  )
  or exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and coalesce(m.is_active, true) = true
      and m.role in ('admin', 'unit_manager', 'professional')
  )
  or exists (
    select 1
    from public.professionals p
    where p.organization_id = target_org_id
      and p.user_id = auth.uid()
      and p.is_active = true
  );
$$;

alter table public.patient_audit_logs enable row level security;
alter table public.medical_records enable row level security;
alter table public.medical_record_addenda enable row level security;

drop policy if exists "Org members can view patient audit logs" on public.patient_audit_logs;
create policy "Org members can view patient audit logs"
  on public.patient_audit_logs for select
  using (public.is_org_member(organization_id));

drop policy if exists "Org members can insert patient audit logs" on public.patient_audit_logs;
create policy "Org members can insert patient audit logs"
  on public.patient_audit_logs for insert
  with check (public.is_org_member(organization_id));

drop policy if exists "Org members can view medical records" on public.medical_records;
create policy "Org members can view medical records"
  on public.medical_records for select
  using (public.is_org_member(organization_id));

drop policy if exists "Authorized users can insert medical records" on public.medical_records;
create policy "Authorized users can insert medical records"
  on public.medical_records for insert
  with check (
    public.is_org_member(organization_id)
    and (
      category <> 'clinical'
      or public.can_author_clinical_record(organization_id)
    )
  );

drop policy if exists "Author or admin can update unfinalized draft records" on public.medical_records;
create policy "Author or admin can update unfinalized draft records"
  on public.medical_records for update
  using (
    not is_finalized
    and public.is_org_member(organization_id)
    and (
      author_user_id = auth.uid()
      or public.is_org_admin(organization_id)
    )
  )
  with check (
    public.is_org_member(organization_id)
    and (
      category <> 'clinical'
      or public.can_author_clinical_record(organization_id)
    )
  );

drop policy if exists "Author or admin can delete non-clinical drafts only" on public.medical_records;
create policy "Author or admin can delete non-clinical drafts only"
  on public.medical_records for delete
  using (
    not is_finalized
    and category <> 'clinical'
    and (
      author_user_id = auth.uid()
      or public.is_org_admin(organization_id)
    )
  );

drop policy if exists "Org members can view medical record addenda" on public.medical_record_addenda;
create policy "Org members can view medical record addenda"
  on public.medical_record_addenda for select
  using (public.is_org_member(organization_id));

drop policy if exists "Clinical users can insert medical record addenda" on public.medical_record_addenda;
create policy "Clinical users can insert medical record addenda"
  on public.medical_record_addenda for insert
  with check (public.can_author_clinical_record(organization_id));

notify pgrst, 'reload schema';
```

---

## 8. Digitalização Fiel de Avaliações, Versionamento, CBDF e Governança LGPD (EP03)

Cria os modelos versionados de avaliação fisioterapêutica (`evaluation_templates` e `evaluation_template_versions` imutáveis), as avaliações clínicas com rascunho exclusivo do autor, conclusão imutável com autoria (`CREFITO` + timestamp UTC) e diagnóstico funcional + CBDF (`evaluations`), além dos eventos de auditoria de acesso/exportação/compartilhamento LGPD (`evaluation_audit_events`).

> Também disponível em `supabase/migrations/202611260002_evaluations_cbdf_versioning_lgpd.sql`.

```sql
create extension if not exists pgcrypto;

create table if not exists public.evaluation_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  slug text not null,
  name text not null,
  category_label text not null,
  description text,
  current_version_number integer not null default 1,
  current_version_id uuid,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, slug)
);

create index if not exists idx_evaluation_templates_org
  on public.evaluation_templates (organization_id, name);

create table if not exists public.evaluation_template_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  template_id uuid references public.evaluation_templates(id) on delete cascade not null,
  version_number integer not null check (version_number >= 1),
  changelog text,
  schema_json jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text not null,
  created_at timestamptz not null default now(),
  unique (template_id, version_number)
);

create index if not exists idx_eval_template_versions_template
  on public.evaluation_template_versions (template_id, version_number desc);

create or replace function public.prevent_template_version_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Versões publicadas de modelos de avaliação são imutáveis. Crie uma nova versão incrementada.'
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_immutable_evaluation_template_versions on public.evaluation_template_versions;
create trigger trg_immutable_evaluation_template_versions
  before update or delete on public.evaluation_template_versions
  for each row execute function public.prevent_template_version_mutation();

create table if not exists public.evaluations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  professional_id uuid references public.professionals(id) on delete set null,
  template_id uuid references public.evaluation_templates(id) on delete restrict not null,
  template_version_id uuid references public.evaluation_template_versions(id) on delete restrict not null,
  template_version_number integer not null,
  template_name text not null,
  status text not null default 'draft' check (status in ('draft', 'finalized')),
  answers jsonb not null default '{}'::jsonb,
  shared_summary text,
  functional_diagnosis text,
  cbdf_code text,
  cbdf_description text,
  procedure_code text,
  procedure_description text,
  author_user_id uuid references auth.users(id) on delete set null not null,
  author_name text not null,
  author_council_number text,
  finalized_at_utc timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_evaluations_org_patient
  on public.evaluations (organization_id, patient_id, created_at desc);

create index if not exists idx_evaluations_org_status
  on public.evaluations (organization_id, status, created_at desc);

create or replace function public.enforce_evaluation_immutability()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'finalized' then
      raise exception 'Avaliações clínicas concluídas são imutáveis e não podem ser excluídas.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.status = 'finalized' then
      raise exception 'Avaliações clínicas concluídas são imutáveis e não podem ser editadas após a conclusão.'
        using errcode = '42501';
    end if;

    new.updated_at := now();
    if new.status = 'finalized' and old.status <> 'finalized' then
      new.finalized_at_utc := coalesce(new.finalized_at_utc, timezone('utc', now()));
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_evaluation_immutability on public.evaluations;
create trigger trg_enforce_evaluation_immutability
  before update or delete on public.evaluations
  for each row execute function public.enforce_evaluation_immutability();

create table if not exists public.evaluation_audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  evaluation_id uuid references public.evaluations(id) on delete cascade not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete set null not null,
  user_name text,
  user_email text,
  action_executed text not null check (
    action_executed in (
      'OPEN_DRAFT',
      'VIEW_EVALUATION',
      'FINALIZE_EVALUATION',
      'EXPORT_PDF',
      'SHARE_SUMMARY',
      'DENIED_RESTRICTED_ACCESS'
    )
  ),
  source_ip text not null default '0.0.0.0',
  timestamp_utc timestamptz not null default timezone('utc', now()),
  details jsonb not null default '{}'::jsonb
);

create index if not exists idx_eval_audit_events_org_time
  on public.evaluation_audit_events (organization_id, timestamp_utc desc);

create index if not exists idx_eval_audit_events_eval
  on public.evaluation_audit_events (evaluation_id, timestamp_utc desc);

drop trigger if exists trg_immutable_evaluation_audit_events on public.evaluation_audit_events;
create trigger trg_immutable_evaluation_audit_events
  before update or delete on public.evaluation_audit_events
  for each row execute function public.prevent_audit_mutation();

alter table public.evaluation_templates enable row level security;
alter table public.evaluation_template_versions enable row level security;
alter table public.evaluations enable row level security;
alter table public.evaluation_audit_events enable row level security;

drop policy if exists "Org members can view evaluation templates" on public.evaluation_templates;
create policy "Org members can view evaluation templates"
  on public.evaluation_templates for select
  using (public.is_org_member(organization_id));

drop policy if exists "Clinical authors can manage evaluation templates" on public.evaluation_templates;
create policy "Clinical authors can manage evaluation templates"
  on public.evaluation_templates for all
  using (public.can_author_clinical_record(organization_id))
  with check (public.can_author_clinical_record(organization_id));

drop policy if exists "Org members can view evaluation template versions" on public.evaluation_template_versions;
create policy "Org members can view evaluation template versions"
  on public.evaluation_template_versions for select
  using (public.is_org_member(organization_id));

drop policy if exists "Clinical authors can insert evaluation template versions" on public.evaluation_template_versions;
create policy "Clinical authors can insert evaluation template versions"
  on public.evaluation_template_versions for insert
  with check (public.can_author_clinical_record(organization_id));

drop policy if exists "Org members can view finalized or own draft evaluations" on public.evaluations;
create policy "Org members can view finalized or own draft evaluations"
  on public.evaluations for select
  using (
    public.is_org_member(organization_id)
    and (
      status = 'finalized'
      or author_user_id = auth.uid()
    )
  );

drop policy if exists "Clinical authors can insert own evaluations" on public.evaluations;
create policy "Clinical authors can insert own evaluations"
  on public.evaluations for insert
  with check (
    public.can_author_clinical_record(organization_id)
    and author_user_id = auth.uid()
  );

drop policy if exists "Only author can update draft evaluations" on public.evaluations;
create policy "Only author can update draft evaluations"
  on public.evaluations for update
  using (
    status = 'draft'
    and author_user_id = auth.uid()
    and public.can_author_clinical_record(organization_id)
  )
  with check (
    author_user_id = auth.uid()
    and public.can_author_clinical_record(organization_id)
  );

drop policy if exists "Only author can delete draft evaluations" on public.evaluations;
create policy "Only author can delete draft evaluations"
  on public.evaluations for delete
  using (
    status = 'draft'
    and author_user_id = auth.uid()
  );

drop policy if exists "Admins or authors can view evaluation audit events" on public.evaluation_audit_events;
create policy "Admins or authors can view evaluation audit events"
  on public.evaluation_audit_events for select
  using (
    public.is_org_admin(organization_id)
    or user_id = auth.uid()
  );

drop policy if exists "Org members can insert own evaluation audit events" on public.evaluation_audit_events;
create policy "Org members can insert own evaluation audit events"
  on public.evaluation_audit_events for insert
  with check (
    public.is_org_member(organization_id)
    and user_id = auth.uid()
  );

notify pgrst, 'reload schema';
```

---

## 9. Atendimentos, Evolução Clínica, Pendências Automáticas e Exportação Oficial (EP04)

Cria as tabelas `clinical_evolutions` (vinculadas ao atendimento realizado com compartimentalização `SharedClinicalNote` vs. `RestrictedClinicalRecord`), `evolution_rectifications` (notas corretivas imutáveis), `evolution_pendencies` (gerada automaticamente por trigger ao marcar o atendimento como Realizado e baixada na conclusão) e `clinical_evolution_audit_events`.

> Também disponível em `supabase/migrations/202611260003_evolutions_pendencies_official_export.sql`.

```sql
create extension if not exists pgcrypto;

create or replace function public.can_author_clinical_record(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organizations o
    where o.id = target_org_id and o.owner_user_id = auth.uid()
  )
  or exists (
    select 1 from public.organization_members m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and m.is_active is distinct from false
      and m.role in ('admin', 'unit_manager', 'professional')
  )
  or exists (
    select 1 from public.professionals p
    where p.organization_id = target_org_id
      and p.user_id = auth.uid()
      and p.is_active is distinct from false
  );
$$;

create or replace function public.prevent_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Registros de auditoria e retificações clínicas são imutáveis.'
    using errcode = '42501';
end;
$$;

create table if not exists public.clinical_evolutions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  appointment_id uuid references public.appointments(id) on delete restrict not null,
  professional_id uuid references public.professionals(id) on delete set null,
  unit_id uuid references public.units(id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'finalized')),
  shared_clinical_note text not null default '',
  procedures_performed text,
  patient_response text,
  eva_before integer check (eva_before between 0 and 10),
  eva_after integer check (eva_after between 0 and 10),
  adherence_level text check (adherence_level in ('total', 'parcial', 'baixa')),
  next_session_plan text,
  restricted_clinical_record text,
  restricted_category text,
  author_user_id uuid references auth.users(id) on delete set null not null,
  author_name text not null,
  author_council_number text,
  source_ip text not null default '0.0.0.0',
  finalized_at_utc timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_clinical_evolutions_finalized_appt
  on public.clinical_evolutions (appointment_id)
  where status = 'finalized';

create unique index if not exists uq_clinical_evolutions_author_appt
  on public.clinical_evolutions (appointment_id, author_user_id);

create index if not exists idx_clinical_evolutions_org_patient
  on public.clinical_evolutions (organization_id, patient_id, created_at desc);

create index if not exists idx_clinical_evolutions_org_author
  on public.clinical_evolutions (organization_id, author_user_id, status);

create or replace function public.enforce_clinical_evolution_immutability()
returns trigger
language plpgsql
as $$
declare
  v_appt_status text;
  v_appt_org uuid;
  v_appt_patient uuid;
begin
  if tg_op = 'DELETE' then
    if old.status = 'finalized' then
      raise exception 'Evoluções clínicas concluídas são imutáveis e não podem ser excluídas.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.status = 'finalized' then
      raise exception 'Evoluções clínicas concluídas são imutáveis. Utilize uma Nota de Retificação rastreável.'
        using errcode = '42501';
    end if;
    new.updated_at := now();
  end if;

  select a.status, a.organization_id, a.patient_id
  into v_appt_status, v_appt_org, v_appt_patient
  from public.appointments a
  where a.id = new.appointment_id;

  if v_appt_org is null or v_appt_org <> new.organization_id or v_appt_patient <> new.patient_id then
    raise exception 'Atendimento vinculado inválido para esta organização ou paciente.'
      using errcode = '23514';
  end if;

  if v_appt_status <> 'completed' then
    raise exception 'A evolução clínica só pode ser vinculada a um atendimento com status Realizado.'
      using errcode = '23514';
  end if;

  if new.status = 'finalized' then
    if char_length(trim(coalesce(new.shared_clinical_note, ''))) < 5 then
      raise exception 'Informe o texto da evolução clínica compartilhada antes de concluir.'
        using errcode = '23514';
    end if;
    if char_length(trim(coalesce(new.author_council_number, ''))) < 3 then
      raise exception 'Informe o registro no conselho profissional (ex.: CREFITO) para concluir.'
        using errcode = '23514';
    end if;
    new.finalized_at_utc := coalesce(new.finalized_at_utc, timezone('utc', now()));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_clinical_evolution_immutability on public.clinical_evolutions;
create trigger trg_enforce_clinical_evolution_immutability
  before insert or update or delete on public.clinical_evolutions
  for each row execute function public.enforce_clinical_evolution_immutability();

create table if not exists public.evolution_rectifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  evolution_id uuid references public.clinical_evolutions(id) on delete cascade not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  rectified_content text not null,
  justification text not null,
  author_user_id uuid references auth.users(id) on delete set null not null,
  author_name text not null,
  author_council_number text,
  source_ip text not null default '0.0.0.0',
  created_at_utc timestamptz not null default timezone('utc', now())
);

create index if not exists idx_evolution_rectifications_eval
  on public.evolution_rectifications (evolution_id, created_at_utc asc);

drop trigger if exists trg_immutable_evolution_rectifications on public.evolution_rectifications;
create trigger trg_immutable_evolution_rectifications
  before update or delete on public.evolution_rectifications
  for each row execute function public.prevent_audit_mutation();

create table if not exists public.evolution_pendencies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  appointment_id uuid references public.appointments(id) on delete cascade not null unique,
  patient_id uuid references public.patients(id) on delete cascade not null,
  professional_id uuid references public.professionals(id) on delete cascade not null,
  schedule_id uuid references public.schedules(id) on delete set null,
  unit_id uuid references public.units(id) on delete set null,
  session_starts_at timestamptz not null,
  session_ends_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'resolved', 'canceled')),
  evolution_id uuid references public.clinical_evolutions(id) on delete set null,
  resolved_at_utc timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_evolution_pendencies_org_prof_status
  on public.evolution_pendencies (organization_id, status, professional_id, session_starts_at desc);

create or replace function public.sync_evolution_pendency_from_appointment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_finalized_eval_id uuid;
  v_finalized_at timestamptz;
begin
  if new.status = 'completed' then
    select ce.id, ce.finalized_at_utc
    into v_finalized_eval_id, v_finalized_at
    from public.clinical_evolutions ce
    where ce.appointment_id = new.id
      and ce.status = 'finalized'
    limit 1;

    insert into public.evolution_pendencies (
      organization_id, appointment_id, patient_id, professional_id,
      schedule_id, unit_id, session_starts_at, session_ends_at,
      status, evolution_id, resolved_at_utc
    )
    values (
      new.organization_id, new.id, new.patient_id, new.professional_id,
      new.schedule_id, new.unit_id, new.starts_at, new.ends_at,
      case when v_finalized_eval_id is not null then 'resolved' else 'pending' end,
      v_finalized_eval_id,
      v_finalized_at
    )
    on conflict (appointment_id) do update
      set patient_id = excluded.patient_id,
          professional_id = excluded.professional_id,
          schedule_id = excluded.schedule_id,
          unit_id = excluded.unit_id,
          session_starts_at = excluded.session_starts_at,
          session_ends_at = excluded.session_ends_at,
          status = case
            when public.evolution_pendencies.status = 'resolved' or v_finalized_eval_id is not null then 'resolved'
            else 'pending'
          end,
          evolution_id = coalesce(public.evolution_pendencies.evolution_id, v_finalized_eval_id),
          resolved_at_utc = coalesce(public.evolution_pendencies.resolved_at_utc, v_finalized_at),
          updated_at = now();
  elsif tg_op = 'UPDATE' and old.status = 'completed' and new.status <> 'completed' then
    update public.evolution_pendencies
    set status = 'canceled',
        updated_at = now()
    where appointment_id = new.id
      and status = 'pending';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_evolution_pendency_from_appointment on public.appointments;
create trigger trg_sync_evolution_pendency_from_appointment
  after insert or update of status, professional_id, patient_id, starts_at, ends_at
  on public.appointments
  for each row execute function public.sync_evolution_pendency_from_appointment();

create or replace function public.resolve_evolution_pendency_on_finalize()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'finalized' then
    update public.evolution_pendencies
    set status = 'resolved',
        evolution_id = new.id,
        resolved_at_utc = coalesce(new.finalized_at_utc, timezone('utc', now())),
        updated_at = now()
    where appointment_id = new.appointment_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_resolve_evolution_pendency_on_finalize on public.clinical_evolutions;
create trigger trg_resolve_evolution_pendency_on_finalize
  after insert or update of status on public.clinical_evolutions
  for each row execute function public.resolve_evolution_pendency_on_finalize();

insert into public.evolution_pendencies (
  organization_id, appointment_id, patient_id, professional_id,
  schedule_id, unit_id, session_starts_at, session_ends_at, status
)
select
  a.organization_id, a.id, a.patient_id, a.professional_id,
  a.schedule_id, a.unit_id, a.starts_at, a.ends_at, 'pending'
from public.appointments a
where a.status = 'completed'
  and not exists (
    select 1 from public.evolution_pendencies ep where ep.appointment_id = a.id
  )
on conflict (appointment_id) do nothing;

create table if not exists public.clinical_evolution_audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  evolution_id uuid references public.clinical_evolutions(id) on delete set null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  appointment_id uuid references public.appointments(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null not null,
  user_name text,
  user_email text,
  action_executed text not null check (
    action_executed in (
      'CREATE_DRAFT',
      'VIEW_EVOLUTION',
      'FINALIZE_EVOLUTION',
      'ADD_RECTIFICATION',
      'EXPORT_PDF',
      'SHARE_SUMMARY',
      'EXPORT_OFFICIAL_RECORD',
      'DENIED_RESTRICTED_ACCESS'
    )
  ),
  source_ip text not null default '0.0.0.0',
  timestamp_utc timestamptz not null default timezone('utc', now()),
  details jsonb not null default '{}'::jsonb
);

create index if not exists idx_clin_evol_audit_org_time
  on public.clinical_evolution_audit_events (organization_id, timestamp_utc desc);

create index if not exists idx_clin_evol_audit_patient
  on public.clinical_evolution_audit_events (patient_id, timestamp_utc desc);

drop trigger if exists trg_immutable_clin_evol_audit_events on public.clinical_evolution_audit_events;
create trigger trg_immutable_clin_evol_audit_events
  before update or delete on public.clinical_evolution_audit_events
  for each row execute function public.prevent_audit_mutation();

alter table public.clinical_evolutions enable row level security;
alter table public.evolution_rectifications enable row level security;
alter table public.evolution_pendencies enable row level security;
alter table public.clinical_evolution_audit_events enable row level security;

drop policy if exists "Org members can view finalized or own draft evolutions" on public.clinical_evolutions;
create policy "Org members can view finalized or own draft evolutions"
  on public.clinical_evolutions for select
  using (
    public.is_org_member(organization_id)
    and (
      status = 'finalized'
      or author_user_id = auth.uid()
    )
  );

drop policy if exists "Clinical authors can insert own evolutions" on public.clinical_evolutions;
create policy "Clinical authors can insert own evolutions"
  on public.clinical_evolutions for insert
  with check (
    public.can_author_clinical_record(organization_id)
    and author_user_id = auth.uid()
  );

drop policy if exists "Only author can update own draft evolutions" on public.clinical_evolutions;
create policy "Only author can update own draft evolutions"
  on public.clinical_evolutions for update
  using (
    status = 'draft'
    and author_user_id = auth.uid()
    and public.can_author_clinical_record(organization_id)
  )
  with check (
    author_user_id = auth.uid()
    and public.can_author_clinical_record(organization_id)
  );

drop policy if exists "Only author can delete own draft evolutions" on public.clinical_evolutions;
create policy "Only author can delete own draft evolutions"
  on public.clinical_evolutions for delete
  using (
    status = 'draft'
    and author_user_id = auth.uid()
  );

drop policy if exists "Org members can view evolution rectifications" on public.evolution_rectifications;
create policy "Org members can view evolution rectifications"
  on public.evolution_rectifications for select
  using (public.is_org_member(organization_id));

drop policy if exists "Clinical authors can insert own rectifications" on public.evolution_rectifications;
create policy "Clinical authors can insert own rectifications"
  on public.evolution_rectifications for insert
  with check (
    public.can_author_clinical_record(organization_id)
    and author_user_id = auth.uid()
  );

drop policy if exists "Org members can view evolution pendencies" on public.evolution_pendencies;
create policy "Org members can view evolution pendencies"
  on public.evolution_pendencies for select
  using (public.is_org_member(organization_id));

drop policy if exists "Admins or actors can view clinical evolution audit events" on public.clinical_evolution_audit_events;
create policy "Admins or actors can view clinical evolution audit events"
  on public.clinical_evolution_audit_events for select
  using (
    public.is_org_admin(organization_id)
    or user_id = auth.uid()
  );

drop policy if exists "Org members can insert own clinical evolution audit events" on public.clinical_evolution_audit_events;
create policy "Org members can insert own clinical evolution audit events"
  on public.clinical_evolution_audit_events for insert
  with check (
    public.is_org_member(organization_id)
    and user_id = auth.uid()
  );

notify pgrst, 'reload schema';
```

---

## 10. Controle Financeiro Operacional, Recebimentos, RBAC LGPD e Automação "Emitir Nota" (EP06)

Cria as tabelas operacionais do módulo Financeiro (`financial_insurances`, `financial_price_items`, `financial_payment_settings`, `patient_packages`, `financial_charges`, `financial_payments` imutável com estorno justificado e `financial_audit_events`), adiciona o perfil exclusivo `financial` (`Financeiro`), reforça o bloqueio LGPD impedindo que perfis `financial` e `reception` visualizem evoluções, avaliações ou anamneses clínicas, gera pendências financeiras automáticas ao concluir atendimentos (`completed`) e cria a função `create_invoice_reminder_todo` para automação da flag **Emitir Nota** na lista de tarefas (`public.todos`) do profissional.

> Também disponível em `supabase/migrations/202611300001_financeiro_operacional.sql`.

```sql
create extension if not exists pgcrypto;

do $$
declare
  v_con text;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.organization_members'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.organization_members drop constraint if exists %I', v_con);
  end loop;

  alter table public.organization_members
    add constraint organization_members_role_check
    check (role in ('admin', 'unit_manager', 'reception', 'financial', 'professional', 'delegated_manager'));

  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.schedule_managers'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.schedule_managers drop constraint if exists %I', v_con);
  end loop;

  alter table public.schedule_managers
    add constraint schedule_managers_role_check
    check (role in ('admin', 'unit_manager', 'reception', 'financial', 'professional', 'delegated_manager'));
end $$;

create table if not exists public.todos (
  id bigint generated by default as identity primary key,
  user_id uuid references auth.users(id) on delete cascade not null default auth.uid(),
  title text not null check (char_length(title) > 0),
  is_complete boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.todos enable row level security;

drop policy if exists "Users can view their own todos" on public.todos;
create policy "Users can view their own todos"
  on public.todos for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own todos" on public.todos;
create policy "Users can insert their own todos"
  on public.todos for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own todos" on public.todos;
create policy "Users can update their own todos"
  on public.todos for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own todos" on public.todos;
create policy "Users can delete their own todos"
  on public.todos for delete
  using (auth.uid() = user_id);

create or replace function public.can_view_clinical_record(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organizations o
    where o.id = target_org_id and o.owner_user_id = auth.uid()
  )
  or exists (
    select 1 from public.organization_members m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and m.is_active is distinct from false
      and m.role in ('admin', 'unit_manager', 'professional')
  )
  or exists (
    select 1 from public.professionals p
    where p.organization_id = target_org_id
      and p.user_id = auth.uid()
      and p.is_active is distinct from false
  );
$$;

create or replace function public.can_manage_finance(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organizations o
    where o.id = target_org_id and o.owner_user_id = auth.uid()
  )
  or exists (
    select 1 from public.organization_members m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and m.is_active is distinct from false
      and m.role in ('admin', 'unit_manager', 'financial', 'reception', 'professional')
  )
  or exists (
    select 1 from public.professionals p
    where p.organization_id = target_org_id
      and p.user_id = auth.uid()
      and p.is_active is distinct from false
  );
$$;

create or replace function public.can_manage_finance_catalog(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organizations o
    where o.id = target_org_id and o.owner_user_id = auth.uid()
  )
  or exists (
    select 1 from public.organization_members m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and m.is_active is distinct from false
      and m.role in ('admin', 'unit_manager', 'financial')
  );
$$;

do $$
begin
  if to_regclass('public.medical_records') is not null then
    execute 'drop policy if exists "Org members can view medical records" on public.medical_records';
    execute $pol$
      create policy "Org members can view medical records"
        on public.medical_records for select
        using (
          public.is_org_member(organization_id)
          and (
            category = 'administrative'
            or public.can_view_clinical_record(organization_id)
          )
        )
    $pol$;
  end if;

  if to_regclass('public.medical_record_addenda') is not null then
    execute 'drop policy if exists "Org members can view medical record addenda" on public.medical_record_addenda';
    execute $pol$
      create policy "Org members can view medical record addenda"
        on public.medical_record_addenda for select
        using (public.can_view_clinical_record(organization_id))
    $pol$;
  end if;

  if to_regclass('public.evaluations') is not null then
    execute 'drop policy if exists "Org members can view finalized or own draft evaluations" on public.evaluations';
    execute $pol$
      create policy "Org members can view finalized or own draft evaluations"
        on public.evaluations for select
        using (
          public.can_view_clinical_record(organization_id)
          and (
            status = 'finalized'
            or author_user_id = auth.uid()
          )
        )
    $pol$;
  end if;

  if to_regclass('public.clinical_evolutions') is not null then
    execute 'drop policy if exists "Org members can view finalized or own draft evolutions" on public.clinical_evolutions';
    execute $pol$
      create policy "Org members can view finalized or own draft evolutions"
        on public.clinical_evolutions for select
        using (
          public.can_view_clinical_record(organization_id)
          and (
            status = 'finalized'
            or author_user_id = auth.uid()
          )
        )
    $pol$;
  end if;

  if to_regclass('public.evolution_rectifications') is not null then
    execute 'drop policy if exists "Org members can view evolution rectifications" on public.evolution_rectifications';
    execute $pol$
      create policy "Org members can view evolution rectifications"
        on public.evolution_rectifications for select
        using (public.can_view_clinical_record(organization_id))
    $pol$;
  end if;
end $$;

create table if not exists public.financial_insurances (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  name text not null,
  ans_code text,
  default_guide_amount_cents integer not null default 0 check (default_guide_amount_cents >= 0),
  default_copay_amount_cents integer not null default 0 check (default_copay_amount_cents >= 0),
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, name)
);

create index if not exists idx_fin_insurances_org
  on public.financial_insurances (organization_id, is_active, name);

create table if not exists public.financial_price_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  name text not null,
  billing_origin text not null check (
    billing_origin in ('particular_single', 'particular_package', 'insurance')
  ),
  insurance_id uuid references public.financial_insurances(id) on delete set null,
  package_sessions_count integer not null default 1 check (package_sessions_count >= 1),
  nominal_amount_cents integer not null default 0 check (nominal_amount_cents >= 0),
  copay_amount_cents integer not null default 0 check (copay_amount_cents >= 0),
  service_id uuid references public.services(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fin_price_items_org
  on public.financial_price_items (organization_id, is_active, billing_origin);

create table if not exists public.financial_payment_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  accepted_methods text[] not null default array[
    'pix',
    'credit_card',
    'debit_card',
    'cash',
    'bank_transfer',
    'boleto'
  ]::text[],
  default_emit_invoice boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.patient_packages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  price_item_id uuid references public.financial_price_items(id) on delete set null,
  title text not null,
  total_sessions integer not null check (total_sessions >= 1),
  used_sessions integer not null default 0 check (used_sessions >= 0),
  total_amount_cents integer not null default 0 check (total_amount_cents >= 0),
  status text not null default 'active' check (status in ('active', 'completed', 'canceled')),
  created_by_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_patient_packages_org_patient
  on public.patient_packages (organization_id, patient_id, status);

create table if not exists public.financial_charges (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  appointment_id uuid references public.appointments(id) on delete set null,
  patient_package_id uuid references public.patient_packages(id) on delete set null,
  professional_id uuid references public.professionals(id) on delete set null,
  unit_id uuid references public.units(id) on delete set null,
  price_item_id uuid references public.financial_price_items(id) on delete set null,
  billing_origin text not null default 'particular_single' check (
    billing_origin in ('particular_single', 'particular_package', 'insurance')
  ),
  insurance_id uuid references public.financial_insurances(id) on delete set null,
  insurance_name_snapshot text,
  insurance_guide_code text,
  description text not null,
  service_date date not null default current_date,
  due_date date,
  nominal_amount_cents integer not null default 0 check (nominal_amount_cents >= 0),
  copay_amount_cents integer not null default 0 check (copay_amount_cents >= 0),
  discount_amount_cents integer not null default 0 check (discount_amount_cents >= 0),
  discount_reason text,
  expected_amount_cents integer generated always as (greatest(nominal_amount_cents - discount_amount_cents, 0)) stored,
  paid_amount_cents integer not null default 0 check (paid_amount_cents >= 0),
  refunded_amount_cents integer not null default 0 check (refunded_amount_cents >= 0),
  status text not null default 'pending' check (status in ('pending', 'partial', 'paid', 'canceled')),
  emit_invoice boolean not null default false,
  invoice_issued boolean not null default false,
  invoice_todo_id bigint,
  invoice_todo_created_at timestamptz,
  created_by_user_id uuid references auth.users(id) on delete set null not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_financial_charges_active_appt
  on public.financial_charges (appointment_id)
  where appointment_id is not null and status <> 'canceled';

create index if not exists idx_financial_charges_org_status
  on public.financial_charges (organization_id, status, service_date desc);

create index if not exists idx_financial_charges_org_patient
  on public.financial_charges (organization_id, patient_id, service_date desc);

create index if not exists idx_financial_charges_org_prof
  on public.financial_charges (organization_id, professional_id, status);

create table if not exists public.financial_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  charge_id uuid references public.financial_charges(id) on delete restrict not null,
  patient_id uuid references public.patients(id) on delete cascade not null,
  appointment_id uuid references public.appointments(id) on delete set null,
  patient_package_id uuid references public.patient_packages(id) on delete set null,
  amount_cents integer not null check (amount_cents > 0),
  paid_at date not null,
  payment_method text not null check (
    payment_method in ('pix', 'credit_card', 'debit_card', 'cash', 'bank_transfer', 'boleto')
  ),
  notes text,
  emit_invoice boolean not null default false,
  responsible_user_id uuid references auth.users(id) on delete set null not null,
  responsible_name text not null,
  source_ip text not null default '0.0.0.0',
  status text not null default 'confirmed' check (status in ('confirmed', 'refunded')),
  refunded_at_utc timestamptz,
  refunded_by_user_id uuid references auth.users(id) on delete set null,
  refunded_by_name text,
  refund_reason text,
  created_at_utc timestamptz not null default timezone('utc', now())
);

create index if not exists idx_financial_payments_org_date
  on public.financial_payments (organization_id, paid_at desc, created_at_utc desc);

create index if not exists idx_financial_payments_charge
  on public.financial_payments (charge_id, created_at_utc desc);

create or replace function public.enforce_financial_payment_immutability()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Recebimentos financeiros confirmados não podem ser excluídos. Utilize o estorno auditado.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    if old.status = 'refunded' then
      raise exception 'Recebimentos já estornados são imutáveis.'
        using errcode = '42501';
    end if;

    if new.status <> 'refunded' then
      raise exception 'Recebimentos confirmados não podem ser sobrescritos. Apenas o estorno justificado é permitido.'
        using errcode = '42501';
    end if;

    if char_length(trim(coalesce(new.refund_reason, ''))) < 5 then
      raise exception 'O estorno exige justificativa textual obrigatória (mínimo 5 caracteres).'
        using errcode = '23514';
    end if;

    if new.amount_cents <> old.amount_cents
       or new.paid_at <> old.paid_at
       or new.payment_method <> old.payment_method
       or new.charge_id <> old.charge_id
       or new.responsible_user_id <> old.responsible_user_id then
      raise exception 'Não é permitido alterar valores ou datas originais durante o estorno.'
        using errcode = '42501';
    end if;

    new.refunded_at_utc := coalesce(new.refunded_at_utc, timezone('utc', now()));
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_financial_payment_immutability on public.financial_payments;
create trigger trg_enforce_financial_payment_immutability
  before update or delete on public.financial_payments
  for each row execute function public.enforce_financial_payment_immutability();

create or replace function public.recalculate_charge_from_payments()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_charge_id uuid;
  v_confirmed integer := 0;
  v_refunded integer := 0;
  v_expected integer := 0;
  v_current_status text;
  v_next_status text;
begin
  v_charge_id := coalesce(new.charge_id, old.charge_id);

  select
    coalesce(sum(case when status = 'confirmed' then amount_cents else 0 end), 0),
    coalesce(sum(case when status = 'refunded' then amount_cents else 0 end), 0)
  into v_confirmed, v_refunded
  from public.financial_payments
  where charge_id = v_charge_id;

  select expected_amount_cents, status
  into v_expected, v_current_status
  from public.financial_charges
  where id = v_charge_id;

  if v_current_status = 'canceled' then
    v_next_status := 'canceled';
  elsif v_confirmed >= v_expected and v_expected > 0 then
    v_next_status := 'paid';
  elsif v_confirmed > 0 then
    v_next_status := 'partial';
  else
    v_next_status := 'pending';
  end if;

  update public.financial_charges
  set paid_amount_cents = v_confirmed,
      refunded_amount_cents = v_refunded,
      status = v_next_status,
      updated_at = now()
  where id = v_charge_id;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_recalculate_charge_from_payments on public.financial_payments;
create trigger trg_recalculate_charge_from_payments
  after insert or update on public.financial_payments
  for each row execute function public.recalculate_charge_from_payments();

create or replace function public.sync_financial_charge_from_appointment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_tz text;
  v_service_name text;
  v_price_item record;
  v_service_date date;
  v_desc text;
  v_origin text := 'particular_single';
  v_nominal integer := 0;
  v_copay integer := 0;
  v_ins_id uuid := null;
  v_ins_name text := null;
begin
  if new.status = 'completed' then
    if exists (
      select 1 from public.financial_charges fc
      where fc.appointment_id = new.id
        and fc.status <> 'canceled'
    ) then
      return new;
    end if;

    select o.owner_user_id, coalesce(o.timezone, 'America/Sao_Paulo')
    into v_owner_id, v_tz
    from public.organizations o
    where o.id = new.organization_id;

    v_service_date := (new.starts_at at time zone v_tz)::date;

    if new.service_id is not null then
      select s.name into v_service_name
      from public.services s
      where s.id = new.service_id;

      select pi.*, fi.name as insurance_name
      into v_price_item
      from public.financial_price_items pi
      left join public.financial_insurances fi on fi.id = pi.insurance_id
      where pi.organization_id = new.organization_id
        and pi.service_id = new.service_id
        and pi.is_active = true
      order by pi.created_at asc
      limit 1;

      if found then
        v_origin := v_price_item.billing_origin;
        v_nominal := v_price_item.nominal_amount_cents;
        v_copay := v_price_item.copay_amount_cents;
        v_ins_id := v_price_item.insurance_id;
        v_ins_name := v_price_item.insurance_name;
      end if;
    end if;

    v_desc := coalesce(nullif(trim(v_service_name), ''), 'Sessão realizada na agenda');

    insert into public.financial_charges (
      organization_id, patient_id, appointment_id, professional_id, unit_id,
      price_item_id, billing_origin, insurance_id, insurance_name_snapshot,
      description, service_date, due_date, nominal_amount_cents, copay_amount_cents,
      status, created_by_user_id
    )
    values (
      new.organization_id, new.patient_id, new.id, new.professional_id, new.unit_id,
      v_price_item.id, v_origin, v_ins_id, v_ins_name,
      v_desc, v_service_date, v_service_date, v_nominal, v_copay,
      'pending', coalesce(auth.uid(), v_owner_id)
    )
    on conflict do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_financial_charge_from_appointment on public.appointments;
create trigger trg_sync_financial_charge_from_appointment
  after insert or update of status on public.appointments
  for each row execute function public.sync_financial_charge_from_appointment();

insert into public.financial_charges (
  organization_id, patient_id, appointment_id, professional_id, unit_id,
  billing_origin, description, service_date, due_date, nominal_amount_cents,
  status, created_by_user_id
)
select
  a.organization_id,
  a.patient_id,
  a.id,
  a.professional_id,
  a.unit_id,
  'particular_single',
  coalesce(nullif(trim(s.name), ''), 'Sessão realizada na agenda'),
  (a.starts_at at time zone coalesce(o.timezone, 'America/Sao_Paulo'))::date,
  (a.starts_at at time zone coalesce(o.timezone, 'America/Sao_Paulo'))::date,
  0,
  'pending',
  o.owner_user_id
from public.appointments a
join public.organizations o on o.id = a.organization_id
left join public.services s on s.id = a.service_id
where a.status = 'completed'
  and not exists (
    select 1 from public.financial_charges fc
    where fc.appointment_id = a.id and fc.status <> 'canceled'
  )
on conflict do nothing;

create or replace function public.create_invoice_reminder_todo(
  target_org_id uuid,
  target_charge_id uuid,
  target_user_id uuid,
  reminder_title text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_todo_id bigint;
  v_assignee_id uuid;
  v_new_todo_id bigint;
begin
  if not public.can_manage_finance(target_org_id) then
    raise exception 'Permissão negada para gerar lembrete fiscal nesta clínica.'
      using errcode = '42501';
  end if;

  select invoice_todo_id
  into v_existing_todo_id
  from public.financial_charges
  where id = target_charge_id
    and organization_id = target_org_id;

  if v_existing_todo_id is not null and exists (
    select 1 from public.todos t where t.id = v_existing_todo_id
  ) then
    return v_existing_todo_id;
  end if;

  if target_user_id is not null and (
    exists (
      select 1 from public.organizations o
      where o.id = target_org_id and o.owner_user_id = target_user_id
    )
    or exists (
      select 1 from public.organization_members m
      where m.organization_id = target_org_id and m.user_id = target_user_id
    )
    or exists (
      select 1 from public.professionals p
      where p.organization_id = target_org_id and p.user_id = target_user_id
    )
  ) then
    v_assignee_id := target_user_id;
  else
    v_assignee_id := auth.uid();
  end if;

  insert into public.todos (user_id, title, is_complete)
  values (v_assignee_id, left(trim(coalesce(reminder_title, 'Emitir Nota Fiscal')), 200), false)
  returning id into v_new_todo_id;

  update public.financial_charges
  set emit_invoice = true,
      invoice_todo_id = v_new_todo_id,
      invoice_todo_created_at = coalesce(invoice_todo_created_at, timezone('utc', now())),
      updated_at = now()
  where id = target_charge_id
    and organization_id = target_org_id;

  return v_new_todo_id;
end;
$$;

create table if not exists public.financial_audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade not null,
  charge_id uuid references public.financial_charges(id) on delete set null,
  payment_id uuid references public.financial_payments(id) on delete set null,
  patient_id uuid references public.patients(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null not null,
  user_name text,
  user_email text,
  action_executed text not null check (
    action_executed in (
      'CREATE_CHARGE',
      'UPDATE_CHARGE_AMOUNT',
      'APPLY_DISCOUNT',
      'CANCEL_CHARGE',
      'RECORD_PAYMENT',
      'REFUND_PAYMENT',
      'CHANGE_PAYMENT_METHOD',
      'FLAG_EMIT_INVOICE',
      'MARK_INVOICE_ISSUED',
      'MANAGE_PRICE_TABLE',
      'MANAGE_INSURANCE',
      'CREATE_PACKAGE'
    )
  ),
  previous_value jsonb,
  new_value jsonb,
  justification text,
  source_ip text not null default '0.0.0.0',
  timestamp_utc timestamptz not null default timezone('utc', now())
);

create index if not exists idx_fin_audit_org_time
  on public.financial_audit_events (organization_id, timestamp_utc desc);

create index if not exists idx_fin_audit_charge
  on public.financial_audit_events (charge_id, timestamp_utc desc);

create or replace function public.prevent_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Registros de auditoria financeira são imutáveis.'
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_immutable_financial_audit_events on public.financial_audit_events;
create trigger trg_immutable_financial_audit_events
  before update or delete on public.financial_audit_events
  for each row execute function public.prevent_audit_mutation();

alter table public.financial_insurances enable row level security;
alter table public.financial_price_items enable row level security;
alter table public.financial_payment_settings enable row level security;
alter table public.patient_packages enable row level security;
alter table public.financial_charges enable row level security;
alter table public.financial_payments enable row level security;
alter table public.financial_audit_events enable row level security;

drop policy if exists "Org members can view financial insurances" on public.financial_insurances;
create policy "Org members can view financial insurances"
  on public.financial_insurances for select
  using (public.is_org_member(organization_id));

drop policy if exists "Finance catalog managers can manage insurances" on public.financial_insurances;
create policy "Finance catalog managers can manage insurances"
  on public.financial_insurances for all
  using (public.can_manage_finance_catalog(organization_id))
  with check (public.can_manage_finance_catalog(organization_id));

drop policy if exists "Org members can view price items" on public.financial_price_items;
create policy "Org members can view price items"
  on public.financial_price_items for select
  using (public.is_org_member(organization_id));

drop policy if exists "Finance catalog managers can manage price items" on public.financial_price_items;
create policy "Finance catalog managers can manage price items"
  on public.financial_price_items for all
  using (public.can_manage_finance_catalog(organization_id))
  with check (public.can_manage_finance_catalog(organization_id));

drop policy if exists "Org members can view payment settings" on public.financial_payment_settings;
create policy "Org members can view payment settings"
  on public.financial_payment_settings for select
  using (public.is_org_member(organization_id));

drop policy if exists "Finance catalog managers can manage payment settings" on public.financial_payment_settings;
create policy "Finance catalog managers can manage payment settings"
  on public.financial_payment_settings for all
  using (public.can_manage_finance_catalog(organization_id))
  with check (public.can_manage_finance_catalog(organization_id));

drop policy if exists "Finance users can view patient packages" on public.patient_packages;
create policy "Finance users can view patient packages"
  on public.patient_packages for select
  using (public.can_manage_finance(organization_id));

drop policy if exists "Finance users can manage patient packages" on public.patient_packages;
create policy "Finance users can manage patient packages"
  on public.patient_packages for all
  using (public.can_manage_finance(organization_id))
  with check (public.can_manage_finance(organization_id));

drop policy if exists "Finance users can view charges" on public.financial_charges;
create policy "Finance users can view charges"
  on public.financial_charges for select
  using (public.can_manage_finance(organization_id));

drop policy if exists "Finance users can insert charges" on public.financial_charges;
create policy "Finance users can insert charges"
  on public.financial_charges for insert
  with check (public.can_manage_finance(organization_id));

drop policy if exists "Finance users can update charges" on public.financial_charges;
create policy "Finance users can update charges"
  on public.financial_charges for update
  using (public.can_manage_finance(organization_id))
  with check (public.can_manage_finance(organization_id));

drop policy if exists "Finance users can view payments" on public.financial_payments;
create policy "Finance users can view payments"
  on public.financial_payments for select
  using (public.can_manage_finance(organization_id));

drop policy if exists "Finance users can insert payments" on public.financial_payments;
create policy "Finance users can insert payments"
  on public.financial_payments for insert
  with check (
    public.can_manage_finance(organization_id)
    and responsible_user_id = auth.uid()
  );

drop policy if exists "Finance users can refund payments" on public.financial_payments;
create policy "Finance users can refund payments"
  on public.financial_payments for update
  using (public.can_manage_finance(organization_id))
  with check (public.can_manage_finance(organization_id));

drop policy if exists "Finance users can view audit events" on public.financial_audit_events;
create policy "Finance users can view audit events"
  on public.financial_audit_events for select
  using (public.can_manage_finance(organization_id));

drop policy if exists "Finance users can insert audit events" on public.financial_audit_events;
create policy "Finance users can insert audit events"
  on public.financial_audit_events for insert
  with check (
    public.can_manage_finance(organization_id)
    and user_id = auth.uid()
  );

-- Garantir criação de clínica sem bloqueio de snapshot STABLE em INSERT ... RETURNING
drop policy if exists "Org members can select organization" on public.organizations;
create policy "Org members can select organization"
  on public.organizations for select
  using (
    auth.uid() = owner_user_id
    or public.is_org_member(id)
  );

drop policy if exists "Users can create own organization" on public.organizations;
create policy "Users can create own organization"
  on public.organizations for insert
  with check (auth.uid() = owner_user_id);

create or replace function public.create_clinic_organization(
  clinic_name text,
  clinic_timezone text default 'America/Sao_Paulo',
  display_name text default 'Administrador',
  member_email text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_org_id uuid;
  v_clean_name text;
  v_clean_tz text;
  v_slug text;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Usuário não autenticado.';
  end if;

  v_clean_name := coalesce(nullif(trim(clinic_name), ''), 'Minha Clínica');
  v_clean_tz := coalesce(nullif(trim(clinic_timezone), ''), 'America/Sao_Paulo');
  v_slug := 'clinica-' || left(replace(v_uid::text, '-', ''), 8) || '-' || substr(md5(random()::text), 1, 6);

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'organizations' and column_name = 'slug'
  ) then
    execute 'insert into public.organizations (owner_user_id, name, slug, timezone) values ($1, $2, $3, $4) returning id'
      into v_org_id
      using v_uid, v_clean_name, v_slug, v_clean_tz;
  else
    insert into public.organizations (owner_user_id, name, timezone)
    values (v_uid, v_clean_name, v_clean_tz)
    returning id into v_org_id;
  end if;

  insert into public.organization_members (
    organization_id, user_id, role, display_name, email, is_active, invite_status
  )
  values (
    v_org_id,
    v_uid,
    'admin',
    coalesce(nullif(trim(display_name), ''), 'Administrador'),
    nullif(lower(trim(coalesce(member_email, ''))), ''),
    true,
    'active'
  )
  on conflict (organization_id, user_id) do update
    set role = 'admin',
        is_active = true,
        invite_status = 'active';

  return v_org_id;
end;
$$;

grant execute on function public.create_clinic_organization(text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
```

---

## 11. Duração por Unidade, Tipos de Atendimento em Configurações e Preços por Modalidade no Financeiro

Adiciona duração padrão por unidade em `professional_units` (`default_duration_minutes`), vínculo opcional de unidades por especialidade em `professional_specialties` (`unit_ids`), configuração completa de Tipos de Atendimento em `services` (`unit_id`, `professional_id`, `billing_origin`, `package_sessions_count`) e tabela diferenciada por forma de pagamento em `financial_price_items` (`method_prices_cents`). Também libera para profissionais ativos a adequação de valores da sua tabela no Financeiro.

> Também disponível em `supabase/migrations/202611300002_service_types_and_method_prices.sql`.

```sql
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
```

---

## 12. Identidade Visual — Logo da Clínica e do Profissional

Permite armazenar o logotipo da clínica/empresa (`organizations.logo_url`) e o logotipo individual opcional do profissional autônomo (`professionals.logo_url`) para exibição no painel lateral, cabeçalhos clínicos e documentos oficiais exportados.

> Também disponível em `supabase/migrations/202612110001_organization_and_professional_logo.sql`.

```sql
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
```

---

## 13. Painel Modular por Perfil (Visão Geral) e Tarefas com Data na Agenda

Habilita a configuração modular dos painéis visíveis por perfil em **Configurações** (`organizations.dashboard_config`) e associa tarefas (`public.todos`) à clínica, a um profissional específico, data e horário opcional para exibição automática na **Agenda** e preparação do resumo diário para alertas.

> Também disponível em `supabase/migrations/202612110002_dashboard_config_and_agenda_tasks.sql`.

```sql
alter table public.organizations
  add column if not exists dashboard_config jsonb not null default '{}'::jsonb;

create table if not exists public.todos (
  id bigint generated by default as identity primary key,
  user_id uuid references auth.users(id) on delete cascade not null default auth.uid(),
  title text not null check (char_length(title) > 0),
  is_complete boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.todos
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;

alter table public.todos
  add column if not exists professional_id uuid references public.professionals(id) on delete set null;

alter table public.todos
  add column if not exists due_date date;

alter table public.todos
  add column if not exists due_time time;

alter table public.todos
  add column if not exists show_on_agenda boolean not null default true;

create index if not exists idx_todos_org_due_date
  on public.todos (organization_id, due_date, is_complete);

create index if not exists idx_todos_prof_due_date
  on public.todos (professional_id, due_date, is_complete);

alter table public.todos enable row level security;

drop policy if exists "Users can view their own todos" on public.todos;
drop policy if exists "Users or org members can view todos" on public.todos;
create policy "Users or org members can view todos"
  on public.todos for select
  using (
    auth.uid() = user_id
    or (organization_id is not null and public.is_org_member(organization_id))
  );

drop policy if exists "Users can insert their own todos" on public.todos;
drop policy if exists "Users or org members can insert todos" on public.todos;
create policy "Users or org members can insert todos"
  on public.todos for insert
  with check (
    auth.uid() = user_id
    or (organization_id is not null and public.is_org_member(organization_id))
  );

drop policy if exists "Users can update their own todos" on public.todos;
drop policy if exists "Users, admins or assigned professionals can update todos" on public.todos;
create policy "Users, admins or assigned professionals can update todos"
  on public.todos for update
  using (
    auth.uid() = user_id
    or (
      organization_id is not null
      and (
        public.is_org_admin(organization_id)
        or exists (
          select 1 from public.professionals p
          where p.id = professional_id
            and p.user_id = auth.uid()
        )
      )
    )
  );

drop policy if exists "Users can delete their own todos" on public.todos;
drop policy if exists "Users or org admins can delete todos" on public.todos;
create policy "Users or org admins can delete todos"
  on public.todos for delete
  using (
    auth.uid() = user_id
    or (organization_id is not null and public.is_org_admin(organization_id))
  );

notify pgrst, 'reload schema';
```



