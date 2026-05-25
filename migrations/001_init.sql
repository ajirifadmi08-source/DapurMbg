create extension if not exists "pgcrypto";

create table if not exists tenants (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  region_code text null,
  address text null,
  created_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash jsonb not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists user_tenants (
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id, role)
);

create table if not exists departments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create table if not exists positions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create table if not exists employees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_no text not null,
  name text not null,
  nik text null,
  phone text null,
  email text null,
  address text null,
  hire_date date null,
  status text not null default 'active' check (status in ('active','inactive','terminated')),
  department_id uuid null references departments(id),
  position_id uuid null references positions(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, employee_no)
);

create index if not exists employees_tenant_created_at_idx on employees (tenant_id, created_at desc);
create index if not exists employees_tenant_department_idx on employees (tenant_id, department_id);
create index if not exists employees_tenant_position_idx on employees (tenant_id, position_id);

create table if not exists attendance_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  occurred_at timestamptz not null,
  type text not null check (type in ('checkin','checkout')),
  source text null,
  created_at timestamptz not null default now()
);

create index if not exists attendance_events_tenant_employee_occurred_idx
  on attendance_events (tenant_id, employee_id, occurred_at desc);
create index if not exists attendance_events_tenant_occurred_idx
  on attendance_events (tenant_id, occurred_at desc);

create table if not exists employment_contracts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  type text not null default 'monthly' check (type in ('monthly','daily','contract')),
  start_date date not null,
  end_date date null,
  salary_base numeric not null default 0,
  allowances jsonb null,
  created_at timestamptz not null default now()
);

create index if not exists employment_contracts_tenant_employee_idx
  on employment_contracts (tenant_id, employee_id, start_date desc);

create table if not exists payroll_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  period text not null,
  status text not null default 'draft' check (status in ('draft','processed','cancelled')),
  processed_at timestamptz null,
  created_at timestamptz not null default now(),
  unique (tenant_id, period)
);

create index if not exists payroll_runs_tenant_period_idx on payroll_runs (tenant_id, period);

create table if not exists payroll_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  payroll_run_id uuid not null references payroll_runs(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  base_salary numeric not null default 0,
  additions numeric not null default 0,
  deductions numeric not null default 0,
  net_pay numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, payroll_run_id, employee_id)
);

create index if not exists payroll_items_tenant_run_idx on payroll_items (tenant_id, payroll_run_id);

create table if not exists kitchen_shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  shift_date date not null,
  name text not null,
  start_time time not null,
  end_time time not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, shift_date, name)
);

create index if not exists kitchen_shifts_tenant_date_idx on kitchen_shifts (tenant_id, shift_date desc);

create table if not exists ingredients (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  uom text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create index if not exists ingredients_tenant_name_idx on ingredients (tenant_id, name);

create table if not exists inventory_items (
  tenant_id uuid not null references tenants(id) on delete cascade,
  ingredient_id uuid not null references ingredients(id) on delete cascade,
  qty_on_hand numeric not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, ingredient_id)
);

create table if not exists inventory_movements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  ingredient_id uuid not null references ingredients(id) on delete cascade,
  type text not null check (type in ('in','out')),
  qty numeric not null,
  reason text not null,
  created_at timestamptz not null default now()
);

create index if not exists inventory_movements_tenant_created_at_idx on inventory_movements (tenant_id, created_at desc);
create index if not exists inventory_movements_tenant_ingredient_created_at_idx on inventory_movements (tenant_id, ingredient_id, created_at desc);

create table if not exists menu_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create index if not exists menu_items_tenant_name_idx on menu_items (tenant_id, name);

create table if not exists production_batches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  shift_id uuid not null references kitchen_shifts(id) on delete restrict,
  menu_item_id uuid not null references menu_items(id) on delete restrict,
  planned_portions int not null,
  produced_portions int not null default 0,
  status text not null default 'planned' check (status in ('planned','in_progress','completed','cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists production_batches_tenant_created_at_idx on production_batches (tenant_id, created_at desc);
create index if not exists production_batches_tenant_shift_idx on production_batches (tenant_id, shift_id);

create table if not exists beneficiary_sites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  address text null,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create index if not exists beneficiary_sites_tenant_name_idx on beneficiary_sites (tenant_id, name);

create table if not exists deliveries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  batch_id uuid not null references production_batches(id) on delete restrict,
  site_id uuid not null references beneficiary_sites(id) on delete restrict,
  planned_qty int not null,
  delivered_qty int not null default 0,
  delivered_at timestamptz null,
  status text not null default 'planned' check (status in ('planned','in_transit','delivered','failed','cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists deliveries_tenant_created_at_idx on deliveries (tenant_id, created_at desc);
create index if not exists deliveries_tenant_batch_idx on deliveries (tenant_id, batch_id);
create index if not exists deliveries_tenant_site_idx on deliveries (tenant_id, site_id);

alter table departments enable row level security;
alter table positions enable row level security;
alter table employees enable row level security;
alter table attendance_events enable row level security;
alter table employment_contracts enable row level security;
alter table payroll_runs enable row level security;
alter table payroll_items enable row level security;
alter table kitchen_shifts enable row level security;
alter table ingredients enable row level security;
alter table inventory_items enable row level security;
alter table inventory_movements enable row level security;
alter table menu_items enable row level security;
alter table production_batches enable row level security;
alter table beneficiary_sites enable row level security;
alter table deliveries enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'departments' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on departments using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'positions' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on positions using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'employees' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on employees using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'attendance_events' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on attendance_events using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'employment_contracts' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on employment_contracts using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'payroll_runs' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on payroll_runs using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'payroll_items' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on payroll_items using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'kitchen_shifts' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on kitchen_shifts using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'ingredients' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on ingredients using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'inventory_items' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on inventory_items using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'inventory_movements' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on inventory_movements using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'menu_items' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on menu_items using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'production_batches' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on production_batches using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'beneficiary_sites' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on beneficiary_sites using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'deliveries' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on deliveries using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
