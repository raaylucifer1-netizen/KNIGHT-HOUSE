-- Phase 10: 4-Stage Serialized Gate Inward, Supervisor Inspection, Shelf Put-away & Encrypted Labels

alter type user_role add value if not exists 'gate';

create sequence if not exists seq_box_serial start 1;

create table if not exists warehouse_shelves (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references profiles(id),
  warehouse_id uuid not null references warehouses(id) on delete cascade,
  shelf_code text not null,
  zone text,
  rack text,
  description text,
  created_at timestamptz not null default now(),
  unique (warehouse_id, shelf_code)
);

create table if not exists serialized_labels (
  id uuid primary key default gen_random_uuid(),
  serial_no text not null unique,
  owner_id uuid references profiles(id),
  material_id uuid not null references materials(id),
  quantity numeric(12,2) not null default 1 check (quantity > 0),
  hsn_code text,
  unit_price numeric(12,2),
  sender_name text,
  receiver_name text,
  destination text,
  notes text,
  encrypted_token text not null,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists stock_boxes (
  id uuid primary key default gen_random_uuid(),
  serial_no text not null unique,
  owner_id uuid references profiles(id),
  warehouse_id uuid not null references warehouses(id),
  material_id uuid not null references materials(id),
  quantity numeric(12,2) not null check (quantity > 0),
  damaged_qty numeric(12,2) not null default 0 check (damaged_qty >= 0),
  gate_action text not null default 'IN' check (gate_action in ('IN', 'OUT', 'DAMAGE')),
  status text not null default 'PENDING_INSPECTION'
    check (status in ('PENDING_INSPECTION', 'INSPECTED_APPROVED', 'SHELVED', 'REJECTED', 'DAMAGED')),
  gate_remarks text,
  gate_by uuid not null references profiles(id),
  gate_at timestamptz not null default now(),
  inspected_by uuid references profiles(id),
  inspected_at timestamptz,
  inspection_remarks text,
  shelf_id uuid references warehouse_shelves(id),
  putaway_by uuid references profiles(id),
  putaway_at timestamptz
);

create index if not exists idx_boxes_status on stock_boxes (warehouse_id, status, gate_at desc);
create index if not exists idx_boxes_gate_by on stock_boxes (gate_by, gate_at desc);
create index if not exists idx_labels_owner on serialized_labels (owner_id, created_at desc);

alter table warehouse_shelves enable row level security;
alter table serialized_labels enable row level security;
alter table stock_boxes enable row level security;

create policy read_shelves on warehouse_shelves for select to authenticated using (true);
create policy read_own_boxes on stock_boxes for select to authenticated using (gate_by = auth.uid());
