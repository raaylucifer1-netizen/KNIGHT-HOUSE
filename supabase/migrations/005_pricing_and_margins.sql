-- Phase 4: Full Pricing & Margin Tracking (CP, MRP, SP, Discount, Profit)

alter table materials
  add column if not exists cost_price numeric(12,2) check (cost_price is null or cost_price >= 0);

alter table stock_ledger
  add column if not exists unit_cost numeric(12,2) check (unit_cost is null or unit_cost >= 0);

alter table sales_items
  add column if not exists cost_price numeric(12,2) not null default 0 check (cost_price >= 0),
  add column if not exists mrp numeric(12,2) not null default 0 check (mrp >= 0),
  add column if not exists discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  add column if not exists profit numeric(12,2) not null default 0;
