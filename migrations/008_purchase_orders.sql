create table if not exists purchase_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  order_no text not null,
  contact_id uuid not null references contacts(id) on delete restrict,
  reference text null,
  due_date date null,
  status text not null default 'approved' check (status in ('draft','approved','partially_received','completed','cancelled')),
  total numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, order_no)
);

create index if not exists purchase_orders_tenant_created_at_idx on purchase_orders (tenant_id, created_at desc);
create index if not exists purchase_orders_tenant_status_created_at_idx on purchase_orders (tenant_id, status, created_at desc);
create index if not exists purchase_orders_tenant_contact_idx on purchase_orders (tenant_id, contact_id);

alter table purchase_orders enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_orders' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on purchase_orders using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
