-- Per-ecosystem (per-owner) Employee IDs starting from EMP-0001 for each Owner

alter table profiles drop constraint if exists profiles_employee_code_key;
create unique index if not exists idx_profiles_owner_employee_code
  on profiles (owner_id, employee_code)
  where employee_code is not null;

create or replace function assign_employee_code() returns trigger
language plpgsql as $$
declare
  v_owner uuid;
  v_next int;
begin
  if new.employee_code is null then
    v_owner := coalesce(new.owner_id, new.id);
    select coalesce(max(
      case
        when employee_code ~ '^EMP-[0-9]+$' then substring(employee_code from 5)::int
        else 0
      end
    ), 0) + 1
    into v_next
    from profiles
    where coalesce(owner_id, id) = v_owner;

    new.employee_code := 'EMP-' || lpad(v_next::text, 4, '0');
  end if;
  return new;
end;
$$;
