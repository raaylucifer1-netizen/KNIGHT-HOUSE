-- Phase 3: Store POS (Customer Billing & Sales Data)

alter type txn_type add value if not exists 'SALE';

create or replace function process_stock_ledger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_qty numeric(12,2);
  v_actor profiles%rowtype;
begin
  select * into v_actor from profiles where id = new.created_by;
  if new.txn_type = 'ADJUSTMENT' and v_actor.role <> 'owner' then
    raise exception 'FORBIDDEN: only an owner can post ADJUSTMENT';
  end if;
  if v_actor.role <> 'owner' and v_actor.warehouse_id <> new.warehouse_id then
    raise exception 'FORBIDDEN: warehouse not assigned to user';
  end if;

  insert into current_stock (warehouse_id, material_id)
  values (new.warehouse_id, new.material_id)
  on conflict do nothing;

  select available_qty into v_qty from current_stock
  where warehouse_id = new.warehouse_id and material_id = new.material_id
  for update;

  if new.txn_type in ('IN', 'TRANSFER_IN') then
    v_qty := v_qty + new.quantity;
  elsif new.txn_type in ('OUT', 'DAMAGE', 'TRANSFER_OUT', 'SALE') then
    if v_qty < new.quantity then
      raise exception 'INSUFFICIENT_STOCK: available %, requested %', v_qty, new.quantity;
    end if;
    v_qty := v_qty - new.quantity;
  else
    v_qty := new.quantity;
  end if;

  update current_stock set available_qty = v_qty, last_updated = now()
  where warehouse_id = new.warehouse_id and material_id = new.material_id;
  return new;
end $$;

create table if not exists sales_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null unique,
  warehouse_id uuid not null references warehouses(id),
  cashier_id uuid not null references profiles(id),
  customer_name text,
  customer_phone text,
  payment_mode text not null default 'UPI' check (payment_mode in ('CASH', 'UPI', 'CARD')),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  total_amount numeric(12,2) not null check (total_amount >= 0),
  created_at timestamptz not null default now()
);

create table if not exists sales_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references sales_invoices(id) on delete cascade,
  material_id uuid not null references materials(id),
  quantity numeric(12,2) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  line_total numeric(12,2) not null check (line_total >= 0)
);

create index if not exists idx_sales_wh_date on sales_invoices (warehouse_id, created_at desc);
create index if not exists idx_sales_items_invoice on sales_items (invoice_id);

alter table sales_invoices enable row level security;
alter table sales_items enable row level security;
create policy read_sales_invoices on sales_invoices for select to authenticated using (true);
create policy read_sales_items on sales_items for select to authenticated using (true);
