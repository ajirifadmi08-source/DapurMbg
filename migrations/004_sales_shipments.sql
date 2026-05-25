create table if not exists sales_shipments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  shipment_no text not null,
  contact_id uuid not null references contacts(id) on delete restrict,
  reference_invoice_id uuid null references invoices(id) on delete set null,
  ship_date date null,
  status text not null default 'open' check (status in ('open','completed','shipped','cancelled')),
  created_at timestamptz not null default now(),
  unique (tenant_id, shipment_no)
);

create index if not exists sales_shipments_tenant_created_at_idx on sales_shipments (tenant_id, created_at desc);
create index if not exists sales_shipments_tenant_status_created_at_idx on sales_shipments (tenant_id, status, created_at desc);
create index if not exists sales_shipments_tenant_contact_idx on sales_shipments (tenant_id, contact_id);
create index if not exists sales_shipments_tenant_reference_invoice_idx on sales_shipments (tenant_id, reference_invoice_id);

alter table sales_shipments enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'sales_shipments' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on sales_shipments using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
