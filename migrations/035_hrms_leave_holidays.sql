create table if not exists hrms_holidays (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  date date not null,
  name text not null,
  is_national boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, date, name)
);

create index if not exists hrms_holidays_tenant_date_idx on hrms_holidays (tenant_id, date);

create table if not exists hrms_leave_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  is_paid boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists hrms_leave_types_tenant_active_idx on hrms_leave_types (tenant_id, is_active);

create table if not exists hrms_leave_policies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  leave_type_id uuid not null references hrms_leave_types(id) on delete cascade,
  year integer not null,
  yearly_quota_days numeric(10,2) not null default 12,
  allow_carry_over boolean not null default false,
  carry_over_max_days numeric(10,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, leave_type_id, year)
);

create index if not exists hrms_leave_policies_tenant_year_idx on hrms_leave_policies (tenant_id, year);

create table if not exists hrms_leave_balances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  leave_type_id uuid not null references hrms_leave_types(id) on delete cascade,
  year integer not null,
  allocated_days numeric(10,2) not null default 0,
  used_days numeric(10,2) not null default 0,
  remaining_days numeric(10,2) not null default 0,
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id, leave_type_id, year)
);

create index if not exists hrms_leave_balances_tenant_employee_idx on hrms_leave_balances (tenant_id, employee_id, year);

create table if not exists hrms_leave_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  leave_type_id uuid not null references hrms_leave_types(id) on delete restrict,
  start_date date not null,
  end_date date not null,
  requested_days numeric(10,2) not null default 0,
  reason text null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  submitted_at timestamptz not null default now(),
  decided_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hrms_leave_requests_tenant_status_idx on hrms_leave_requests (tenant_id, status, submitted_at desc);
create index if not exists hrms_leave_requests_tenant_employee_idx on hrms_leave_requests (tenant_id, employee_id, submitted_at desc);
create index if not exists hrms_leave_requests_tenant_kitchen_idx on hrms_leave_requests (tenant_id, kitchen_id, submitted_at desc);

create table if not exists hrms_leave_approvals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  request_id uuid not null references hrms_leave_requests(id) on delete cascade,
  step integer not null,
  role_code text not null,
  approver_user_id uuid null references users(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  note text null,
  acted_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, request_id, step)
);

create index if not exists hrms_leave_approvals_tenant_req_idx on hrms_leave_approvals (tenant_id, request_id, step);

alter table hrms_holidays enable row level security;
alter table hrms_leave_types enable row level security;
alter table hrms_leave_policies enable row level security;
alter table hrms_leave_balances enable row level security;
alter table hrms_leave_requests enable row level security;
alter table hrms_leave_approvals enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_holidays' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_holidays using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_leave_types' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_leave_types using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_leave_policies' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_leave_policies using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_leave_balances' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_leave_balances using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_leave_requests' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_leave_requests using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_leave_approvals' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_leave_approvals using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;

