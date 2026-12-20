-- Phase 9: Complete Multi-Tenant Isolation per Owner (owner_id across all shared tables)

alter table categories add column if not exists owner_id uuid references profiles(id);
alter table materials add column if not exists owner_id uuid references profiles(id);
alter table customers add column if not exists owner_id uuid references profiles(id);
alter table shifts add column if not exists owner_id uuid references profiles(id);

-- Backfill existing records to the first existing owner
do $$
declare v_owner uuid;
begin
  select id into v_owner from profiles where role = 'owner' order by created_at asc limit 1;
  if v_owner is not null then
    update categories set owner_id = v_owner where owner_id is null;
    update materials set owner_id = v_owner where owner_id is null;
    update customers set owner_id = v_owner where owner_id is null;
  end if;
end $$;

-- Replace global unique constraints with per-owner unique constraints
alter table categories drop constraint if exists categories_name_key;
create unique index if not exists idx_categories_owner_name on categories (owner_id, name);

alter table materials drop constraint if exists materials_sku_code_key;
create unique index if not exists idx_materials_owner_sku on materials (owner_id, sku_code);

drop index if exists idx_materials_barcode_unique;
create unique index if not exists idx_materials_owner_barcode
  on materials (owner_id, barcode)
  where barcode is not null and btrim(barcode) <> '';

alter table customers drop constraint if exists customers_phone_key;
create unique index if not exists idx_customers_owner_phone on customers (owner_id, phone);
