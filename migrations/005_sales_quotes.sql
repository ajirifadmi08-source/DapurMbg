create table if not exists sales_quotes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  quote_no text not null,
  contact_id uuid not null references contacts(id) on delete restrict,
  reference text null,
  valid_until date null,
  status text not null default 'draft' check (status in ('draft','sent','rejected','accepted','completed','partially_ordered','cancelled')),
  total numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, quote_no)
);

create index if not exists sales_quotes_tenant_created_at_idx on sales_quotes (tenant_id, created_at desc);
create index if not exists sales_quotes_tenant_status_created_at_idx on sales_quotes (tenant_id, status, created_at desc);
create index if not exists sales_quotes_tenant_contact_idx on sales_quotes (tenant_id, contact_id);

alter table sales_quotes enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'sales_quotes' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on sales_quotes using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
