-- Categories master + Barcode & Product pricing fields on materials

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

alter table categories enable row level security;
create policy read_categories on categories for select to authenticated using (true);

-- Seed any categories already present in materials
insert into categories (name)
select distinct btrim(category) from materials
where btrim(category) <> ''
on conflict (name) do nothing;

-- Extend materials with barcode & retail pricing details for one-scan lookup
alter table materials
  add column if not exists barcode text,
  add column if not exists brand text,
  add column if not exists mrp numeric(12,2) check (mrp is null or mrp >= 0),
  add column if not exists selling_price numeric(12,2) check (selling_price is null or selling_price >= 0);

create unique index if not exists idx_materials_barcode_unique
  on materials (barcode)
  where barcode is not null and btrim(barcode) <> '';
