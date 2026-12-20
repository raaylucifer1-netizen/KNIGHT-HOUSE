-- Phase 2: Store Foundation
-- Organizations, Business Categories & Dynamic Templates, Multi-Store Profiles,
-- Store Settings, Audit Logs, and RBAC Roles (admin, inventory_staff)

-- 1. Extend user_role enum additively (keeps existing gate, supervisor, manager, owner, cashier)
alter type user_role add value if not exists 'admin';
alter type user_role add value if not exists 'inventory_staff';

-- Allow owner and admin roles without a single pinned warehouse_id
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'profiles_check' and conrelid = 'profiles'::regclass
  ) then
    alter table profiles drop constraint profiles_check;
  end if;
exception when others then
  null;
end $$;

-- Re-add safe check only if enum values are committed (use trigger to avoid PG same-txn enum error)
create or replace function check_profile_store_assignment() returns trigger
language plpgsql as $$
begin
  if new.role::text not in ('owner', 'admin') and new.warehouse_id is null then
    raise exception 'STORE_REQUIRED: warehouse_id is required for role %', new.role;
  end if;
  return new;
end $$;

drop trigger if exists trg_check_profile_store on profiles;
create trigger trg_check_profile_store before insert or update on profiles
for each row execute function check_profile_store_assignment();

-- 2. Business Categories (DB-driven configurable templates)
create table if not exists business_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null unique,
  description text,
  default_fields jsonb not null default '[]'::jsonb,
  default_preferences jsonb not null default '{}'::jsonb,
  is_system boolean not null default false,
  is_active boolean not null default true,
  owner_id uuid references profiles(id) on delete set null,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Seed the 10 requested business categories with real configurable field templates
insert into business_categories (slug, name, description, is_system, default_fields, default_preferences)
values
  (
    'grocery', 'Grocery / Kirana', 'Neighborhood kirana & daily essentials store', true,
    '[
      {"key":"weight","label":"Weight","type":"number","required":false,"enabled":true},
      {"key":"unit","label":"Unit","type":"select","required":true,"enabled":true,"options":["kg","gram","litre","ml","pack","piece","dozen"]},
      {"key":"expiry_date","label":"Expiry Date","type":"date","required":false,"enabled":true},
      {"key":"mrp","label":"MRP","type":"number","required":true,"enabled":true},
      {"key":"barcode","label":"Barcode","type":"text","required":false,"enabled":true}
    ]'::jsonb,
    '{"allow_loose_quantity":true,"enable_expiry_alerts":true,"enable_customer_phone_lookup":true,"low_stock_alerts":true}'::jsonb
  ),
  (
    'supermarket', 'Supermarket', 'Multi-aisle retail store with barcode billing', true,
    '[
      {"key":"barcode","label":"Barcode (EAN/UPC)","type":"text","required":true,"enabled":true},
      {"key":"mrp","label":"MRP","type":"number","required":true,"enabled":true},
      {"key":"unit","label":"Unit","type":"select","required":true,"enabled":true,"options":["piece","pack","kg","gram","litre","box"]},
      {"key":"expiry_date","label":"Expiry Date","type":"date","required":false,"enabled":true},
      {"key":"aisle_rack","label":"Aisle / Rack","type":"text","required":false,"enabled":true},
      {"key":"weight","label":"Weight","type":"number","required":false,"enabled":true}
    ]'::jsonb,
    '{"barcode_auto_add":true,"enable_expiry_alerts":true,"enable_customer_phone_lookup":true,"low_stock_alerts":true}'::jsonb
  ),
  (
    'garments', 'Garments', 'Apparel, fashion & clothing store', true,
    '[
      {"key":"size","label":"Size","type":"select","required":true,"enabled":true,"options":["XS","S","M","L","XL","XXL","Free Size"]},
      {"key":"colour","label":"Colour","type":"text","required":true,"enabled":true},
      {"key":"brand","label":"Brand","type":"text","required":false,"enabled":true},
      {"key":"style","label":"Style / Fit","type":"text","required":false,"enabled":true},
      {"key":"fabric","label":"Fabric","type":"text","required":false,"enabled":false}
    ]'::jsonb,
    '{"enable_exchange_window":true,"enable_customer_phone_lookup":true,"low_stock_alerts":true}'::jsonb
  ),
  (
    'mobile', 'Mobile Shop', 'Mobile phones, tablets & accessories store', true,
    '[
      {"key":"imei","label":"IMEI Number","type":"text","required":true,"enabled":true},
      {"key":"serial_number","label":"Serial Number","type":"text","required":false,"enabled":true},
      {"key":"warranty","label":"Warranty (Months)","type":"number","required":true,"enabled":true},
      {"key":"brand","label":"Brand","type":"text","required":true,"enabled":true},
      {"key":"storage_ram","label":"RAM / Storage","type":"text","required":false,"enabled":true}
    ]'::jsonb,
    '{"track_serial_numbers":true,"print_warranty_on_receipt":true,"enable_customer_phone_lookup":true,"low_stock_alerts":true}'::jsonb
  ),
  (
    'medical', 'Medical Store', 'Pharmacy & healthcare supplies store', true,
    '[
      {"key":"batch_number","label":"Batch Number","type":"text","required":true,"enabled":true},
      {"key":"expiry_date","label":"Expiry Date","type":"date","required":true,"enabled":true},
      {"key":"manufacturer","label":"Manufacturer","type":"text","required":true,"enabled":true},
      {"key":"composition","label":"Composition / Salt","type":"text","required":false,"enabled":true},
      {"key":"prescription_required","label":"Prescription Required","type":"boolean","required":false,"enabled":true}
    ]'::jsonb,
    '{"enable_expiry_alerts":true,"enforce_batch_tracking":true,"low_stock_alerts":true}'::jsonb
  ),
  (
    'hardware', 'Hardware Store', 'Tools, fittings, plumbing & building hardware', true,
    '[
      {"key":"dimensions","label":"Dimensions","type":"text","required":false,"enabled":true},
      {"key":"unit","label":"Unit","type":"select","required":true,"enabled":true,"options":["piece","box","kg","meter","feet","sqft","set"]},
      {"key":"brand","label":"Brand","type":"text","required":false,"enabled":true},
      {"key":"material_grade","label":"Material / Grade","type":"text","required":false,"enabled":true},
      {"key":"warranty","label":"Warranty (Months)","type":"number","required":false,"enabled":false}
    ]'::jsonb,
    '{"allow_loose_quantity":true,"low_stock_alerts":true}'::jsonb
  ),
  (
    'electronics', 'Electronics', 'Appliances, gadgets & electrical equipment', true,
    '[
      {"key":"serial_number","label":"Serial Number","type":"text","required":true,"enabled":true},
      {"key":"model","label":"Model Number","type":"text","required":true,"enabled":true},
      {"key":"brand","label":"Brand","type":"text","required":true,"enabled":true},
      {"key":"warranty","label":"Warranty (Months)","type":"number","required":true,"enabled":true},
      {"key":"power_rating","label":"Power Rating","type":"text","required":false,"enabled":false}
    ]'::jsonb,
    '{"track_serial_numbers":true,"print_warranty_on_receipt":true,"low_stock_alerts":true}'::jsonb
  ),
  (
    'restaurant', 'Restaurant', 'Cafe, bakery, cloud kitchen or dining outlet', true,
    '[
      {"key":"veg_type","label":"Veg / Non-Veg","type":"select","required":true,"enabled":true,"options":["Veg","Non-Veg","Egg","Vegan"]},
      {"key":"portion_size","label":"Portion Size","type":"select","required":false,"enabled":true,"options":["Single","Half","Full","Regular","Large"]},
      {"key":"prep_time_min","label":"Prep Time (min)","type":"number","required":false,"enabled":true},
      {"key":"kitchen_station","label":"Kitchen Station","type":"text","required":false,"enabled":false}
    ]'::jsonb,
    '{"print_kot":false,"enable_customer_phone_lookup":true,"low_stock_alerts":false}'::jsonb
  ),
  (
    'general_retail', 'General Retail', 'Multi-category everyday retail store', true,
    '[
      {"key":"barcode","label":"Barcode","type":"text","required":false,"enabled":true},
      {"key":"brand","label":"Brand","type":"text","required":false,"enabled":true},
      {"key":"unit","label":"Unit","type":"select","required":true,"enabled":true,"options":["piece","pack","box","kg","litre"]},
      {"key":"mrp","label":"MRP","type":"number","required":false,"enabled":true}
    ]'::jsonb,
    '{"enable_customer_phone_lookup":true,"low_stock_alerts":true}'::jsonb
  ),
  (
    'other', 'Other Business', 'Customizable business template', true,
    '[
      {"key":"notes","label":"Custom Spec / Note","type":"text","required":false,"enabled":true},
      {"key":"unit","label":"Unit","type":"select","required":false,"enabled":true,"options":["piece","box","kg","litre","set"]}
    ]'::jsonb,
    '{"low_stock_alerts":true}'::jsonb
  )
on conflict (slug) do nothing;

-- 3. Organizations (Business entity owned by a Business Owner)
create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references profiles(id) on delete cascade,
  business_name text not null,
  owner_name text not null,
  email text not null,
  phone text,
  business_category_id uuid references business_categories(id) on delete set null,
  gstin text,
  logo_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Multi-Store Foundation columns on existing warehouses table
create sequence if not exists seq_store_code start 1;

alter table warehouses
  add column if not exists store_code text unique,
  add column if not exists organization_id uuid references organizations(id) on delete set null,
  add column if not exists business_category_id uuid references business_categories(id) on delete set null,
  add column if not exists phone text,
  add column if not exists email text,
  add column if not exists gstin text,
  add column if not exists logo_url text,
  add column if not exists status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE', 'SETUP')),
  add column if not exists is_primary boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

-- Auto-generate unique store_code for every new store/location
create or replace function assign_store_code() returns trigger
language plpgsql as $$
begin
  if new.store_code is null or btrim(new.store_code) = '' then
    if new.location_type = 'store' then
      new.store_code := 'STR-' || lpad(nextval('seq_store_code')::text, 4, '0');
    else
      new.store_code := 'WH-' || lpad(nextval('seq_store_code')::text, 4, '0');
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_assign_store_code on warehouses;
create trigger trg_assign_store_code before insert on warehouses
for each row execute function assign_store_code();

-- Backfill store_code for existing rows
do $$
declare r record;
begin
  for r in select id, location_type from warehouses where store_code is null order by created_at asc loop
    update warehouses
    set store_code = (case when r.location_type = 'store' then 'STR-' else 'WH-' end) || lpad(nextval('seq_store_code')::text, 4, '0')
    where id = r.id;
  end loop;
end $$;

-- Replace global warehouses_name_key with per-owner unique index
alter table warehouses drop constraint if exists warehouses_name_key;
create unique index if not exists idx_warehouses_owner_name on warehouses (owner_id, lower(name));
create index if not exists idx_warehouses_org on warehouses (organization_id);

-- 5. Store Profile & Dynamic Business Configuration Settings
create table if not exists store_settings (
  warehouse_id uuid primary key references warehouses(id) on delete cascade,
  owner_id uuid references profiles(id) on delete cascade,
  organization_id uuid references organizations(id) on delete set null,
  currency_code text not null default 'INR',
  currency_symbol text not null default '₹',
  tax_enabled boolean not null default true,
  tax_inclusive boolean not null default true,
  default_gst_rate numeric(5,2) not null default 0 check (default_gst_rate >= 0 and default_gst_rate <= 100),
  gst_number text,
  invoice_prefix text not null default 'KNT',
  invoice_footer text not null default 'Thank you for shopping with us!',
  show_gst_on_receipt boolean not null default true,
  show_logo_on_receipt boolean not null default true,
  auto_print_receipt boolean not null default false,
  business_fields jsonb not null default '[]'::jsonb,
  preferences jsonb not null default '{}'::jsonb,
  config_completed boolean not null default false,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- 6. Store Foundation Audit Logs
create table if not exists store_audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id) on delete set null,
  owner_id uuid references profiles(id) on delete cascade,
  warehouse_id uuid references warehouses(id) on delete set null,
  actor_id uuid references profiles(id) on delete set null,
  actor_name text,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_store_audit_owner on store_audit_logs (owner_id, created_at desc);
create index if not exists idx_store_audit_wh on store_audit_logs (warehouse_id, created_at desc);

-- 7. Row-Level Security (strict tenant-level isolation for new Phase 2 tables)
alter table business_categories enable row level security;
alter table organizations enable row level security;
alter table store_settings enable row level security;
alter table store_audit_logs enable row level security;

create policy read_business_categories on business_categories
  for select to authenticated
  using (is_active = true and (is_system = true or owner_id is null or owner_id in (select coalesce(p.owner_id, p.id) from profiles p where p.id = auth.uid())));

create policy read_own_organization on organizations
  for select to authenticated
  using (owner_id in (select coalesce(p.owner_id, p.id) from profiles p where p.id = auth.uid()));

create policy read_own_store_settings on store_settings
  for select to authenticated
  using (owner_id in (select coalesce(p.owner_id, p.id) from profiles p where p.id = auth.uid()));

create policy read_own_store_audit_logs on store_audit_logs
  for select to authenticated
  using (owner_id in (select coalesce(p.owner_id, p.id) from profiles p where p.id = auth.uid()));

-- Backfill organizations & store_settings for any existing owner / store rows
do $$
declare
  o record;
  v_org uuid;
  v_cat uuid;
begin
  select id into v_cat from business_categories where slug = 'general_retail' limit 1;
  for o in select id, full_name from profiles where role = 'owner' loop
    insert into organizations (owner_id, business_name, owner_name, email, business_category_id)
    values (
      o.id,
      coalesce((select name from warehouses where owner_id = o.id order by created_at asc limit 1), o.full_name || ' Business'),
      o.full_name,
      coalesce((select email from auth.users where id = o.id), ''),
      v_cat
    )
    on conflict (owner_id) do nothing
    returning id into v_org;

    if v_org is null then
      select id into v_org from organizations where owner_id = o.id;
    end if;

    update warehouses set organization_id = v_org, business_category_id = coalesce(business_category_id, v_cat)
    where owner_id = o.id and organization_id is null;

    insert into store_settings (warehouse_id, owner_id, organization_id, gst_number)
    select w.id, o.id, v_org, w.gstin
    from warehouses w
    where w.owner_id = o.id
    on conflict (warehouse_id) do nothing;
  end loop;
end $$;
