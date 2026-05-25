alter table invoices
  add column if not exists terms_code text null;

alter table invoices
  add column if not exists warehouse_id uuid null references warehouses(id) on delete set null;

create index if not exists invoices_tenant_warehouse_idx on invoices (tenant_id, warehouse_id);
