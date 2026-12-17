-- No sample data. Provides one admin-only helper to attach a role to an Auth user.
create or replace function bootstrap_profile(
  p_email text, p_name text, p_role user_role,
  p_warehouse text default null, p_location text default null
) returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_wh uuid;
begin
  select id into v_user from auth.users where email = p_email;
  if v_user is null then raise exception 'Create the Auth user % first', p_email; end if;
  if p_warehouse is not null then
    insert into warehouses (name, location) values (p_warehouse, coalesce(p_location, p_warehouse))
    on conflict (name) do nothing;
    select id into v_wh from warehouses where name = p_warehouse;
  end if;
  insert into profiles (id, full_name, role, warehouse_id) values (v_user, p_name, p_role, v_wh)
  on conflict (id) do update set full_name = excluded.full_name, role = excluded.role,
    warehouse_id = excluded.warehouse_id;
end $$;
revoke execute on function bootstrap_profile(text,text,user_role,text,text) from public, anon, authenticated;
