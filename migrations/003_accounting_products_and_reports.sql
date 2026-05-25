create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  type text not null default 'product' check (type in ('product','service')),
  sku text null,
  name text not null,
  sell_price numeric not null default 0,
  buy_price numeric not null default 0,
  income_account_id uuid null references chart_accounts(id) on delete restrict,
  expense_account_id uuid null references chart_accounts(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, sku)
);

create index if not exists products_tenant_name_idx on products (tenant_id, name);
create index if not exists products_tenant_type_idx on products (tenant_id, type);

alter table invoice_items
  add column if not exists product_id uuid null references products(id) on delete set null;
alter table invoice_items
  add column if not exists account_id uuid null references chart_accounts(id) on delete restrict;

create index if not exists invoice_items_tenant_product_idx on invoice_items (tenant_id, product_id);
create index if not exists invoice_items_tenant_account_idx on invoice_items (tenant_id, account_id);

alter table products enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'products' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on products using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
