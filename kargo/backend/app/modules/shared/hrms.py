from calendar import monthrange
from datetime import date, datetime, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.config import get_settings
from ...core.database import get_db
from ...core.plans import check_and_consume_trial
from ...core.security import CurrentUser, get_current_user, owner_employee_code_map, owner_scope_id, require_feature, require_roles, scoped_warehouse
from ...schemas.wms import (
    AttendanceMark,
    PayrollConfigUpdate,
    SalaryPayInput,
    ShiftAssignInput,
    ShiftCreate,
    ShiftRequestCreate,
    ShiftRequestResolve,
    WillingToggleInput,
)

router = APIRouter(prefix="/api/hrms", tags=["hrms"])
hrms_basic = require_feature("feat_hrms_attendance", "Tier 2 (Growth)")
hrms_swaps = require_feature("feat_hrms_swaps", "Tier 3 (Operations Pro)")
hrms_payroll = require_feature("feat_hrms_payroll", "Tier 3 (Operations Pro)")
managers = require_roles(["manager", "owner"])
supervisors_plus = require_roles(["supervisor", "manager", "owner"])
owners = require_roles(["owner"])


def _today_ist() -> date:
    return datetime.now(ZoneInfo(get_settings().TIMEZONE)).date()


def _hours_between(check_in: str | None, check_out: str | None) -> float:
    if not check_in or not check_out:
        return 0.0
    try:
        dt_in = datetime.fromisoformat(check_in.replace("Z", "+00:00"))
        dt_out = datetime.fromisoformat(check_out.replace("Z", "+00:00"))
        diff = (dt_out - dt_in).total_seconds()
        return round(diff / 3600.0, 2) if diff > 0 else 0.0
    except ValueError:
        return 0.0


def _period_bounds(ref_date: date) -> tuple[str, str, str, str]:
    week_start = ref_date - timedelta(days=ref_date.weekday())
    week_end = week_start + timedelta(days=6)
    month_start = ref_date.replace(day=1)
    last_day = monthrange(ref_date.year, ref_date.month)[1]
    month_end = ref_date.replace(day=last_day)
    return week_start.isoformat(), week_end.isoformat(), month_start.isoformat(), month_end.isoformat()


@router.get("/my-status", dependencies=[Depends(hrms_basic)])
async def my_status(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    ref_date = _today_ist()
    today = ref_date.isoformat()
    w_start, w_end, m_start, m_end = _period_bounds(ref_date)
    q_start = min(w_start, m_start)
    q_end = max(w_end, m_end)

    cfg_res = await db.table("employee_payroll_config").select("*, shifts(name,start_time,end_time)").eq("user_id", str(user.id)).limit(1).execute()
    logs = (await db.table("attendance_logs")
            .select("*, shifts(name,start_time,end_time)")
            .eq("user_id", str(user.id))
            .order("work_date", desc=True).limit(14).execute()).data
    period_logs = (await db.table("attendance_logs")
                   .select("work_date,check_in_at,check_out_at")
                   .eq("user_id", str(user.id))
                   .gte("work_date", q_start)
                   .lte("work_date", q_end).execute()).data

    enriched_logs = [{**l, "hours": _hours_between(l.get("check_in_at"), l.get("check_out_at"))} for l in logs]
    today_log = next((l for l in enriched_logs if l["work_date"] == today), None)

    daily_hours = today_log["hours"] if today_log else 0.0
    weekly_hours = round(sum(
        _hours_between(l.get("check_in_at"), l.get("check_out_at"))
        for l in period_logs if w_start <= l["work_date"] <= w_end
    ), 2)
    monthly_hours = round(sum(
        _hours_between(l.get("check_in_at"), l.get("check_out_at"))
        for l in period_logs if m_start <= l["work_date"] <= m_end
    ), 2)

    slips = (await db.table("salary_payments")
             .select("*")
             .eq("user_id", str(user.id))
             .order("month_key", desc=True).limit(6).execute()).data
    assigned_swaps = (await db.table("shift_requests")
                      .select("id,work_date,status,requester:profiles!shift_requests_user_id_fkey(full_name,employee_code),"
                              "from_shift:shifts!shift_requests_from_shift_id_fkey(name,start_time,end_time),"
                              "to_shift:shifts!shift_requests_to_shift_id_fkey(name,start_time,end_time)")
                      .eq("replacement_user_id", str(user.id))
                      .eq("status", "APPROVED")
                      .order("work_date", desc=True).limit(10).execute()).data
    return {
        "today": today,
        "employee_code": user.employee_code,
        "today_log": today_log,
        "hours_summary": {
            "daily_hours": daily_hours,
            "weekly_hours": weekly_hours,
            "monthly_hours": monthly_hours,
        },
        "config": cfg_res.data[0] if cfg_res.data else None,
        "recent_logs": enriched_logs,
        "salary_slips": slips,
        "assigned_swaps": assigned_swaps,
    }


@router.post("/willing-to-swap", dependencies=[Depends(hrms_swaps)])
async def set_willing_to_swap(body: WillingToggleInput, user: CurrentUser = Depends(get_current_user),
                              db: AsyncClient = Depends(get_db)):
    return (await db.table("employee_payroll_config").upsert({
        "user_id": str(user.id),
        "willing_to_swap": body.willing_to_swap,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }, on_conflict="user_id").execute()).data[0]


@router.post("/check-in", dependencies=[Depends(hrms_basic)])
async def check_in(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    await check_and_consume_trial(db, owner_scope_id(user))
    today = _today_ist().isoformat()
    existing = (await db.table("attendance_logs").select("*").eq("user_id", str(user.id)).eq("work_date", today).limit(1).execute()).data
    if existing and existing[0].get("check_in_at"):
        raise HTTPException(400, "Already checked in today")

    cfg = (await db.table("employee_payroll_config").select("shift_id").eq("user_id", str(user.id)).limit(1).execute()).data
    shift_id = (existing[0].get("shift_id") if existing else None) or (cfg[0]["shift_id"] if cfg else None)
    now_iso = datetime.now(timezone.utc).isoformat()
    payload = {
        "user_id": str(user.id),
        "warehouse_id": str(user.warehouse_id) if user.warehouse_id else None,
        "shift_id": shift_id,
        "work_date": today,
        "check_in_at": now_iso,
        "status": "PRESENT",
        "marked_by": str(user.id),
    }
    return (await db.table("attendance_logs").upsert(payload, on_conflict="user_id,work_date").execute()).data[0]


@router.post("/check-out", dependencies=[Depends(hrms_basic)])
async def check_out(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    today = _today_ist().isoformat()
    existing = (await db.table("attendance_logs").select("*").eq("user_id", str(user.id)).eq("work_date", today).limit(1).execute()).data
    if not existing or not existing[0].get("check_in_at"):
        raise HTTPException(400, "Check in first before checking out")
    if existing[0].get("check_out_at"):
        raise HTTPException(400, "Already checked out today")
    now_iso = datetime.now(timezone.utc).isoformat()
    return (await db.table("attendance_logs").update({"check_out_at": now_iso}).eq("id", existing[0]["id"]).execute()).data[0]


@router.get("/shifts", dependencies=[Depends(hrms_basic)])
async def list_shifts(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    shifts = (await db.table("shifts").select("*, warehouses(name)").or_(f"owner_id.is.null,owner_id.eq.{oid}").order("start_time").execute()).data
    cfgs = (await db.table("employee_payroll_config")
            .select("user_id,shift_id,willing_to_swap,profiles(id,full_name,role,employee_code,owner_id)")
            .execute()).data
    by_shift: dict[str, list[dict]] = {}
    for c in cfgs:
        p = c.get("profiles")
        if c.get("shift_id") and p and p.get("owner_id") == oid:
            by_shift.setdefault(c["shift_id"], []).append({
                "user_id": p["id"],
                "full_name": p["full_name"],
                "role": p["role"],
                "employee_code": p.get("employee_code"),
                "willing_to_swap": c.get("willing_to_swap", False),
            })
    return [{**s, "assigned_employees": by_shift.get(s["id"], [])} for s in shifts]


@router.post("/shifts", status_code=201, dependencies=[Depends(hrms_basic)])
async def create_shift(body: ShiftCreate, user: CurrentUser = Depends(managers), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    try:
        return (await db.table("shifts").insert(body.model_dump(mode="json") | {"owner_id": oid}).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Shift with this name already exists")
        raise


@router.delete("/shifts/{shift_id}", status_code=204, dependencies=[Depends(managers), Depends(hrms_basic)])
async def delete_shift(shift_id: UUID, db: AsyncClient = Depends(get_db)):
    sid = str(shift_id)
    await db.table("employee_payroll_config").update({"shift_id": None}).eq("shift_id", sid).execute()
    await db.table("attendance_logs").update({"shift_id": None}).eq("shift_id", sid).execute()
    res = await db.table("shifts").delete().eq("id", sid).execute()
    if not res.data:
        raise HTTPException(404, "Shift not found")


@router.post("/shifts/assign", dependencies=[Depends(managers), Depends(hrms_basic)])
async def assign_shift(body: ShiftAssignInput, db: AsyncClient = Depends(get_db)):
    return (await db.table("employee_payroll_config").upsert({
        "user_id": str(body.user_id),
        "shift_id": str(body.shift_id) if body.shift_id else None,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }, on_conflict="user_id").execute()).data[0]


@router.get("/attendance", dependencies=[Depends(hrms_basic)])
async def daily_attendance(work_date: date | None = None, warehouse_id: UUID | None = None,
                           user: CurrentUser = Depends(managers), db: AsyncClient = Depends(get_db)):
    ref_date = work_date or _today_ist()
    target_date = ref_date.isoformat()
    w_start, w_end, m_start, m_end = _period_bounds(ref_date)
    q_start = min(w_start, m_start)
    q_end = max(w_end, m_end)
    wh = scoped_warehouse(user, warehouse_id)
    oid = owner_scope_id(user)

    pq = db.table("profiles").select("*, warehouses:warehouses!profiles_warehouse_id_fkey(name)").eq("owner_id", oid).order("full_name")
    if wh:
        pq = pq.eq("warehouse_id", str(wh))
    staff = (await pq.execute()).data
    staff_ids = [s["id"] for s in staff]
    if not staff_ids:
        return {"work_date": target_date, "items": []}

    cfgs = {c["user_id"]: c for c in (await db.table("employee_payroll_config").select("user_id,shift_id,willing_to_swap,shifts(name,start_time,end_time)").in_("user_id", staff_ids).execute()).data}
    logs = {l["user_id"]: l for l in (await db.table("attendance_logs").select("*, shifts(name,start_time,end_time)").in_("user_id", staff_ids).eq("work_date", target_date).execute()).data}
    period_logs = (await db.table("attendance_logs")
                   .select("user_id,work_date,check_in_at,check_out_at")
                   .in_("user_id", staff_ids)
                   .gte("work_date", q_start)
                   .lte("work_date", q_end).execute()).data

    weekly_totals: dict[str, float] = {}
    monthly_totals: dict[str, float] = {}
    for pl in period_logs:
        hrs = _hours_between(pl.get("check_in_at"), pl.get("check_out_at"))
        if hrs <= 0:
            continue
        uid = pl["user_id"]
        if w_start <= pl["work_date"] <= w_end:
            weekly_totals[uid] = round(weekly_totals.get(uid, 0.0) + hrs, 2)
        if m_start <= pl["work_date"] <= m_end:
            monthly_totals[uid] = round(monthly_totals.get(uid, 0.0) + hrs, 2)

    code_map = await owner_employee_code_map(db, owner_scope_id(user))
    rows = []
    for s in staff:
        log = logs.get(s["id"])
        cfg = cfgs.get(s["id"])
        daily_hrs = _hours_between(log.get("check_in_at"), log.get("check_out_at")) if log else 0.0
        rows.append({
            "user_id": s["id"],
            "employee_code": code_map.get(s["id"], s.get("employee_code")),
            "full_name": s["full_name"],
            "role": s["role"],
            "warehouse_id": s["warehouse_id"],
            "warehouse_name": s["warehouses"]["name"] if s.get("warehouses") else "All Sites",
            "work_date": target_date,
            "assigned_shift": cfg.get("shifts") if cfg else None,
            "worked_shift": log.get("shifts") if log else None,
            "shift": (log.get("shifts") if log else None) or (cfg.get("shifts") if cfg else None),
            "shift_id": (log.get("shift_id") if log else None) or (cfg.get("shift_id") if cfg else None),
            "willing_to_swap": cfg.get("willing_to_swap", False) if cfg else False,
            "check_in_at": log.get("check_in_at") if log else None,
            "check_out_at": log.get("check_out_at") if log else None,
            "daily_hours": daily_hrs,
            "weekly_hours": weekly_totals.get(s["id"], 0.0),
            "monthly_hours": monthly_totals.get(s["id"], 0.0),
            "status": log.get("status") if log else "NOT_MARKED",
            "notes": log.get("notes") if log else None,
        })
    return {"work_date": target_date, "items": rows}


@router.post("/attendance/mark", dependencies=[Depends(hrms_basic)])
async def mark_attendance(body: AttendanceMark, user: CurrentUser = Depends(managers), db: AsyncClient = Depends(get_db)):
    prof = (await db.table("profiles").select("id,warehouse_id").eq("id", str(body.user_id)).limit(1).execute()).data
    if not prof:
        raise HTTPException(404, "Employee not found")
    if user.role != "owner" and prof[0].get("warehouse_id") != (str(user.warehouse_id) if user.warehouse_id else None):
        raise HTTPException(403, "Cannot mark attendance outside your assigned warehouse/store")

    payload = {
        "user_id": str(body.user_id),
        "warehouse_id": prof[0].get("warehouse_id"),
        "shift_id": str(body.shift_id) if body.shift_id else None,
        "work_date": body.work_date.isoformat(),
        "status": body.status,
        "notes": body.notes,
        "marked_by": str(user.id),
    }
    return (await db.table("attendance_logs").upsert(payload, on_conflict="user_id,work_date").execute()).data[0]


@router.get("/shift-requests", dependencies=[Depends(hrms_swaps)])
async def list_shift_requests(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    q = (db.table("shift_requests")
         .select("*, requester:profiles!shift_requests_user_id_fkey(id,full_name,role,employee_code), "
                 "replacement:profiles!shift_requests_replacement_user_id_fkey(id,full_name,employee_code), "
                 "from_shift:shifts!shift_requests_from_shift_id_fkey(name,start_time,end_time), "
                 "to_shift:shifts!shift_requests_to_shift_id_fkey(name,start_time,end_time)")
         .order("created_at", desc=True).limit(50))
    oid = owner_scope_id(user)
    if user.role not in ("manager", "owner"):
        q = q.eq("user_id", str(user.id))
    else:
        wh_rows = (await db.table("warehouses").select("id").eq("owner_id", oid).execute()).data
        wh_ids = [w["id"] for w in wh_rows]
        if not wh_ids:
            return {"items": [], "candidates": []}
        q = q.in_("warehouse_id", wh_ids)
    reqs = (await q.execute()).data

    candidates: list[dict] = []
    if user.role in ("manager", "owner"):
        pq = db.table("profiles").select("id,full_name,role,employee_code,warehouse_id").eq("owner_id", oid).order("full_name")
        if user.role != "owner" and user.warehouse_id:
            pq = pq.eq("warehouse_id", str(user.warehouse_id))
        staff = (await pq.execute()).data
        cfgs = {c["user_id"]: c for c in (await db.table("employee_payroll_config").select("user_id,shift_id,willing_to_swap").execute()).data}
        code_map = await owner_employee_code_map(db, oid)
        candidates = [
            {**s, "employee_code": code_map.get(s["id"], s.get("employee_code")), "shift_id": cfgs.get(s["id"], {}).get("shift_id"), "willing_to_swap": cfgs.get(s["id"], {}).get("willing_to_swap", False)}
            for s in staff
        ]
    return {"items": reqs, "candidates": candidates}


@router.post("/shift-requests", status_code=201, dependencies=[Depends(hrms_swaps)])
async def create_shift_request(body: ShiftRequestCreate, user: CurrentUser = Depends(get_current_user),
                               db: AsyncClient = Depends(get_db)):
    cfg = (await db.table("employee_payroll_config").select("shift_id").eq("user_id", str(user.id)).limit(1).execute()).data
    from_shift_id = cfg[0]["shift_id"] if cfg else None
    return (await db.table("shift_requests").insert({
        "user_id": str(user.id),
        "warehouse_id": str(user.warehouse_id) if user.warehouse_id else None,
        "work_date": body.work_date.isoformat(),
        "from_shift_id": from_shift_id,
        "to_shift_id": str(body.to_shift_id),
        "reason": body.reason,
        "status": "PENDING",
    }).execute()).data[0]


@router.post("/shift-requests/{req_id}/resolve", dependencies=[Depends(hrms_swaps)])
async def resolve_shift_request(req_id: UUID, body: ShiftRequestResolve,
                                user: CurrentUser = Depends(managers),
                                db: AsyncClient = Depends(get_db)):
    res = await db.table("shift_requests").select("*").eq("id", str(req_id)).limit(1).execute()
    if not res.data:
        raise HTTPException(404, "Shift request not found")
    req = res.data[0]
    if req["status"] != "PENDING":
        raise HTTPException(400, "Request already resolved")

    if body.action == "REJECT":
        return (await db.table("shift_requests").update({
            "status": "REJECTED",
            "reviewed_by": str(user.id),
            "reviewed_at": datetime.now(timezone.utc).isoformat(),
        }).eq("id", str(req_id)).execute()).data[0]

    rep_id = str(body.replacement_user_id) if body.replacement_user_id else None
    if body.auto_assign and not rep_id:
        pq = db.table("profiles").select("id").neq("id", req["user_id"])
        if req.get("warehouse_id"):
            pq = pq.eq("warehouse_id", req["warehouse_id"])
        others = [p["id"] for p in (await pq.execute()).data]
        if others:
            cfgs = (await db.table("employee_payroll_config").select("user_id,shift_id,willing_to_swap").in_("user_id", others).execute()).data
            willing_on_target = [c["user_id"] for c in cfgs if c.get("willing_to_swap") and c.get("shift_id") == req["to_shift_id"]]
            willing_any = [c["user_id"] for c in cfgs if c.get("willing_to_swap")]
            rep_id = (willing_on_target or willing_any or [None])[0]

    # Update requester's shift for that work_date
    await db.table("attendance_logs").upsert({
        "user_id": req["user_id"],
        "warehouse_id": req.get("warehouse_id"),
        "shift_id": req["to_shift_id"],
        "work_date": req["work_date"],
        "status": "PRESENT",
        "notes": f"Shift changed via request",
        "marked_by": str(user.id),
    }, on_conflict="user_id,work_date").execute()

    # If replacement found/chosen, assign them the covered shift (from_shift_id or to_shift_id)
    cover_shift_id = req.get("from_shift_id") or req.get("to_shift_id")
    if rep_id and cover_shift_id:
        await db.table("attendance_logs").upsert({
            "user_id": rep_id,
            "warehouse_id": req.get("warehouse_id"),
            "shift_id": cover_shift_id,
            "work_date": req["work_date"],
            "status": "PRESENT",
            "notes": "Auto-assigned shift cover",
            "marked_by": str(user.id),
        }, on_conflict="user_id,work_date").execute()

    return (await db.table("shift_requests").update({
        "status": "APPROVED",
        "replacement_user_id": rep_id,
        "reviewed_by": str(user.id),
        "reviewed_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", str(req_id)).execute()).data[0]


def _month_bounds(month_key: str) -> tuple[str, str]:
    y, m = map(int, month_key.split("-"))
    last_day = monthrange(y, m)[1]
    return f"{y:04d}-{m:02d}-01", f"{y:04d}-{m:02d}-{last_day:02d}"


@router.get("/salary", dependencies=[Depends(hrms_payroll)])
async def salary_sheet(month: str | None = Query(None, pattern=r"^\d{4}-\d{2}$"),
                       warehouse_id: UUID | None = None,
                       user: CurrentUser = Depends(owners),
                       db: AsyncClient = Depends(get_db)):
    month_key = month or _today_ist().strftime("%Y-%m")
    start_d, end_d = _month_bounds(month_key)
    oid = owner_scope_id(user)

    pq = db.table("profiles").select("*, warehouses:warehouses!profiles_warehouse_id_fkey(name)").eq("owner_id", oid).order("full_name")
    if warehouse_id:
        pq = pq.eq("warehouse_id", str(warehouse_id))
    staff = (await pq.execute()).data
    staff_ids = [s["id"] for s in staff]
    if not staff_ids:
        return {"month_key": month_key, "items": []}

    cfgs = {c["user_id"]: c for c in (await db.table("employee_payroll_config").select("*, shifts(name,start_time,end_time)").in_("user_id", staff_ids).execute()).data}
    logs = (await db.table("attendance_logs").select("user_id,status").in_("user_id", staff_ids).gte("work_date", start_d).lte("work_date", end_d).execute()).data
    pays = {p["user_id"]: p for p in (await db.table("salary_payments").select("*").in_("user_id", staff_ids).eq("month_key", month_key).execute()).data}

    counts: dict[str, dict[str, int]] = {}
    for l in logs:
        c = counts.setdefault(l["user_id"], {"PRESENT": 0, "HALF_DAY": 0, "ABSENT": 0, "LEAVE": 0})
        if l["status"] in c:
            c[l["status"]] += 1

    code_map = await owner_employee_code_map(db, owner_scope_id(user))
    rows = []
    for s in staff:
        uid = s["id"]
        cfg = cfgs.get(uid, {})
        base = float(cfg.get("monthly_salary") or 0)
        wd = int(cfg.get("working_days_per_month") or 26)
        st = counts.get(uid, {"PRESENT": 0, "HALF_DAY": 0, "ABSENT": 0, "LEAVE": 0})
        eff_days = st["PRESENT"] + 0.5 * st["HALF_DAY"]
        earned = round((base / wd) * eff_days, 2) if wd > 0 else 0.0
        paid = pays.get(uid)
        rows.append({
            "user_id": uid,
            "employee_code": code_map.get(uid, s.get("employee_code")),
            "full_name": s["full_name"],
            "role": s["role"],
            "warehouse_name": s["warehouses"]["name"] if s.get("warehouses") else "All Sites",
            "shift": cfg.get("shifts"),
            "shift_id": cfg.get("shift_id"),
            "monthly_salary": base,
            "working_days_per_month": wd,
            "present_days": st["PRESENT"],
            "half_days": st["HALF_DAY"],
            "absent_days": st["ABSENT"],
            "leave_days": st["LEAVE"],
            "effective_days": eff_days,
            "calculated_earned": earned,
            "payment": paid,
        })
    return {"month_key": month_key, "items": rows}


@router.put("/salary/config/{user_id}", dependencies=[Depends(owners), Depends(hrms_payroll)])
async def update_payroll_config(user_id: UUID, body: PayrollConfigUpdate, db: AsyncClient = Depends(get_db)):
    payload = {
        "user_id": str(user_id),
        "shift_id": str(body.shift_id) if body.shift_id else None,
        "monthly_salary": float(body.monthly_salary),
        "working_days_per_month": body.working_days_per_month,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    return (await db.table("employee_payroll_config").upsert(payload, on_conflict="user_id").execute()).data[0]


@router.post("/salary/pay", dependencies=[Depends(hrms_payroll)])
async def pay_salary(body: SalaryPayInput, user: CurrentUser = Depends(owners), db: AsyncClient = Depends(get_db)):
    start_d, end_d = _month_bounds(body.month_key)
    cfg_res = (await db.table("employee_payroll_config").select("*").eq("user_id", str(body.user_id)).limit(1).execute()).data
    base = float(cfg_res[0]["monthly_salary"]) if cfg_res else 0.0
    wd = int(cfg_res[0]["working_days_per_month"]) if cfg_res else 26

    logs = (await db.table("attendance_logs").select("status").eq("user_id", str(body.user_id)).gte("work_date", start_d).lte("work_date", end_d).execute()).data
    eff_days = sum(1.0 if l["status"] == "PRESENT" else 0.5 if l["status"] == "HALF_DAY" else 0.0 for l in logs)
    earned = round((base / wd) * eff_days, 2) if wd > 0 else 0.0
    net = round(max(0.0, earned + float(body.bonus) - float(body.deductions)), 2)

    payload = {
        "user_id": str(body.user_id),
        "month_key": body.month_key,
        "present_days": eff_days,
        "base_salary": base,
        "bonus": float(body.bonus),
        "deductions": float(body.deductions),
        "net_payable": net,
        "status": "PAID",
        "paid_at": datetime.now(timezone.utc).isoformat(),
        "paid_by": str(user.id),
    }
    return (await db.table("salary_payments").upsert(payload, on_conflict="user_id,month_key").execute()).data[0]
