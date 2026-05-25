create table if not exists chart_accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  type text not null check (type in ('asset','liability','equity','revenue','expense')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists chart_accounts_tenant_type_idx on chart_accounts (tenant_id, type);
create index if not exists chart_accounts_tenant_name_idx on chart_accounts (tenant_id, name);

create table if not exists account_defaults (
  tenant_id uuid not null references tenants(id) on delete cascade,
  key text not null,
  account_id uuid not null references chart_accounts(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (tenant_id, key)
);

create table if not exists journal_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  entry_date date not null,
  memo text null,
  source_type text null,
  source_id uuid null,
  posted_at timestamptz not null default now(),
  created_by uuid null references users(id),
  created_at timestamptz not null default now()
);

create index if not exists journal_entries_tenant_date_idx on journal_entries (tenant_id, entry_date desc);
create index if not exists journal_entries_tenant_source_idx on journal_entries (tenant_id, source_type, source_id);

create table if not exists journal_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  entry_id uuid not null references journal_entries(id) on delete cascade,
  account_id uuid not null references chart_accounts(id) on delete restrict,
  description text null,
  debit numeric not null default 0,
  credit numeric not null default 0,
  created_at timestamptz not null default now(),
  check (
    (debit > 0 and credit = 0)
    or (credit > 0 and debit = 0)
  )
);

create index if not exists journal_lines_tenant_entry_idx on journal_lines (tenant_id, entry_id);
create index if not exists journal_lines_tenant_account_idx on journal_lines (tenant_id, account_id);

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  type text not null check (type in ('customer','vendor')),
  name text not null,
  email text null,
  phone text null,
  address text null,
  created_at timestamptz not null default now()
);

create index if not exists contacts_tenant_type_name_idx on contacts (tenant_id, type, name);

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  type text not null check (type in ('sales','purchase')),
  contact_id uuid not null references contacts(id) on delete restrict,
  invoice_no text not null,
  issue_date date not null,
  due_date date null,
  status text not null default 'draft' check (status in ('draft','issued','paid','cancelled')),
  currency text not null default 'IDR',
  subtotal numeric not null default 0,
  tax_total numeric not null default 0,
  total numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, type, invoice_no)
);

create index if not exists invoices_tenant_status_date_idx on invoices (tenant_id, status, issue_date desc);
create index if not exists invoices_tenant_contact_idx on invoices (tenant_id, contact_id);

create table if not exists invoice_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  invoice_id uuid not null references invoices(id) on delete cascade,
  description text not null,
  qty numeric not null,
  unit_price numeric not null,
  tax_rate numeric not null default 0,
  line_total numeric not null default 0,
  created_at timestamptz not null default now(),
  check (qty > 0),
  check (unit_price >= 0),
  check (tax_rate >= 0)
);

create index if not exists invoice_items_tenant_invoice_idx on invoice_items (tenant_id, invoice_id);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  invoice_id uuid not null references invoices(id) on delete cascade,
  paid_at timestamptz not null default now(),
  amount numeric not null,
  method text null,
  reference text null,
  created_at timestamptz not null default now(),
  check (amount > 0)
);

create index if not exists payments_tenant_invoice_idx on payments (tenant_id, invoice_id);
create index if not exists payments_tenant_paid_at_idx on payments (tenant_id, paid_at desc);

alter table chart_accounts enable row level security;
alter table account_defaults enable row level security;
alter table journal_entries enable row level security;
alter table journal_lines enable row level security;
alter table contacts enable row level security;
alter table invoices enable row level security;
alter table invoice_items enable row level security;
alter table payments enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'chart_accounts' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on chart_accounts using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'account_defaults' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on account_defaults using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'journal_entries' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on journal_entries using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'journal_lines' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on journal_lines using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'contacts' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on contacts using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'invoices' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on invoices using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'invoice_items' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on invoice_items using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'payments' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on payments using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
