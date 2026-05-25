create table if not exists expense_bills (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  bill_no text not null,
  contact_id uuid not null references contacts(id) on delete restrict,
  reference text null,
  bill_date date not null,
  due_date date null,
  status text not null default 'draft' check (status in ('draft','issued','paid','cancelled')),
  total numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, bill_no)
);

create index if not exists expense_bills_tenant_status_date_idx on expense_bills (tenant_id, status, bill_date desc);
create index if not exists expense_bills_tenant_contact_idx on expense_bills (tenant_id, contact_id);

create table if not exists expense_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  bill_id uuid not null references expense_bills(id) on delete cascade,
  paid_at timestamptz not null default now(),
  amount numeric not null,
  method text null,
  reference text null,
  created_at timestamptz not null default now(),
  check (amount > 0)
);

create index if not exists expense_payments_tenant_bill_idx on expense_payments (tenant_id, bill_id);
create index if not exists expense_payments_tenant_paid_at_idx on expense_payments (tenant_id, paid_at desc);

alter table expense_bills enable row level security;
alter table expense_payments enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'expense_bills' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on expense_bills using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'expense_payments' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on expense_payments using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
