from calendar import monthrange
from datetime import date, datetime, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ..core.config import get_settings
from ..core.database import get_db
from ..core.security import CurrentUser, get_current_user, require_roles, scoped_warehouse
from ..schemas.wms import AttendanceMark, PayrollConfigUpdate, SalaryPayInput, ShiftCreate

router = APIRouter(prefix="/api/hrms", tags=["hrms"])
managers = require_roles(["manager", "owner"])
owners = require_roles(["owner"])


def _today_ist() -> date:
    return datetime.now(ZoneInfo(get_settings().TIMEZONE)).date()


@router.get("/my-status")
async def my_status(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    today = _today_ist().isoformat()
    cfg_res = await db.table("employee_payroll_config").select("*, shifts(name,start_time,end_time)").eq("user_id", str(user.id)).limit(1).execute()
    logs = (await db.table("attendance_logs")
            .select("*, shifts(name,start_time,end_time)")
            .eq("user_id", str(user.id))
            .order("work_date", desc=True).limit(14).execute()).data
    today_log = next((l for l in logs if l["work_date"] == today), None)
    slips = (await db.table("salary_payments")
             .select("*")
             .eq("user_id", str(user.id))
             .order("month_key", desc=True).limit(6).execute()).data
    return {
        "today": today,
        "today_log": today_log,
        "config": cfg_res.data[0] if cfg_res.data else None,
        "recent_logs": logs,
        "salary_slips": slips,
    }


@router.post("/check-in")
async def check_in(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    today = _today_ist().isoformat()
    existing = (await db.table("attendance_logs").select("*").eq("user_id", str(user.id)).eq("work_date", today).limit(1).execute()).data
    if existing and existing[0].get("check_in_at"):
        raise HTTPException(400, "Already checked in today")

    cfg = (await db.table("employee_payroll_config").select("shift_id").eq("user_id", str(user.id)).limit(1).execute()).data
    shift_id = cfg[0]["shift_id"] if cfg else None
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


@router.post("/check-out")
async def check_out(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    today = _today_ist().isoformat()
    existing = (await db.table("attendance_logs").select("*").eq("user_id", str(user.id)).eq("work_date", today).limit(1).execute()).data
    if not existing or not existing[0].get("check_in_at"):
        raise HTTPException(400, "Check in first before checking out")
    if existing[0].get("check_out_at"):
        raise HTTPException(400, "Already checked out today")
    now_iso = datetime.now(timezone.utc).isoformat()
    return (await db.table("attendance_logs").update({"check_out_at": now_iso}).eq("id", existing[0]["id"]).execute()).data[0]


@router.get("/shifts", dependencies=[Depends(get_current_user)])
async def list_shifts(db: AsyncClient = Depends(get_db)):
    return (await db.table("shifts").select("*, warehouses(name)").order("start_time").execute()).data


@router.post("/shifts", status_code=201, dependencies=[Depends(managers)])
async def create_shift(body: ShiftCreate, db: AsyncClient = Depends(get_db)):
    try:
        return (await db.table("shifts").insert(body.model_dump(mode="json")).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Shift with this name already exists")
        raise


@router.get("/attendance")
async def daily_attendance(work_date: date | None = None, warehouse_id: UUID | None = None,
                           user: CurrentUser = Depends(managers), db: AsyncClient = Depends(get_db)):
    target_date = (work_date or _today_ist()).isoformat()
    wh = scoped_warehouse(user, warehouse_id)

    pq = db.table("profiles").select("id,full_name,role,warehouse_id,warehouses(name)").order("full_name")
    if wh:
        pq = pq.eq("warehouse_id", str(wh))
    staff = (await pq.execute()).data

    cfgs = {c["user_id"]: c for c in (await db.table("employee_payroll_config").select("user_id,shift_id,shifts(name,start_time,end_time)").execute()).data}
    logs = {l["user_id"]: l for l in (await db.table("attendance_logs").select("*, shifts(name,start_time,end_time)").eq("work_date", target_date).execute()).data}

    rows = []
    for s in staff:
        log = logs.get(s["id"])
        cfg = cfgs.get(s["id"])
        rows.append({
            "user_id": s["id"],
            "full_name": s["full_name"],
            "role": s["role"],
            "warehouse_id": s["warehouse_id"],
            "warehouse_name": s["warehouses"]["name"] if s.get("warehouses") else "All Sites",
            "work_date": target_date,
            "shift": (log.get("shifts") if log else None) or (cfg.get("shifts") if cfg else None),
            "shift_id": (log.get("shift_id") if log else None) or (cfg.get("shift_id") if cfg else None),
            "check_in_at": log.get("check_in_at") if log else None,
            "check_out_at": log.get("check_out_at") if log else None,
            "status": log.get("status") if log else "NOT_MARKED",
            "notes": log.get("notes") if log else None,
        })
    return {"work_date": target_date, "items": rows}


@router.post("/attendance/mark")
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


def _month_bounds(month_key: str) -> tuple[str, str]:
    y, m = map(int, month_key.split("-"))
    last_day = monthrange(y, m)[1]
    return f"{y:04d}-{m:02d}-01", f"{y:04d}-{m:02d}-{last_day:02d}"


@router.get("/salary", dependencies=[Depends(owners)])
async def salary_sheet(month: str | None = Query(None, pattern=r"^\d{4}-\d{2}$"),
                       warehouse_id: UUID | None = None,
                       db: AsyncClient = Depends(get_db)):
    month_key = month or _today_ist().strftime("%Y-%m")
    start_d, end_d = _month_bounds(month_key)

    pq = db.table("profiles").select("id,full_name,role,warehouse_id,warehouses(name)").order("full_name")
    if warehouse_id:
        pq = pq.eq("warehouse_id", str(warehouse_id))
    staff = (await pq.execute()).data

    cfgs = {c["user_id"]: c for c in (await db.table("employee_payroll_config").select("*, shifts(name,start_time,end_time)").execute()).data}
    logs = (await db.table("attendance_logs").select("user_id,status").gte("work_date", start_d).lte("work_date", end_d).execute()).data
    pays = {p["user_id"]: p for p in (await db.table("salary_payments").select("*").eq("month_key", month_key).execute()).data}

    counts: dict[str, dict[str, int]] = {}
    for l in logs:
        c = counts.setdefault(l["user_id"], {"PRESENT": 0, "HALF_DAY": 0, "ABSENT": 0, "LEAVE": 0})
        if l["status"] in c:
            c[l["status"]] += 1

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


@router.put("/salary/config/{user_id}", dependencies=[Depends(owners)])
async def update_payroll_config(user_id: UUID, body: PayrollConfigUpdate, db: AsyncClient = Depends(get_db)):
    payload = {
        "user_id": str(user_id),
        "shift_id": str(body.shift_id) if body.shift_id else None,
        "monthly_salary": float(body.monthly_salary),
        "working_days_per_month": body.working_days_per_month,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    return (await db.table("employee_payroll_config").upsert(payload, on_conflict="user_id").execute()).data[0]


@router.post("/salary/pay")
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
