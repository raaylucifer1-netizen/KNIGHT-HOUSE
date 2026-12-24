import asyncio
import hashlib
import json
import secrets
import smtplib
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.config import get_settings
from ...core.database import get_db
from ...core.plans import PAID_TIER_ORDER, TIER_CONFIG, get_owner_subscription, resolve_plan
from ...core.security import CurrentUser, bearer, decode_token, get_current_user, owner_employee_code_map, require_roles, validate_real_email
from ...schemas.wms import (
    InviteAccept, InviteCreate, LocationCreate, OAuthOwnerCompleteInput,
    OtpSendInput, OtpVerifyInput, OwnerSignup, StaffCreate, StaffDeleteInput, StaffUpdate, SubscriptionUpgradeInput,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


async def _next_employee_code(db: AsyncClient, owner_id: str) -> str:
    rows = (await db.table("profiles").select("employee_code").eq("owner_id", owner_id).execute()).data
    used: set[int] = set()
    for r in rows:
        code = (r.get("employee_code") or "").strip()
        if code.startswith("EMP-") and code[4:].isdigit():
            used.add(int(code[4:]))
    next_num = 0
    while next_num in used:
        next_num += 1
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


def _hash_otp(email: str, otp: str) -> str:
    secret = get_settings().SUPABASE_JWT_SECRET or "kargo-otp"
    return hashlib.sha256(f"{email}:{otp}:{secret}".encode()).hexdigest()


def _deliver_otp_email(email: str, otp: str) -> None:
    s = get_settings()
    subject = "Your KARGO Verification Code"
    html = f"<p>Your KARGO verification code is <strong>{otp}</strong>. It expires in 10 minutes.</p>"
    if s.RESEND_API_KEY:
        req = urllib.request.Request(
            "https://api.resend.com/emails",
            data=json.dumps({"from": s.SMTP_FROM, "to": [email], "subject": subject, "html": html}).encode(),
            headers={"Authorization": f"Bearer {s.RESEND_API_KEY}", "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            if resp.status >= 400:
                raise RuntimeError("Resend email delivery failed")
        return
    if s.SMTP_HOST and s.SMTP_USER and s.SMTP_PASS:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = s.SMTP_FROM
        msg["To"] = email
        msg.set_content(f"Your KARGO verification code is: {otp} (valid for 10 minutes).")
        with smtplib.SMTP(s.SMTP_HOST, s.SMTP_PORT, timeout=15) as smtp:
            smtp.starttls()
            smtp.login(s.SMTP_USER, s.SMTP_PASS)
            smtp.send_message(msg)
        return
    raise HTTPException(
        503,
        "Email OTP service is not configured yet — please click 'Continue with Google' to verify your real email.",
    )


async def _provision_owner_workspace(db: AsyncClient, uid: str, full_name: str, business_name: str, location: str):
    try:
        await _upsert_profile_with_code(db, {
            "id": uid,
            "full_name": full_name,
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
            "name": business_name,
            "location": location,
            "location_type": "warehouse",
            "owner_id": uid,
        }).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Business/Warehouse name already exists")
        raise HTTPException(400, f"Workspace creation failed: {e.message}")

    plan = resolve_plan("free_trial")
    try:
        await db.table("owner_subscriptions").upsert({
            "owner_id": uid,
            "tier": "free_trial",
            "status": "trialing",
            "seat_limit": plan["seat_limit"],
            "warehouse_limit": plan["warehouse_limit"],
            "labels_daily_limit": plan["labels_daily_limit"],
            "trial_uses_used": 0,
            "trial_uses_limit": 3,
        }).execute()
    except APIError:
        pass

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
    return wh


@router.post("/send-otp")
async def send_otp(body: OtpSendInput, db: AsyncClient = Depends(get_db)):
    email = validate_real_email(body.email)
    otp = f"{secrets.randbelow(900000) + 100000}"
    expires = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
    try:
        await db.table("email_verifications").upsert({
            "email": email,
            "otp_hash": _hash_otp(email, otp),
            "expires_at": expires,
            "verified_at": None,
            "attempts": 0,
        }).execute()
    except APIError as e:
        raise HTTPException(500, f"Could not initialize verification: {e.message}")

    await asyncio.to_thread(_deliver_otp_email, email, otp)
    return {"message": f"Verification code sent to {email}. Check your inbox."}


@router.post("/verify-otp")
async def verify_otp(body: OtpVerifyInput, db: AsyncClient = Depends(get_db)):
    email = validate_real_email(body.email)
    res = (await db.table("email_verifications").select("*").eq("email", email).limit(1).execute()).data
    if not res:
        raise HTTPException(400, "Please request a verification code first.")
    rec = res[0]
    if int(rec.get("attempts") or 0) >= 5:
        raise HTTPException(429, "Too many failed attempts. Please request a new code.")
    if datetime.fromisoformat(rec["expires_at"]) < datetime.now(timezone.utc):
        raise HTTPException(400, "Verification code expired. Please request a new code.")
    if rec["otp_hash"] != _hash_otp(email, body.otp.strip()):
        await db.table("email_verifications").update({"attempts": int(rec.get("attempts") or 0) + 1}).eq("email", email).execute()
        raise HTTPException(400, "Invalid verification code.")
    await db.table("email_verifications").update({"verified_at": datetime.now(timezone.utc).isoformat()}).eq("email", email).execute()
    return {"verified": True, "email": email}


@router.post("/signup-owner", status_code=201)
async def signup_owner(body: OwnerSignup, db: AsyncClient = Depends(get_db)):
    email = validate_real_email(body.email)
    ver = (await db.table("email_verifications").select("*").eq("email", email).limit(1).execute()).data
    if not ver:
        raise HTTPException(400, "Please verify your real email with a 6-digit OTP first.")
    rec = ver[0]
    if rec["otp_hash"] != _hash_otp(email, body.otp.strip()):
        raise HTTPException(400, "Invalid verification code.")
    if datetime.fromisoformat(rec["expires_at"]) < datetime.now(timezone.utc) and not rec.get("verified_at"):
        raise HTTPException(400, "Verification code expired. Please request a new code.")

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

    await _provision_owner_workspace(db, uid, body.full_name, body.business_name, body.location)

    return {
        "message": "Ecosystem created with 3 free trial uses! You can now sign in.",
        "email": email,
        "email_verified": True,
    }


@router.post("/complete-oauth-owner", status_code=201)
async def complete_oauth_owner(body: OAuthOwnerCompleteInput,
                               creds: HTTPAuthorizationCredentials | None = Depends(bearer),
                               db: AsyncClient = Depends(get_db)):
    if creds is None:
        raise HTTPException(401, "Missing bearer token")
    try:
        claims = await asyncio.to_thread(decode_token, creds.credentials)
    except Exception:
        raise HTTPException(401, "Invalid or expired OAuth token")
    uid = str(claims["sub"])
    existing = (await db.table("profiles").select("id,role").eq("id", uid).limit(1).execute()).data
    if existing:
        return {"message": "Workspace already exists", "role": existing[0]["role"]}

    await _provision_owner_workspace(db, uid, body.full_name, body.business_name, body.location)
    return {"message": "Ecosystem created with 3 free trial uses!", "role": "owner"}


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
        "tiers": [TIER_CONFIG[t] for t in PAID_TIER_ORDER],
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


def _verify_owner_password_sync(email: str, password: str) -> bool:
    s = get_settings()
    url = f"{s.SUPABASE_URL.rstrip('/')}/auth/v1/token?grant_type=password"
    req = urllib.request.Request(
        url,
        data=json.dumps({"email": email, "password": password}).encode(),
        headers={"apikey": s.SUPABASE_SERVICE_ROLE_KEY, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status == 200
    except urllib.error.HTTPError:
        return False


@router.delete("/staff/{user_id}")
async def delete_staff(
    user_id: UUID,
    body: StaffDeleteInput = Body(...),
    user: CurrentUser = Depends(require_roles(["owner"])),
    db: AsyncClient = Depends(get_db),
):
    oid = str(user.owner_id or user.id)
    if str(user_id) == str(user.id):
        raise HTTPException(400, "You cannot delete your own owner account")

    target_rows = (
        await db.table("profiles")
        .select("id,full_name,employee_code,owner_id")
        .eq("id", str(user_id))
        .eq("owner_id", oid)
        .limit(1)
        .execute()
    ).data
    if not target_rows:
        raise HTTPException(404, "Staff member not found")
    target = target_rows[0]

    owner_email = user.email
    if not owner_email:
        owner_auth = await db.auth.admin.get_user_by_id(str(user.id))
        owner_email = owner_auth.user.email if owner_auth and owner_auth.user else None
    if not owner_email:
        raise HTTPException(400, "Owner email not found for password verification")

    pwd_ok = await asyncio.to_thread(_verify_owner_password_sync, owner_email, body.password)
    if not pwd_ok:
        raise HTTPException(403, "Incorrect owner password")

    if body.auth_method == "totp":
        if user.aal != "aal2":
            raise HTTPException(403, "Authenticator app (2FA) verification is required")
    else:
        code = (body.otp_code or "").strip()
        if not code:
            raise HTTPException(400, "6-digit email OTP code is required")
        otp_rows = (
            await db.table("email_verifications")
            .select("*")
            .eq("email", owner_email.lower())
            .limit(1)
            .execute()
        ).data
        if not otp_rows:
            raise HTTPException(403, "No verification code found. Request a new code first.")
        rec = otp_rows[0]
        if datetime.fromisoformat(rec["expires_at"]) < datetime.now(timezone.utc):
            raise HTTPException(403, "Verification code expired. Request a new code.")
        if rec["otp_hash"] != _hash_otp(owner_email.lower(), code):
            raise HTTPException(403, "Invalid verification code")
        await db.table("email_verifications").delete().eq("email", owner_email.lower()).execute()

    try:
        await db.rpc("delete_employee_safely", {"p_user_id": str(user_id), "p_owner_id": oid}).execute()
    except APIError as e:
        if "delete_employee_safely" in (e.message or "") or e.code == "PGRST202":
            for tbl, col in (
                ("shift_swap_requests", "user_id"),
                ("salary_payments", "user_id"),
                ("attendance_logs", "user_id"),
                ("employee_payroll_config", "user_id"),
            ):
                try:
                    await db.table(tbl).delete().eq(col, str(user_id)).execute()
                except APIError:
                    pass
            try:
                await db.table("profiles").delete().eq("id", str(user_id)).eq("owner_id", oid).execute()
            except APIError as del_err:
                raise HTTPException(
                    409,
                    f"Cannot remove employee with historical stock records until migration 020_employee_delete_and_gap_reuse.sql is applied: {del_err.message}",
                )
        else:
            raise HTTPException(400, f"Could not remove employee data: {e.message}")

    try:
        await db.auth.admin.delete_user(str(user_id))
    except Exception as e:
        raise HTTPException(400, f"Profile removed, but auth cleanup failed: {e}")

    return {
        "deleted": True,
        "freed_employee_code": target.get("employee_code"),
        "full_name": target.get("full_name"),
    }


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
