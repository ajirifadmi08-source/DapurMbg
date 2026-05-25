alter table invoices
  add column if not exists shipping_cost numeric not null default 0;

alter table invoices
  add column if not exists fee_cost numeric not null default 0;

alter table invoices
  add column if not exists deduction numeric not null default 0;

alter table invoices
  add column if not exists down_payment numeric not null default 0;

