create table if not exists pos_outlets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  address text null,
  phone text null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists pos_outlets_tenant_active_name_idx on pos_outlets (tenant_id, is_active, name);

alter table pos_outlets enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'pos_outlets' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on pos_outlets using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
