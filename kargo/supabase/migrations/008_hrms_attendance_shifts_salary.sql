-- Module B: HRMS (Shifts, Daily Attendance & Salary Tracking)

create table if not exists shifts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_time time not null,
  end_time time not null,
  warehouse_id uuid references warehouses(id),
  created_at timestamptz not null default now(),
  unique (name, warehouse_id)
);

create table if not exists employee_payroll_config (
  user_id uuid primary key references profiles(id) on delete cascade,
  shift_id uuid references shifts(id),
  monthly_salary numeric(12,2) not null default 0 check (monthly_salary >= 0),
  working_days_per_month int not null default 26 check (working_days_per_month between 1 and 31),
  updated_at timestamptz not null default now()
);

create table if not exists attendance_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  warehouse_id uuid references warehouses(id),
  shift_id uuid references shifts(id),
  work_date date not null default current_date,
  check_in_at timestamptz,
  check_out_at timestamptz,
  status text not null default 'PRESENT' check (status in ('PRESENT', 'HALF_DAY', 'ABSENT', 'LEAVE')),
  notes text,
  marked_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (user_id, work_date)
);

create table if not exists salary_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  month_key text not null,
  present_days numeric(5,1) not null default 0,
  base_salary numeric(12,2) not null default 0,
  bonus numeric(12,2) not null default 0 check (bonus >= 0),
  deductions numeric(12,2) not null default 0 check (deductions >= 0),
  net_payable numeric(12,2) not null default 0,
  status text not null default 'PENDING' check (status in ('PENDING', 'PAID')),
  paid_at timestamptz,
  paid_by uuid references profiles(id),
  unique (user_id, month_key)
);

create index if not exists idx_att_date on attendance_logs (work_date desc, warehouse_id);
create index if not exists idx_sal_month on salary_payments (month_key, user_id);

alter table shifts enable row level security;
alter table employee_payroll_config enable row level security;
alter table attendance_logs enable row level security;
alter table salary_payments enable row level security;

create policy read_shifts on shifts for select to authenticated using (true);
create policy read_own_payroll_cfg on employee_payroll_config for select to authenticated using (user_id = auth.uid());
create policy read_own_attendance on attendance_logs for select to authenticated using (user_id = auth.uid());
create policy read_own_salary on salary_payments for select to authenticated using (user_id = auth.uid());

-- Default shifts
insert into shifts (name, start_time, end_time, warehouse_id)
values
  ('Morning Shift', '09:00', '18:00', null),
  ('Evening Shift', '13:00', '22:00', null)
on conflict do nothing;
