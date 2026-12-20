-- Per-ecosystem (per-owner) Employee IDs starting from EMP-0000 (Owner) -> EMP-0001, EMP-0002...

alter table profiles drop constraint if exists profiles_employee_code_key;
create unique index if not exists idx_profiles_owner_employee_code
  on profiles (owner_id, employee_code)
  where employee_code is not null;

create or replace function assign_employee_code() returns trigger
language plpgsql as $$
declare
  v_owner uuid;
  v_max int;
begin
  if new.employee_code is null then
    v_owner := coalesce(new.owner_id, new.id);
    select max(
      case
        when employee_code ~ '^EMP-[0-9]+$' then substring(employee_code from 5)::int
        else null
      end
    )
    into v_max
    from profiles
    where coalesce(owner_id, id) = v_owner;

    new.employee_code := 'EMP-' || lpad(coalesce(v_max + 1, 0)::text, 4, '0');
  end if;
  return new;
end;
$$;

-- Backfill all existing profiles per owner_id ordered by created_at timestamp
with ranked as (
  select
    id,
    row_number() over (partition by coalesce(owner_id, id) order by created_at asc, id asc) - 1 as seq_no
  from profiles
)
update profiles p
set employee_code = 'EMP-' || lpad(r.seq_no::text, 4, '0')
from ranked r
where p.id = r.id;
