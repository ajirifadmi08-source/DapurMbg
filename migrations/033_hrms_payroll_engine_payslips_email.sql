create table if not exists hrms_employee_payroll_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  base_salary_monthly numeric not null default 0,
  fixed_allowance numeric not null default 0,
  fixed_deduction numeric not null default 0,
  per_shift numeric null,
  food_incentive_per_shift numeric null,
  overtime_per_hour numeric null,
  currency text not null default 'IDR',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id)
);

create index if not exists hrms_emp_pay_prof_tenant_active_idx on hrms_employee_payroll_profiles (tenant_id, is_active);

alter table hrms_employee_payroll_profiles enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_employee_payroll_profiles' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_employee_payroll_profiles using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;

create table if not exists hrms_payslip_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  payroll_run_id uuid not null references hrms_payroll_runs(id) on delete cascade,
  payroll_item_id uuid not null references hrms_payroll_items(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  to_email text null,
  token text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, payroll_item_id)
);

create index if not exists hrms_payslip_links_run_idx on hrms_payslip_links (tenant_id, payroll_run_id);
create index if not exists hrms_payslip_links_exp_idx on hrms_payslip_links (expires_at);

create table if not exists hrms_email_outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  payroll_run_id uuid null references hrms_payroll_runs(id) on delete set null,
  payroll_item_id uuid null references hrms_payroll_items(id) on delete set null,
  to_email text not null,
  subject text not null,
  html_body text not null,
  status text not null default 'queued',
  error text null,
  created_at timestamptz not null default now(),
  sent_at timestamptz null,
  updated_at timestamptz not null default now()
);

create index if not exists hrms_email_outbox_status_idx on hrms_email_outbox (tenant_id, status, created_at);
create unique index if not exists hrms_email_outbox_item_email_uq
on hrms_email_outbox (tenant_id, payroll_item_id, to_email);

