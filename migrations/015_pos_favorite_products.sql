create table if not exists pos_favorite_products (
  tenant_id uuid not null references tenants(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  position int not null default 1,
  created_at timestamptz not null default now(),
  primary key (tenant_id, product_id),
  check (position >= 1)
);

create index if not exists pos_favorite_products_tenant_position_idx on pos_favorite_products (tenant_id, position asc);

alter table pos_favorite_products enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'pos_favorite_products' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on pos_favorite_products using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
