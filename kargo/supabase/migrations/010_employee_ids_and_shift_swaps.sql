-- Phase 8: Unique Employee IDs, Shift Assignment, Willingness & Shift Swap Requests

create sequence if not exists seq_employee_code start 1;

alter table profiles
  add column if not exists employee_code text unique;

-- Backfill existing profiles with sequential EMP-0001, EMP-0002...
do $$
declare r record;
begin
  for r in select id from profiles where employee_code is null order by created_at asc loop
    update profiles
    set employee_code = 'EMP-' || lpad(nextval('seq_employee_code')::text, 4, '0')
    where id = r.id;
  end loop;
end $$;

create or replace function assign_employee_code() returns trigger
language plpgsql as $$
begin
  if new.employee_code is null then
    new.employee_code := 'EMP-' || lpad(nextval('seq_employee_code')::text, 4, '0');
  end if;
  return new;
end $$;

drop trigger if exists trg_assign_employee_code on profiles;
create trigger trg_assign_employee_code before insert on profiles
for each row execute function assign_employee_code();

-- Track whether employee is willing to accept shift swaps
alter table employee_payroll_config
  add column if not exists willing_to_swap boolean not null default false;

-- Shift Change / Swap Requests (for any shift: Morning, Afternoon, Evening, Night)
create table if not exists shift_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  warehouse_id uuid references warehouses(id),
  work_date date not null,
  from_shift_id uuid references shifts(id) on delete set null,
  to_shift_id uuid not null references shifts(id) on delete cascade,
  reason text,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  replacement_user_id uuid references profiles(id) on delete set null,
  reviewed_by uuid references profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_shift_req_status on shift_requests (status, work_date desc);
alter table shift_requests enable row level security;
create policy read_own_shift_req on shift_requests for select to authenticated using (user_id = auth.uid());

-- Seed Afternoon and Night shifts if not already present
insert into shifts (name, start_time, end_time, warehouse_id)
values
  ('Afternoon Shift', '12:00', '21:00', null),
  ('Night Shift', '21:00', '06:00', null)
on conflict do nothing;
