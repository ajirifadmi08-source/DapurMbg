create table if not exists hrms_kitchens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  address text null,
  latitude double precision null,
  longitude double precision null,
  geofence_radius_m integer not null default 150,
  timezone text not null default 'Asia/Jakarta',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists hrms_kitchens_tenant_active_idx on hrms_kitchens (tenant_id, is_active);
create index if not exists hrms_kitchens_tenant_code_idx on hrms_kitchens (tenant_id, code);

create table if not exists hrms_employee_kitchen_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  position_title text null,
  is_primary boolean not null default false,
  start_date date not null default current_date,
  end_date date null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hrms_emp_kitchen_assign_tenant_kitchen_idx on hrms_employee_kitchen_assignments (tenant_id, kitchen_id);
create index if not exists hrms_emp_kitchen_assign_tenant_employee_idx on hrms_employee_kitchen_assignments (tenant_id, employee_id);
create index if not exists hrms_emp_kitchen_assign_tenant_kitchen_employee_idx on hrms_employee_kitchen_assignments (tenant_id, kitchen_id, employee_id);

create table if not exists hrms_kitchen_shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  name text not null,
  start_time time not null,
  end_time time not null,
  break_minutes integer not null default 0,
  grace_minutes integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, kitchen_id, name)
);

create index if not exists hrms_kitchen_shifts_tenant_kitchen_active_idx on hrms_kitchen_shifts (tenant_id, kitchen_id, is_active);

create table if not exists hrms_attendance_logs (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  shift_id uuid null references hrms_kitchen_shifts(id) on delete set null,
  event_type text not null check (event_type in ('clock_in','clock_out')),
  occurred_at timestamptz not null,
  source text not null default 'mobile' check (source in ('mobile','biometric','import')),
  device_id text null,
  latitude double precision null,
  longitude double precision null,
  accuracy_m double precision null,
  geo_verified boolean not null default false,
  geo_distance_m double precision null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists hrms_att_logs_tenant_kitchen_ts_idx on hrms_attendance_logs (tenant_id, kitchen_id, occurred_at desc);
create index if not exists hrms_att_logs_tenant_employee_ts_idx on hrms_attendance_logs (tenant_id, employee_id, occurred_at desc);
create index if not exists hrms_att_logs_tenant_kitchen_employee_ts_idx on hrms_attendance_logs (tenant_id, kitchen_id, employee_id, occurred_at desc);
create index if not exists hrms_att_logs_tenant_shift_ts_idx on hrms_attendance_logs (tenant_id, shift_id, occurred_at desc);

create table if not exists hrms_payroll_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  status text not null default 'draft' check (status in ('draft','processing','completed','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, kitchen_id, period_start, period_end)
);

create index if not exists hrms_payroll_runs_tenant_kitchen_period_idx on hrms_payroll_runs (tenant_id, kitchen_id, period_end desc);
create index if not exists hrms_payroll_runs_tenant_period_idx on hrms_payroll_runs (tenant_id, period_start desc, period_end desc);

create table if not exists hrms_payroll_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  payroll_run_id uuid not null references hrms_payroll_runs(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  shift_count integer not null default 0,
  overtime_minutes integer not null default 0,
  base_salary numeric(14,2) not null default 0,
  allowances jsonb not null default '{}'::jsonb,
  deductions jsonb not null default '{}'::jsonb,
  gross_pay numeric(14,2) not null default 0,
  net_pay numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, payroll_run_id, employee_id)
);

create index if not exists hrms_payroll_items_tenant_run_idx on hrms_payroll_items (tenant_id, payroll_run_id);
create index if not exists hrms_payroll_items_tenant_employee_idx on hrms_payroll_items (tenant_id, employee_id);
create index if not exists hrms_payroll_items_tenant_kitchen_idx on hrms_payroll_items (tenant_id, kitchen_id);

alter table hrms_kitchens enable row level security;
alter table hrms_employee_kitchen_assignments enable row level security;
alter table hrms_kitchen_shifts enable row level security;
alter table hrms_attendance_logs enable row level security;
alter table hrms_payroll_runs enable row level security;
alter table hrms_payroll_items enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_kitchens' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_kitchens using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_employee_kitchen_assignments' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_employee_kitchen_assignments using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_kitchen_shifts' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_kitchen_shifts using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_attendance_logs' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_attendance_logs using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_payroll_runs' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_payroll_runs using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_payroll_items' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_payroll_items using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
