create table if not exists warehouses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  is_system boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists warehouses_tenant_active_name_idx on warehouses (tenant_id, is_active, name);

create table if not exists product_warehouse_stocks (
  tenant_id uuid not null references tenants(id) on delete cascade,
  warehouse_id uuid not null references warehouses(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  qty numeric not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, warehouse_id, product_id),
  check (qty >= 0)
);

create index if not exists product_warehouse_stocks_tenant_product_idx on product_warehouse_stocks (tenant_id, product_id);
create index if not exists product_warehouse_stocks_tenant_warehouse_idx on product_warehouse_stocks (tenant_id, warehouse_id);

alter table warehouses enable row level security;
alter table product_warehouse_stocks enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'warehouses' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on warehouses using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'product_warehouse_stocks' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on product_warehouse_stocks using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
