create table if not exists hrms_biometric_devices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  kitchen_id uuid not null references hrms_kitchens(id) on delete cascade,
  code text not null,
  name text not null,
  vendor text null,
  api_key_hash text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists hrms_bio_dev_tenant_kitchen_idx on hrms_biometric_devices (tenant_id, kitchen_id);
create index if not exists hrms_bio_dev_tenant_active_idx on hrms_biometric_devices (tenant_id, is_active);

alter table hrms_biometric_devices enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'hrms_biometric_devices' and policyname = 'tenant_isolation'
  ) then
    create policy tenant_isolation on hrms_biometric_devices using (tenant_id = current_setting('app.tenant_id', true)::uuid);
  end if;
end $$;

create unique index if not exists hrms_att_logs_dedup_idx
on hrms_attendance_logs (
  tenant_id,
  kitchen_id,
  employee_id,
  occurred_at,
  event_type,
  source,
  (coalesce(device_id, ''))
);

