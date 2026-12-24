-- Preserve Employee ID gaps on deletion and reuse the lowest available gap on new hire.
-- Also provide delete_employee_safely() so historical ledger/audit records remain intact while removing the employee.

create or replace function assign_employee_code() returns trigger
language plpgsql as $$
declare
  v_owner uuid;
  v_next int := 0;
  v_used int[];
begin
  if new.employee_code is null then
    v_owner := coalesce(new.owner_id, new.id);
    select coalesce(
      array_agg(substring(employee_code from 5)::int),
      '{}'::int[]
    )
    into v_used
    from profiles
    where coalesce(owner_id, id) = v_owner
      and employee_code ~ '^EMP-[0-9]+$';

    while v_next = any(v_used) loop
      v_next := v_next + 1;
    end loop;

    new.employee_code := 'EMP-' || lpad(v_next::text, 4, '0');
  end if;
  return new;
end;
$$;

create or replace function delete_employee_safely(p_user_id uuid, p_owner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target record;
begin
  if p_user_id = p_owner_id then
    raise exception 'Cannot delete owner account';
  end if;

  select id, owner_id, employee_code, full_name
  into v_target
  from profiles
  where id = p_user_id and owner_id = p_owner_id;

  if not found then
    raise exception 'Employee not found in this ecosystem';
  end if;

  -- Preserve append-only ledger history by attributing deleted employee entries to the Owner
  alter table stock_ledger disable trigger trg_ledger_no_update;
  update stock_ledger set created_by = p_owner_id where created_by = p_user_id;
  alter table stock_ledger enable trigger trg_ledger_no_update;

  -- Reassign operational references so historical stock/box records remain intact
  update stock_boxes set gate_by = p_owner_id where gate_by = p_user_id;
  update stock_boxes set inspected_by = p_owner_id where inspected_by = p_user_id;
  update stock_boxes set putaway_by = p_owner_id where putaway_by = p_user_id;
  update stock_boxes set picked_by = null where picked_by = p_user_id;
  update stock_boxes set gate_out_by = null where gate_out_by = p_user_id;
  update serialized_labels set created_by = p_owner_id where created_by = p_user_id;

  update staff_invites set created_by = p_owner_id where created_by = p_user_id;
  update staff_invites set used_by = null where used_by = p_user_id;

  update attendance_logs set marked_by = p_owner_id where marked_by = p_user_id;
  update salary_payments set paid_by = p_owner_id where paid_by = p_user_id;
  update shift_swap_requests set reviewed_by = null where reviewed_by = p_user_id;
  update shift_swap_requests set replacement_user_id = null where replacement_user_id = p_user_id;

  -- Remove employee's personal HRMS records
  delete from shift_swap_requests where user_id = p_user_id;
  delete from salary_payments where user_id = p_user_id;
  delete from attendance_logs where user_id = p_user_id;
  delete from employee_payroll_config where user_id = p_user_id;

  -- Remove profile (caller deletes auth.users via Supabase Admin API)
  delete from profiles where id = p_user_id and owner_id = p_owner_id;

  return jsonb_build_object(
    'deleted', true,
    'freed_employee_code', v_target.employee_code,
    'full_name', v_target.full_name
  );
end;
$$;
