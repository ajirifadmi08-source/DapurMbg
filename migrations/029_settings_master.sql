create table if not exists tenant_settings (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  company_name text null,
  company_logo_attachment_id uuid null references attachments(id) on delete set null,
  invoice_prefix text not null default 'INV-',
  purchase_invoice_prefix text not null default 'PI-',
  next_invoice_seq int not null default 1,
  next_purchase_invoice_seq int not null default 1,
  lock_date date null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists payment_terms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  days int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  check (days >= 0)
);

create table if not exists tax_rates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  rate_pct numeric not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  check (rate_pct >= 0)
);

create table if not exists tags (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  scope text not null default 'all' check (scope in ('all','sales','purchase','expense','product','contact','fixed_asset')),
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, scope, name)
);

alter table tenant_settings enable row level security;
alter table payment_terms enable row level security;
alter table tax_rates enable row level security;
alter table tags enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'tenant_settings' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on tenant_settings using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'payment_terms' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on payment_terms using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'tax_rates' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on tax_rates using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'tags' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on tags using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
