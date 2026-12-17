create extension if not exists pgcrypto;

create type user_role as enum ('supervisor','manager','owner');
create type txn_type as enum ('IN','OUT','DAMAGE','ADJUSTMENT');

create table warehouses (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  location text not null,
  created_at timestamptz not null default now()
);

create table profiles (
  id uuid primary key references auth.users(id),
  full_name text not null,
  role user_role not null,
  warehouse_id uuid references warehouses(id),
  created_at timestamptz not null default now(),
  check (role = 'owner' or warehouse_id is not null)
);

create table materials (
  id uuid primary key default gen_random_uuid(),
  sku_code text not null unique,
  name text not null,
  category text not null,
  unit text not null check (unit in ('kg','box','piece','litre')),
  min_stock_alert numeric(12,2) not null default 0 check (min_stock_alert >= 0),
  created_at timestamptz not null default now()
);

create table current_stock (
  warehouse_id uuid not null references warehouses(id),
  material_id uuid not null references materials(id),
  available_qty numeric(12,2) not null default 0 check (available_qty >= 0),
  last_updated timestamptz not null default now(),
  primary key (warehouse_id, material_id)
);

create table stock_ledger (
  id uuid primary key default gen_random_uuid(),
  client_txn_id uuid unique,
  warehouse_id uuid not null references warehouses(id),
  material_id uuid not null references materials(id),
  txn_type txn_type not null,
  quantity numeric(12,2) not null,
  party_name text,
  vehicle_no text,
  challan_no text,
  remarks text,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  -- ADJUSTMENT may reconcile a count to zero
  check (quantity > 0 or (txn_type = 'ADJUSTMENT' and quantity = 0)),
  check (txn_type <> 'ADJUSTMENT' or length(btrim(coalesce(remarks,''))) > 0)
);

create index on stock_ledger (warehouse_id, created_at desc);
create index on stock_ledger (material_id, txn_type, created_at desc);
create index on stock_ledger (created_by, created_at desc);

create function process_stock_ledger() returns trigger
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

  if new.txn_type = 'IN' then
    v_qty := v_qty + new.quantity;
  elsif new.txn_type in ('OUT','DAMAGE') then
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

create trigger trg_process_stock_ledger after insert on stock_ledger
for each row execute function process_stock_ledger();

-- RLS does not apply to the service role, so immutability is also enforced by trigger
create function block_ledger_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'stock_ledger is immutable';
end $$;
create trigger trg_ledger_no_update before update or delete on stock_ledger
for each row execute function block_ledger_mutation();
create trigger trg_ledger_no_truncate before truncate on stock_ledger
for each statement execute function block_ledger_mutation();

alter table warehouses enable row level security;
alter table profiles enable row level security;
alter table materials enable row level security;
alter table current_stock enable row level security;
alter table stock_ledger enable row level security;

create policy read_warehouses on warehouses for select to authenticated using (true);
create policy read_own_profile on profiles for select to authenticated using (id = auth.uid());
create policy read_materials on materials for select to authenticated using (true);
create policy read_stock on current_stock for select to authenticated using (true);
create policy read_ledger on stock_ledger for select to authenticated using (true);
create policy insert_ledger on stock_ledger for insert to authenticated with check (
  created_by = auth.uid() and exists (
    select 1 from profiles p where p.id = auth.uid()
      and (p.role = 'owner'
           or (p.warehouse_id = stock_ledger.warehouse_id and stock_ledger.txn_type <> 'ADJUSTMENT'))
  )
);
create policy no_update_ledger on stock_ledger for update using (false);
create policy no_delete_ledger on stock_ledger for delete using (false);

create function dead_stock(p_days int, p_warehouse uuid default null)
returns table (warehouse_id uuid, warehouse_name text, material_id uuid, sku_code text,
               name text, unit text, available_qty numeric, last_out_at timestamptz)
language sql stable set search_path = public as $$
  select s.warehouse_id, w.name, m.id, m.sku_code, m.name, m.unit, s.available_qty,
         (select max(l.created_at) from stock_ledger l
           where l.warehouse_id = s.warehouse_id and l.material_id = s.material_id and l.txn_type = 'OUT')
  from current_stock s
  join materials m on m.id = s.material_id
  join warehouses w on w.id = s.warehouse_id
  where s.available_qty > 0
    and (p_warehouse is null or s.warehouse_id = p_warehouse)
    and not exists (
      select 1 from stock_ledger l
      where l.warehouse_id = s.warehouse_id and l.material_id = s.material_id
        and l.txn_type = 'OUT' and l.created_at >= now() - make_interval(days => p_days))
  order by s.available_qty desc
$$;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table current_stock;
  end if;
end $$;
