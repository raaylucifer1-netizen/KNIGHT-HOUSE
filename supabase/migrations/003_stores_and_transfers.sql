-- Phase 2: Stores (location_type on warehouses) + Warehouse-to-Store Stock Transfers

alter table warehouses
  add column if not exists location_type text not null default 'warehouse'
  check (location_type in ('warehouse', 'store'));

alter type txn_type add value if not exists 'TRANSFER_OUT';
alter type txn_type add value if not exists 'TRANSFER_IN';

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
  elsif new.txn_type in ('OUT', 'DAMAGE', 'TRANSFER_OUT') then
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

create table if not exists stock_transfers (
  id uuid primary key default gen_random_uuid(),
  from_warehouse_id uuid not null references warehouses(id),
  to_warehouse_id uuid not null references warehouses(id),
  material_id uuid not null references materials(id),
  quantity numeric(12,2) not null check (quantity > 0),
  status text not null default 'DISPATCHED' check (status in ('DISPATCHED', 'RECEIVED')),
  challan_no text,
  remarks text,
  dispatched_by uuid not null references profiles(id),
  received_by uuid references profiles(id),
  dispatched_at timestamptz not null default now(),
  received_at timestamptz,
  check (from_warehouse_id <> to_warehouse_id)
);

create index if not exists idx_transfers_status on stock_transfers (status, dispatched_at desc);

alter table stock_transfers enable row level security;
create policy read_transfers on stock_transfers for select to authenticated using (true);
