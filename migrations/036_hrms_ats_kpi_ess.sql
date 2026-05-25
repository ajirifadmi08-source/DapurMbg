create table if not exists hrms_job_posts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kitchen_id uuid null references hrms_kitchens(id) on delete set null,
  title text not null,
  description text null,
  channel text not null default 'internal',
  status text not null default 'open' check (status in ('draft','open','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hrms_job_posts_tenant_status_idx on hrms_job_posts (tenant_id, status, created_at desc);
create index if not exists hrms_job_posts_tenant_kitchen_idx on hrms_job_posts (tenant_id, kitchen_id, created_at desc);

create table if not exists hrms_offer_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  candidate_id uuid not null references hrms_candidates(id) on delete cascade,
  to_email text null,
  token text not null,
  expires_at timestamptz not null,
  status text not null default 'active' check (status in ('active','revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, candidate_id)
);

create index if not exists hrms_offer_links_tenant_exp_idx on hrms_offer_links (tenant_id, expires_at);

create table if not exists hrms_kpi_periods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  name text not null,
  status text not null default 'draft' check (status in ('draft','submitted','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, kitchen_id, period_start, period_end)
);

create index if not exists hrms_kpi_periods_tenant_kitchen_idx on hrms_kpi_periods (tenant_id, kitchen_id, period_end desc);

create table if not exists hrms_kpi_scores (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  period_id uuid not null references hrms_kpi_periods(id) on delete cascade,
  metrics jsonb not null default '{}'::jsonb,
  overall_score numeric(6,2) not null default 0,
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, period_id)
);

create table if not exists hrms_feedback_360 (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  period_id uuid not null references hrms_kpi_periods(id) on delete cascade,
  from_employee_id uuid null references employees(id) on delete set null,
  from_user_id uuid null references users(id) on delete set null,
  to_employee_id uuid not null references employees(id) on delete cascade,
  rating integer not null default 0,
  feedback text not null,
  created_at timestamptz not null default now()
);

create index if not exists hrms_feedback_360_tenant_period_idx on hrms_feedback_360 (tenant_id, period_id, created_at desc);

create table if not exists hrms_employee_portal_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  token text not null,
  expires_at timestamptz not null,
  created_by_user_id uuid null references users(id) on delete set null,
  last_used_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id)
);

create index if not exists hrms_employee_portal_links_exp_idx on hrms_employee_portal_links (tenant_id, expires_at);

create table if not exists hrms_employee_issues (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  kitchen_id uuid null references hrms_kitchens(id) on delete set null,
  title text not null,
  description text not null,
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hrms_employee_issues_tenant_status_idx on hrms_employee_issues (tenant_id, status, created_at desc);

alter table hrms_job_posts enable row level security;
alter table hrms_offer_links enable row level security;
alter table hrms_kpi_periods enable row level security;
alter table hrms_kpi_scores enable row level security;
alter table hrms_feedback_360 enable row level security;
alter table hrms_employee_portal_links enable row level security;
alter table hrms_employee_issues enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_job_posts' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_job_posts using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_offer_links' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_offer_links using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_kpi_periods' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_kpi_periods using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_kpi_scores' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_kpi_scores using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_feedback_360' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_feedback_360 using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_employee_portal_links' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_employee_portal_links using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_employee_issues' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_employee_issues using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;

