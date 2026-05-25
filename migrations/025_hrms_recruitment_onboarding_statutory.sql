create table if not exists hrms_candidates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  full_name text not null,
  phone text null,
  email text null,
  role text not null check (role in ('kru','koki')),
  desired_kitchen_id uuid null references hrms_kitchens(id) on delete set null,
  status text not null default 'applied'
    check (status in ('applied','screening','interview','offered','hired','rejected')),
  notes text null,
  hired_employee_id uuid null references employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hrms_candidates_tenant_status_idx on hrms_candidates (tenant_id, status, created_at desc);
create index if not exists hrms_candidates_tenant_role_idx on hrms_candidates (tenant_id, role, created_at desc);
create index if not exists hrms_candidates_tenant_name_idx on hrms_candidates (tenant_id, full_name);

create table if not exists hrms_onboarding_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  code text not null,
  label text not null,
  status text not null default 'pending' check (status in ('pending','done','na')),
  due_date date null,
  completed_at timestamptz null,
  note text null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id, code)
);

create index if not exists hrms_onboarding_items_tenant_employee_idx on hrms_onboarding_items (tenant_id, employee_id, created_at desc);
create index if not exists hrms_onboarding_items_tenant_status_idx on hrms_onboarding_items (tenant_id, status, created_at desc);

create table if not exists hrms_employee_statutory_profiles (
  employee_id uuid primary key references employees(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  npwp text null,
  bpjs_kesehatan_no text null,
  bpjs_ketenagakerjaan_no text null,
  ptkp_status text not null default 'TK0',
  pph21_rate_pct numeric(6,3) not null default 5,
  bpjs_kes_employee_pct numeric(6,3) not null default 1,
  bpjs_kes_employer_pct numeric(6,3) not null default 4,
  bpjs_tk_employee_pct numeric(6,3) not null default 2,
  bpjs_tk_employer_pct numeric(6,3) not null default 3.7,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id)
);

create index if not exists hrms_emp_statutory_tenant_idx on hrms_employee_statutory_profiles (tenant_id, employee_id);
create index if not exists hrms_emp_statutory_tenant_npwp_idx on hrms_employee_statutory_profiles (tenant_id, npwp);

create table if not exists hrms_payroll_configs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  per_shift numeric(14,2) not null default 80000,
  food_incentive numeric(14,2) not null default 5000,
  overtime_per_hour numeric(14,2) not null default 15000,
  default_shift_minutes integer not null default 480,
  currency text not null default 'IDR',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, kitchen_id)
);

create index if not exists hrms_payroll_configs_tenant_kitchen_idx on hrms_payroll_configs (tenant_id, kitchen_id);

alter table hrms_candidates enable row level security;
alter table hrms_onboarding_items enable row level security;
alter table hrms_employee_statutory_profiles enable row level security;
alter table hrms_payroll_configs enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_candidates' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_candidates using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_onboarding_items' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_onboarding_items using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_employee_statutory_profiles' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_employee_statutory_profiles using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_payroll_configs' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_payroll_configs using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
