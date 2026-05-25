do $$
begin
  if exists (
    select 1
    from information_schema.table_constraints
    where table_name = 'contacts'
      and constraint_type = 'CHECK'
      and constraint_name = 'contacts_type_check'
  ) then
    alter table contacts drop constraint contacts_type_check;
  end if;
exception when others then
  null;
end $$;

alter table contacts
  add constraint contacts_type_check check (type in ('customer','vendor','employee','investor','other'));

alter table contacts
  add column if not exists company text null;

create index if not exists contacts_tenant_company_idx on contacts (tenant_id, company);
