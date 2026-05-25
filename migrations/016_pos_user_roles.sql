create table if not exists pos_user_roles (
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('owner','manager','cashier')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create index if not exists pos_user_roles_tenant_role_idx on pos_user_roles (tenant_id, role);

alter table pos_user_roles enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'pos_user_roles' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on pos_user_roles using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
