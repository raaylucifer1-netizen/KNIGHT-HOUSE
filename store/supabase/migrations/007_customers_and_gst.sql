-- Phase 6: Customer Profiles (by Phone), GST (CGST/SGST), Extra Charges & Receipt Support

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,
  name text,
  visits_count int not null default 0,
  total_spent numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  last_visit_at timestamptz
);

create index if not exists idx_customers_phone on customers (phone);
alter table customers enable row level security;
create policy read_customers on customers for select to authenticated using (true);

alter table materials
  add column if not exists gst_rate numeric(5,2) not null default 0 check (gst_rate >= 0 and gst_rate <= 100),
  add column if not exists hsn_code text;

alter table sales_invoices
  add column if not exists customer_id uuid references customers(id),
  add column if not exists taxable_amount numeric(12,2) not null default 0,
  add column if not exists cgst_amount numeric(12,2) not null default 0,
  add column if not exists sgst_amount numeric(12,2) not null default 0,
  add column if not exists extra_charges numeric(12,2) not null default 0 check (extra_charges >= 0);

alter table sales_items
  add column if not exists gst_rate numeric(5,2) not null default 0,
  add column if not exists cgst_amount numeric(12,2) not null default 0,
  add column if not exists sgst_amount numeric(12,2) not null default 0;
