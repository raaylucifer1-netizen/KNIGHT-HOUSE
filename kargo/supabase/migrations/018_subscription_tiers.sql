-- Subscription Tiers & Feature Gating for KARGO WMS + HRMS
-- Tier 1: Micro/Starter (₹499/mo, 5 seats, 1 hub, Direct Gate IN/OUT)
-- Tier 2: Growth (₹1,299/mo, 15 seats, 2 hubs, Supervisor Inspection + Shelf Putaway + Basic HRMS)
-- Tier 3: Operations Pro (₹2,499/mo, 40 seats, 5 hubs, Manager + 3-Stage OUT + Shift Swaps + 30-Day Payroll)
-- Tier 4: Enterprise Suite (₹4,499/mo, Unlimited, Full Automation Suite)

create table if not exists owner_subscriptions (
  owner_id uuid primary key references profiles(id) on delete cascade,
  tier text not null default 'tier_1' check (tier in ('tier_1', 'tier_2', 'tier_3', 'tier_4')),
  status text not null default 'active' check (status in ('trialing', 'active', 'past_due', 'cancelled')),
  seat_limit int,
  warehouse_limit int,
  labels_daily_limit int,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

-- Grandfather all existing owners into tier_4 so nothing breaks for live accounts
insert into owner_subscriptions (owner_id, tier, status, seat_limit, warehouse_limit, labels_daily_limit)
select id, 'tier_4', 'active', null, null, null
from profiles
where role = 'owner'
on conflict (owner_id) do nothing;

create or replace function org_tier(p_owner_id uuid) returns text
language sql stable security definer as $$
  select coalesce(
    (select tier from owner_subscriptions where owner_id = p_owner_id limit 1),
    'tier_1'
  );
$$;

alter table owner_subscriptions enable row level security;
drop policy if exists read_own_subscription on owner_subscriptions;
create policy read_own_subscription on owner_subscriptions
  for select to authenticated
  using (owner_id = (select coalesce(owner_id, id) from profiles where id = auth.uid()));
