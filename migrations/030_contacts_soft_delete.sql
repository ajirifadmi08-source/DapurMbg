alter table contacts
  add column if not exists is_active boolean not null default true;

create index if not exists contacts_tenant_active_name_idx on contacts (tenant_id, is_active, name);
