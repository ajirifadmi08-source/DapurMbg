alter table expense_bills
  add column if not exists tag text null;

alter table expense_bills
  add column if not exists message text null;

