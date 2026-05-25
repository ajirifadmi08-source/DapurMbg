create table if not exists attachments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  source_type text not null check (source_type in ('invoice','expense','product','contact','fixed_asset','company')),
  source_id uuid null,
  file_name text not null,
  mime_type text not null,
  size_bytes int not null,
  storage_key text not null,
  created_at timestamptz not null default now()
);

create index if not exists attachments_tenant_source_idx on attachments (tenant_id, source_type, source_id, created_at desc);
create index if not exists attachments_tenant_created_at_idx on attachments (tenant_id, created_at desc);
create index if not exists attachments_tenant_storage_key_idx on attachments (tenant_id, storage_key);

alter table products
  add column if not exists image_attachment_id uuid null references attachments(id) on delete set null;

alter table contacts
  add column if not exists photo_attachment_id uuid null references attachments(id) on delete set null;

alter table fixed_assets
  add column if not exists image_attachment_id uuid null references attachments(id) on delete set null;

alter table attachments enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'attachments' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on attachments using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;
