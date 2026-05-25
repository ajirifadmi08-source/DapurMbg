create table if not exists pos_settings (
  tenant_id uuid not null references tenants(id) on delete cascade,
  outlet_id uuid not null references pos_outlets(id) on delete cascade,
  custom_product_id uuid null references products(id) on delete set null,
  default_customer_contact_id uuid null references contacts(id) on delete set null,
  default_send_funds_account_id uuid null references chart_accounts(id) on delete set null,
  default_receive_funds_account_id uuid null references chart_accounts(id) on delete set null,
  default_open_shift_account_id uuid null references chart_accounts(id) on delete set null,
  default_close_shift_account_id uuid null references chart_accounts(id) on delete set null,
  default_payment_account_id uuid null references chart_accounts(id) on delete set null,
  sales_tag text null,
  service_charge_product_id uuid null references products(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, outlet_id)
);

create index if not exists pos_settings_tenant_outlet_idx on pos_settings (tenant_id, outlet_id);

create table if not exists pos_ojek_online_fees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  outlet_id uuid not null references pos_outlets(id) on delete cascade,
  name text not null,
  price_type text not null check (price_type in ('fixed','percent')),
  amount numeric(14,2) not null default 0,
  product_id uuid null references products(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pos_ojek_online_fees_tenant_outlet_idx on pos_ojek_online_fees (tenant_id, outlet_id);
create index if not exists pos_ojek_online_fees_tenant_active_idx on pos_ojek_online_fees (tenant_id, is_active);

alter table pos_settings enable row level security;
alter table pos_ojek_online_fees enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'pos_settings' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on pos_settings using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'pos_ojek_online_fees' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on pos_ojek_online_fees using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
