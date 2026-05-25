create table if not exists pos_sales_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  outlet_id uuid not null references pos_outlets(id) on delete restrict,
  cashier_user_id uuid null references users(id) on delete set null,
  customer_contact_id uuid null references contacts(id) on delete set null,
  order_no text not null,
  status text not null check (status in ('open','processing','completed','void')),
  subtotal numeric(14,2) not null default 0,
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  note text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, order_no)
);

create index if not exists pos_sales_orders_tenant_outlet_created_idx on pos_sales_orders (tenant_id, outlet_id, created_at desc);
create index if not exists pos_sales_orders_tenant_status_created_idx on pos_sales_orders (tenant_id, status, created_at desc);

create table if not exists pos_sales_order_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  order_id uuid not null references pos_sales_orders(id) on delete cascade,
  product_id uuid null references products(id) on delete set null,
  description text not null,
  qty numeric(14,3) not null default 1,
  unit_price numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists pos_sales_order_items_tenant_order_idx on pos_sales_order_items (tenant_id, order_id);

alter table pos_sales_orders enable row level security;
alter table pos_sales_order_items enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'pos_sales_orders' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on pos_sales_orders using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'pos_sales_order_items' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on pos_sales_order_items using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
