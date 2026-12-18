-- Phase 7: Self-Service Owner Signup, Multi-Owner Isolation & Employee Invite Links

alter table warehouses
  add column if not exists owner_id uuid references profiles(id);

alter table profiles
  add column if not exists owner_id uuid references profiles(id);

-- Backfill existing single-tenant records to the first existing owner if present
do $$
declare v_owner uuid;
begin
  select id into v_owner from profiles where role = 'owner' order by created_at asc limit 1;
  if v_owner is not null then
    update profiles set owner_id = v_owner where owner_id is null;
    update warehouses set owner_id = v_owner where owner_id is null;
  end if;
end $$;

create table if not exists staff_invites (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  owner_id uuid not null references profiles(id) on delete cascade,
  role user_role not null,
  warehouse_id uuid references warehouses(id),
  created_by uuid not null references profiles(id),
  used_by uuid references profiles(id),
  used_at timestamptz,
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

create index if not exists idx_invites_token on staff_invites (token);
alter table staff_invites enable row level security;
