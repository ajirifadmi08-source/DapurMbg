do $$
begin
  create table if not exists contact_groups (
    id uuid primary key default gen_random_uuid(),
    tenant_id uuid not null references tenants(id) on delete cascade,
    name text not null,
    scope_type text not null default 'all' check (scope_type in ('all','customer','vendor','employee','investor','other')),
    sort_order integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (tenant_id, name)
  );
exception when others then
  null;
end $$;

do $$
begin
  alter table contacts
    add column if not exists group_id uuid null;
exception when others then
  null;
end $$;

do $$
begin
  if not exists (
    select 1
    from information_schema.table_constraints
    where table_name = 'contacts'
      and constraint_name = 'contacts_group_id_fkey'
  ) then
    alter table contacts
      add constraint contacts_group_id_fkey
      foreign key (group_id)
      references contact_groups(id)
      on delete set null;
  end if;
exception when others then
  null;
end $$;

create index if not exists contact_groups_tenant_sort_idx on contact_groups (tenant_id, sort_order, name);
create index if not exists contacts_tenant_group_idx on contacts (tenant_id, group_id);
