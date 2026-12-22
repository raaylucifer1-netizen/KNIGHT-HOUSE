import secrets
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.database import get_db
from ...core.plans import TIER_CONFIG, TIER_ORDER, get_owner_subscription, resolve_plan
from ...core.security import CurrentUser, get_current_user, owner_employee_code_map, require_roles, validate_real_email
from ...schemas.wms import InviteAccept, InviteCreate, LocationCreate, OwnerSignup, StaffCreate, StaffUpdate, SubscriptionUpgradeInput

router = APIRouter(prefix="/api/auth", tags=["auth"])


async def _next_employee_code(db: AsyncClient, owner_id: str) -> str:
    rows = (await db.table("profiles").select("employee_code").eq("owner_id", owner_id).execute()).data
    nums = []
    for r in rows:
        code = (r.get("employee_code") or "").strip()
        if code.startswith("EMP-") and code[4:].isdigit():
            nums.append(int(code[4:]))
    next_num = (max(nums) + 1) if nums else 0
    return f"EMP-{next_num:04d}"


async def _upsert_profile_with_code(db: AsyncClient, row: dict, owner_id: str):
    code = await _next_employee_code(db, owner_id)
    try:
        return await db.table("profiles").upsert({**row, "employee_code": code}).execute()
    except APIError as e:
        # Fallback only if global unique constraint profiles_employee_code_key hasn't been dropped yet
        if e.code == "23505":
            return await db.table("profiles").upsert(row).execute()
        raise


@router.get("/me", response_model=CurrentUser)
async def me(user: CurrentUser = Depends(get_current_user)):
    return user


@router.post("/signup-owner", status_code=201)
async def signup_owner(body: OwnerSignup, db: AsyncClient = Depends(get_db)):
    email = validate_real_email(body.email)
    try:
        auth_res = await db.auth.admin.create_user({
            "email": email,
            "password": body.password,
            "email_confirm": True,
            "user_metadata": {"full_name": body.full_name},
        })
    except Exception as e:
        msg = str(e)
        if "already" in msg.lower() or "registered" in msg.lower() or "exists" in msg.lower():
            raise HTTPException(409, "An account with this email already exists. Please sign in instead.")
        raise HTTPException(400, f"Signup failed: {msg}")

    if not auth_res.user:
        raise HTTPException(400, "Could not create user account")
    uid = str(auth_res.user.id)

    try:
        await _upsert_profile_with_code(db, {
            "id": uid,
            "full_name": body.full_name,
            "role": "owner",
            "warehouse_id": None,
            "owner_id": uid,
        }, uid)
    except APIError as e:
        if e.code == "23503":
            raise HTTPException(409, "An account with this email already exists. Please sign in instead.")
        raise HTTPException(400, f"Profile setup failed: {e.message}")

    try:
        wh = (await db.table("warehouses").insert({
            "name": body.business_name,
            "location": body.location,
            "location_type": "warehouse",
            "owner_id": uid,
        }).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Business/Warehouse name already exists")
        raise HTTPException(400, f"Workspace creation failed: {e.message}")

    # Provision subscription tier for the new owner
    plan = resolve_plan(body.tier)
    try:
        await db.table("owner_subscriptions").upsert({
            "owner_id": uid,
            "tier": plan["tier"],
            "status": "active",
            "seat_limit": plan["seat_limit"],
            "warehouse_limit": plan["warehouse_limit"],
            "labels_daily_limit": plan["labels_daily_limit"],
        }).execute()
    except APIError:
        pass

    # Provision starter shelf & categories for the new owner's ecosystem (best-effort)
    try:
        await db.table("warehouse_shelves").insert({
            "owner_id": uid,
            "warehouse_id": wh["id"],
            "shelf_code": "A-01-R1",
            "zone": "Zone A",
            "rack": "Rack 1",
            "description": "Default Starter Shelf",
        }).execute()
    except APIError:
        pass
    try:
        await db.table("categories").insert([
            {"owner_id": uid, "name": "General"},
            {"owner_id": uid, "name": "Packaged Foods"},
        ]).execute()
    except APIError:
        pass

    return {
        "message": "Account created! You can now sign in with your email and password.",
        "email": email,
        "email_verified": True,
    }


@router.get("/warehouses")
async def warehouses(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    q = db.table("warehouses").select("id,name,location,location_type").order("name")
    if user.role != "owner":
        q = q.eq("id", str(user.warehouse_id))
    elif user.owner_id:
        q = q.eq("owner_id", str(user.owner_id))
    return (await q.execute()).data


@router.get("/locations")
async def all_locations(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    """All warehouses and stores for the owner's organization."""
    q = db.table("warehouses").select("id,name,location,location_type").order("name")
    if user.owner_id:
        q = q.eq("owner_id", str(user.owner_id))
    return (await q.execute()).data


async def _enforce_role_and_seats(db: AsyncClient, user: CurrentUser, role: str, check_seat: bool = True):
    oid = str(user.owner_id or user.id)
    sub = await get_owner_subscription(db, oid)
    if role not in sub["allowed_roles"]:
        needed = "Tier 2 (Growth)" if role == "supervisor" else "Tier 3 (Operations Pro)"
        raise HTTPException(403, f"Role '{role}' is locked on {sub['name']}. Upgrade to {needed} to unlock it.")
    if check_seat and sub["seat_limit"] is not None:
        existing = (await db.table("profiles").select("id").eq("owner_id", oid).execute()).data
        if len(existing) >= sub["seat_limit"]:
            raise HTTPException(403, f"Seat limit reached ({len(existing)}/{sub['seat_limit']} on {sub['name']}). Upgrade your plan to add more staff.")


@router.get("/subscription")
async def get_subscription(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    oid = str(user.owner_id or user.id)
    sub = await get_owner_subscription(db, oid)
    seats_used = len((await db.table("profiles").select("id").eq("owner_id", oid).execute()).data)
    warehouses_used = len((await db.table("warehouses").select("id").eq("owner_id", oid).execute()).data)
    return {
        "current": sub,
        "usage": {
            "seats_used": seats_used,
            "warehouses_used": warehouses_used,
        },
        "tiers": [TIER_CONFIG[t] for t in TIER_ORDER],
    }


@router.post("/subscription/upgrade")
async def upgrade_subscription(body: SubscriptionUpgradeInput, user: CurrentUser = Depends(require_roles(["owner"])),
                               db: AsyncClient = Depends(get_db)):
    oid = str(user.owner_id or user.id)
    plan = resolve_plan(body.tier)
    payload = {
        "owner_id": oid,
        "tier": plan["tier"],
        "status": "active",
        "seat_limit": plan["seat_limit"],
        "warehouse_limit": plan["warehouse_limit"],
        "labels_daily_limit": plan["labels_daily_limit"],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        await db.table("owner_subscriptions").upsert(payload).execute()
    except APIError as e:
        raise HTTPException(400, f"Could not update subscription: {e.message}")
    return {"message": f"Switched to {plan['name']}", "current": plan}


@router.post("/locations", status_code=201)
async def create_location(body: LocationCreate, user: CurrentUser = Depends(require_roles(["owner"])),
                          db: AsyncClient = Depends(get_db)):
    oid = str(user.owner_id or user.id)
    sub = await get_owner_subscription(db, oid)
    if sub["warehouse_limit"] is not None:
        existing_wh = (await db.table("warehouses").select("id").eq("owner_id", oid).execute()).data
        if len(existing_wh) >= sub["warehouse_limit"]:
            raise HTTPException(403, f"Warehouse hub limit reached ({len(existing_wh)}/{sub['warehouse_limit']} on {sub['name']}). Upgrade your plan to add more hubs.")
    payload = body.model_dump(mode="json") | {"owner_id": oid}
    try:
        return (await db.table("warehouses").insert(payload).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Location with this name already exists")
        raise


@router.get("/staff")
async def list_staff(user: CurrentUser = Depends(require_roles(["owner"])), db: AsyncClient = Depends(get_db)):
    oid = str(user.owner_id or user.id)
    profiles = (await db.table("profiles")
                .select("*,warehouses:warehouses!profiles_warehouse_id_fkey(name)")
                .eq("owner_id", oid)
                .order("created_at", desc=True).execute()).data
    code_map = await owner_employee_code_map(db, oid)
    users = await db.auth.admin.list_users()
    user_map = {str(u.id): {"email": u.email, "last_sign_in_at": str(u.last_sign_in_at) if u.last_sign_in_at else None} for u in users}
    return [{**p, "employee_code": code_map.get(p["id"], p.get("employee_code")), **user_map.get(p["id"], {"email": None, "last_sign_in_at": None})} for p in profiles]


@router.post("/staff", status_code=201)
async def create_staff(body: StaffCreate, user: CurrentUser = Depends(require_roles(["owner"])),
                       db: AsyncClient = Depends(get_db)):
    await _enforce_role_and_seats(db, user, body.role, check_seat=True)
    email = validate_real_email(body.email)
    try:
        created = await db.auth.admin.create_user({
            "email": email,
            "password": body.password,
            "email_confirm": True,
        })
    except Exception as e:
        raise HTTPException(400, f"Could not create auth user: {e}")

    uid = created.user.id
    oid = str(user.owner_id or user.id)
    row = {
        "id": str(uid),
        "full_name": body.full_name,
        "role": body.role,
        "warehouse_id": str(body.warehouse_id) if body.role != "owner" and body.warehouse_id else None,
        "owner_id": oid,
    }
    try:
        res = await _upsert_profile_with_code(db, row, oid)
    except APIError as e:
        raise HTTPException(400, f"Could not save staff profile: {e.message}")
    code_map = await owner_employee_code_map(db, oid)
    data = res.data[0]
    data["employee_code"] = code_map.get(data["id"], data.get("employee_code"))
    return data


@router.patch("/staff/{user_id}")
async def update_staff(user_id: UUID, body: StaffUpdate, user: CurrentUser = Depends(require_roles(["owner"])),
                       db: AsyncClient = Depends(get_db)):
    changes = body.model_dump(mode="json", exclude_unset=True)
    if changes.get("role"):
        await _enforce_role_and_seats(db, user, changes["role"], check_seat=False)
    if changes.get("role") == "owner":
        changes["warehouse_id"] = None
    if not changes:
        raise HTTPException(400, "Nothing to update")
    oid = str(user.owner_id or user.id)
    res = await db.table("profiles").update(changes).eq("id", str(user_id)).eq("owner_id", oid).execute()
    if not res.data:
        raise HTTPException(404, "Staff member not found")
    return res.data[0]


@router.post("/invites", status_code=201)
async def create_invite(body: InviteCreate, user: CurrentUser = Depends(require_roles(["owner"])),
                        db: AsyncClient = Depends(get_db)):
    await _enforce_role_and_seats(db, user, body.role, check_seat=True)
    token = secrets.token_urlsafe(16)
    oid = str(user.owner_id or user.id)
    inv = (await db.table("staff_invites").insert({
        "token": token,
        "owner_id": oid,
        "role": body.role,
        "warehouse_id": str(body.warehouse_id),
        "created_by": str(user.id),
    }).execute()).data[0]
    return inv


@router.get("/invites/{token}")
async def get_invite(token: str, db: AsyncClient = Depends(get_db)):
    res = (await db.table("staff_invites")
           .select("id,role,warehouse_id,used_at,expires_at,warehouses(name),owner:profiles!staff_invites_owner_id_fkey(full_name)")
           .eq("token", token).limit(1).execute()).data
    if not res:
        raise HTTPException(404, "Invalid invite link")
    inv = res[0]
    if inv.get("used_at"):
        raise HTTPException(400, "This invite link has already been used")
    if datetime.fromisoformat(inv["expires_at"]) < datetime.now(timezone.utc):
        raise HTTPException(400, "This invite link has expired")
    return {
        "role": inv["role"],
        "warehouse_name": inv["warehouses"]["name"] if inv.get("warehouses") else "",
        "owner_name": inv["owner"]["full_name"] if inv.get("owner") else "Owner",
    }


@router.post("/invites/{token}/accept", status_code=201)
async def accept_invite(token: str, body: InviteAccept, db: AsyncClient = Depends(get_db)):
    email = validate_real_email(body.email)
    res = await db.table("staff_invites").select("*").eq("token", token).limit(1).execute()
    if not res.data:
        raise HTTPException(404, "Invalid invite link")
    inv = res.data[0]
    if inv.get("used_at"):
        raise HTTPException(400, "This invite link has already been used")
    if datetime.fromisoformat(inv["expires_at"]) < datetime.now(timezone.utc):
        raise HTTPException(400, "This invite link has expired")

    try:
        auth_res = await db.auth.admin.create_user({
            "email": email,
            "password": body.password,
            "email_confirm": True,
            "user_metadata": {"full_name": body.full_name},
        })
    except Exception as e:
        msg = str(e)
        if "already" in msg.lower() or "registered" in msg.lower() or "exists" in msg.lower():
            raise HTTPException(409, "An account with this email already exists. Please sign in instead.")
        raise HTTPException(400, f"Registration failed: {msg}")

    if not auth_res.user:
        raise HTTPException(400, "Could not create account")
    uid = str(auth_res.user.id)

    await _upsert_profile_with_code(db, {
        "id": uid,
        "full_name": body.full_name,
        "role": inv["role"],
        "warehouse_id": inv["warehouse_id"],
        "owner_id": inv["owner_id"],
    }, str(inv["owner_id"]))

    await db.table("staff_invites").update({
        "used_by": uid,
        "used_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", inv["id"]).execute()

    return {
        "message": "Account created! Check your email inbox to verify your email, then sign in.",
        "role": inv["role"],
        "email": email,
        "email_verified": bool(auth_res.user.email_confirmed_at),
    }
