alter table pos_ojek_online_fees
  add column if not exists fee_kind text not null default 'markup';

do $$
begin
  if not exists (
    select 1
    from information_schema.table_constraints
    where table_name = 'pos_ojek_online_fees'
      and constraint_type = 'CHECK'
      and constraint_name = 'pos_ojek_online_fees_fee_kind_check'
  ) then
    alter table pos_ojek_online_fees
      add constraint pos_ojek_online_fees_fee_kind_check check (fee_kind in ('markup','discount'));
  end if;
exception when others then
  null;
end $$;
