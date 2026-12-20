-- Phase 5: Dedicated Cashier Role for Store POS

alter type user_role add value if not exists 'cashier';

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
  if v_actor.role = 'cashier' and new.txn_type <> 'SALE' then
    raise exception 'FORBIDDEN: cashier can only post SALE';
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
