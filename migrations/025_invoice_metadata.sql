alter table invoices
  add column if not exists reference text null;

alter table invoices
  add column if not exists tag text null;

alter table invoices
  add column if not exists sales_person text null;

alter table invoices
  add column if not exists note text null;

alter table invoices
  add column if not exists message text null;

alter table invoices
  add column if not exists ship_to text null;

alter table invoices
  add column if not exists carrier text null;

