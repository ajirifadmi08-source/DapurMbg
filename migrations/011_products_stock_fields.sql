alter table products
  add column if not exists category text null;

alter table products
  add column if not exists unit text null;

alter table products
  add column if not exists stock_qty numeric not null default 0;

alter table products
  add column if not exists hpp numeric not null default 0;

create index if not exists products_tenant_category_idx on products (tenant_id, category);
