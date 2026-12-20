-- 3-Stage Stock OUT Workflow:
-- 1. Level 1 Shelf Pick (OUT_PENDING_INSPECTION)
-- 2. Level 2 Supervisor Inspection (OUT_APPROVED / REJECTED)
-- 3. Level 1 Final Gate Stock OUT (OUT_DISPATCHED)

alter table stock_boxes drop constraint if exists stock_boxes_status_check;
alter table stock_boxes add constraint stock_boxes_status_check
  check (status in (
    'PENDING_INSPECTION',
    'INSPECTED_APPROVED',
    'SHELVED',
    'REJECTED',
    'DAMAGED',
    'OUT_PENDING_INSPECTION',
    'OUT_APPROVED',
    'OUT_DISPATCHED'
  ));

alter table stock_boxes
  add column if not exists picked_by uuid references profiles(id),
  add column if not exists picked_at timestamptz;
