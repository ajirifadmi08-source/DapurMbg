create table if not exists fixed_assets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  asset_no text not null,
  name text not null,
  reference text null,
  tag text null,
  purchase_date date not null,
  purchase_cost numeric not null default 0,
  residual_value numeric not null default 0,
  useful_life_months int not null default 60,
  depreciation_method text not null default 'straight_line' check (depreciation_method in ('straight_line')),
  status text not null default 'draft' check (status in ('draft','registered','disposed')),
  disposed_at date null,
  disposed_proceeds numeric not null default 0,
  notes text null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, asset_no)
);

create index if not exists fixed_assets_tenant_status_purchase_idx on fixed_assets (tenant_id, status, purchase_date desc);
create index if not exists fixed_assets_tenant_name_idx on fixed_assets (tenant_id, name);

create table if not exists fixed_asset_depreciations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  asset_id uuid not null references fixed_assets(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  amount numeric not null,
  is_posted boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, asset_id, period_start),
  check (amount >= 0)
);

create index if not exists fixed_asset_depr_tenant_asset_idx on fixed_asset_depreciations (tenant_id, asset_id);
create index if not exists fixed_asset_depr_tenant_period_idx on fixed_asset_depreciations (tenant_id, period_start desc);

alter table fixed_assets enable row level security;
alter table fixed_asset_depreciations enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'fixed_assets' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on fixed_assets using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'fixed_asset_depreciations' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on fixed_asset_depreciations using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
