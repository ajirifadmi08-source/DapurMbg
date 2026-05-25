create table if not exists hrms_employee_profiles (
  employee_id uuid primary key references employees(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  role_code text null,
  nik text null,
  address text null,
  emergency_contact_name text null,
  emergency_contact_phone text null,
  notes text null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hrms_employee_profiles_tenant_employee_idx on hrms_employee_profiles (tenant_id, employee_id);
create index if not exists hrms_employee_profiles_tenant_role_idx on hrms_employee_profiles (tenant_id, role_code);

create table if not exists hrms_employee_certifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  name text not null,
  issuer text null,
  certificate_no text null,
  issued_date date null,
  expiry_date date null,
  file_url text null,
  notes text null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hrms_emp_cert_tenant_employee_idx on hrms_employee_certifications (tenant_id, employee_id);
create index if not exists hrms_emp_cert_tenant_expiry_idx on hrms_employee_certifications (tenant_id, expiry_date);

create table if not exists hrms_kitchen_org_nodes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  code text null,
  title text not null,
  parent_id uuid null references hrms_kitchen_org_nodes(id) on delete set null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, kitchen_id, code)
);

create index if not exists hrms_org_nodes_tenant_kitchen_idx on hrms_kitchen_org_nodes (tenant_id, kitchen_id);
create index if not exists hrms_org_nodes_tenant_parent_idx on hrms_kitchen_org_nodes (tenant_id, parent_id);

alter table hrms_employee_kitchen_assignments
  add column if not exists org_node_id uuid null references hrms_kitchen_org_nodes(id) on delete set null;

create index if not exists hrms_emp_kitchen_assign_org_node_idx on hrms_employee_kitchen_assignments (tenant_id, org_node_id);

alter table hrms_employee_profiles enable row level security;
alter table hrms_employee_certifications enable row level security;
alter table hrms_kitchen_org_nodes enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_employee_profiles' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_employee_profiles using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_employee_certifications' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_employee_certifications using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_kitchen_org_nodes' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_kitchen_org_nodes using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;

