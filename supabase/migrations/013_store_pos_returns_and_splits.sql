-- Phase 11 (Store POS): Returns, Exchanges, Bill Cancel, Split Payments, Cash Change & Offline Idempotency

alter type txn_type add value if not exists 'RETURN';

-- Update ledger trigger: allow RETURN (increments stock) and allow cashier to post SALE & RETURN.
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
  if v_actor.role = 'cashier' and new.txn_type not in ('SALE', 'RETURN') then
    raise exception 'FORBIDDEN: cashier can only post SALE or RETURN';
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

  if new.txn_type in ('IN', 'TRANSFER_IN', 'RETURN') then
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

-- Extend sales_invoices for split payments, cash change, offline idempotency, status & cancellation
alter table sales_invoices
  drop constraint if exists sales_invoices_payment_mode_check;

alter table sales_invoices
  add constraint sales_invoices_payment_mode_check
  check (payment_mode in ('CASH', 'UPI', 'CARD', 'SPLIT'));

alter table sales_invoices
  add column if not exists status text not null default 'COMPLETED'
    check (status in ('COMPLETED', 'PARTIAL_RETURN', 'RETURNED', 'CANCELLED')),
  add column if not exists payment_splits jsonb not null default '[]'::jsonb,
  add column if not exists cash_tendered numeric(12,2),
  add column if not exists change_due numeric(12,2),
  add column if not exists refunded_amount numeric(12,2) not null default 0 check (refunded_amount >= 0),
  add column if not exists client_txn_id uuid,
  add column if not exists cancelled_by uuid references profiles(id),
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text;

create unique index if not exists idx_sales_client_txn_id
  on sales_invoices (client_txn_id) where client_txn_id is not null;

create index if not exists idx_sales_status_date
  on sales_invoices (warehouse_id, status, created_at desc);

-- Track returned quantity per sold line item
alter table sales_items
  add column if not exists returned_qty numeric(12,2) not null default 0 check (returned_qty >= 0);

-- Sales returns / exchanges / cancellations audit table
create table if not exists sales_returns (
  id uuid primary key default gen_random_uuid(),
  return_no text not null unique,
  invoice_id uuid not null references sales_invoices(id) on delete cascade,
  warehouse_id uuid not null references warehouses(id),
  owner_id uuid references profiles(id),
  return_type text not null check (return_type in ('RETURN', 'EXCHANGE', 'CANCEL')),
  refund_mode text not null default 'CASH' check (refund_mode in ('CASH', 'UPI', 'CARD', 'EXCHANGE')),
  refund_amount numeric(12,2) not null default 0 check (refund_amount >= 0),
  exchange_invoice_id uuid references sales_invoices(id),
  reason text,
  items jsonb not null default '[]'::jsonb,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists idx_sales_returns_wh_date on sales_returns (warehouse_id, created_at desc);
create index if not exists idx_sales_returns_invoice on sales_returns (invoice_id);

alter table sales_returns enable row level security;
create policy read_sales_returns on sales_returns for select to authenticated using (true);
