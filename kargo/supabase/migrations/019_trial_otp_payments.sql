-- Free Trial (3-use quota), Email OTP Verification, and Payment Orders (Razorpay + Test Mode)

alter table owner_subscriptions drop constraint if exists owner_subscriptions_tier_check;
alter table owner_subscriptions add constraint owner_subscriptions_tier_check
  check (tier in ('free_trial', 'tier_1', 'tier_2', 'tier_3', 'tier_4'));

alter table owner_subscriptions
  add column if not exists trial_uses_used int not null default 0,
  add column if not exists trial_uses_limit int not null default 3;

create table if not exists email_verifications (
  email text primary key,
  otp_hash text not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  attempts int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists payment_orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  tier text not null check (tier in ('tier_1', 'tier_2', 'tier_3', 'tier_4')),
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly', 'annual')),
  amount_paise int not null check (amount_paise > 0),
  currency text not null default 'INR',
  provider text not null default 'razorpay',
  provider_order_id text not null unique,
  provider_payment_id text,
  status text not null default 'created' check (status in ('created', 'paid', 'failed')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists idx_payment_orders_owner on payment_orders (owner_id, created_at desc);

alter table email_verifications enable row level security;
alter table payment_orders enable row level security;

drop policy if exists read_own_payments on payment_orders;
create policy read_own_payments on payment_orders
  for select to authenticated
  using (owner_id = (select coalesce(owner_id, id) from profiles where id = auth.uid()));
