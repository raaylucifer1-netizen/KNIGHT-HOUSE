import base64
import re
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.database import get_db
from ...core.security import (
    ROLE_PERMISSIONS,
    CurrentUser,
    get_current_user,
    is_org_admin,
    owner_scope_id,
    require_permission,
    validate_real_email,
)
from ...schemas.wms import (
    BusinessCategoryCreate,
    BusinessCategoryUpdate,
    StaffCreate,
    StaffUpdate,
    StoreConfigUpdateInput,
    StoreCreateInput,
    StoreLogoInput,
    StoreRegisterInput,
    StoreUpdateInput,
)

router = APIRouter(prefix="/api/stores", tags=["stores"])

GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
LOGO_PREFIXES = ("data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64,")
MAX_LOGO_BYTES = 512 * 1024  # 512 KB binary


def _validate_gstin(gstin: str | None) -> str | None:
    if not gstin or not gstin.strip():
        return None
    clean = gstin.strip().upper()
    if not GSTIN_RE.match(clean):
        raise HTTPException(400, "Invalid GSTIN format (expected 15-character Indian GSTIN, e.g. 23ABCDE1234F1Z5)")
    return clean


def _validate_phone(phone: str | None, required: bool = False) -> str | None:
    if not phone or not phone.strip():
        if required:
            raise HTTPException(400, "Phone number is required")
        return None
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 7 or len(digits) > 15:
        raise HTTPException(400, "Enter a valid phone number (7–15 digits)")
    return digits


def _validate_logo(logo_data_url: str | None) -> str | None:
    if not logo_data_url or not logo_data_url.strip():
        return None
    clean = logo_data_url.strip()
    if not clean.startswith(LOGO_PREFIXES):
        raise HTTPException(400, "Logo must be a PNG, JPEG, or WEBP image")
    try:
        raw = base64.b64decode(clean.split(",", 1)[1], validate=True)
    except Exception:
        raise HTTPException(400, "Logo image data is invalid")
    if len(raw) > MAX_LOGO_BYTES:
        raise HTTPException(400, "Logo image must be 512 KB or smaller")
    return clean


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", name.strip().lower()).strip("_")
    return slug or "custom_business"


async def _log_audit(
    db: AsyncClient,
    user_id: str | None,
    user_name: str | None,
    owner_id: str,
    organization_id: str | None,
    warehouse_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str | None,
    details: dict | None = None,
) -> None:
    try:
        await db.table("store_audit_logs").insert({
            "organization_id": organization_id,
            "owner_id": owner_id,
            "warehouse_id": warehouse_id,
            "actor_id": user_id,
            "actor_name": user_name,
            "action": action,
            "entity_type": entity_type,
            "entity_id": entity_id,
            "details": details or {},
        }).execute()
    except APIError:
        # Never block core operation if audit table write hits a transient issue
        pass


async def _get_org_for_owner(db: AsyncClient, oid: str) -> dict | None:
    res = await db.table("organizations").select("*").eq("owner_id", oid).limit(1).execute()
    return res.data[0] if res.data else None


async def _get_store_checked(db: AsyncClient, user: CurrentUser, store_id: str) -> dict:
    oid = owner_scope_id(user)
    res = await db.table("warehouses").select("*").eq("id", store_id).eq("owner_id", oid).limit(1).execute()
    if not res.data:
        raise HTTPException(404, "Store not found")
    store = res.data[0]
    if not is_org_admin(user) and str(user.warehouse_id) != store["id"]:
        raise HTTPException(403, "You do not have access to this store")
    return store


def _compute_config_status(store: dict, settings: dict | None) -> tuple[int, str, list[str]]:
    missing: list[str] = []
    checks = 0
    done = 0

    def check(ok: bool, label: str):
        nonlocal checks, done
        checks += 1
        if ok:
            done += 1
        else:
            missing.append(label)

    check(bool(store.get("name")), "Store name")
    check(bool(store.get("location")), "Store address")
    check(bool(store.get("business_category_id")), "Business category")
    check(bool(store.get("phone")), "Contact phone")
    check(bool(settings and settings.get("currency_code")), "Currency settings")
    check(bool(settings and settings.get("invoice_prefix")), "Invoice prefix")
    fields = (settings or {}).get("business_fields") or []
    check(any(f.get("enabled", True) for f in fields), "Dynamic business fields")

    pct = round((done / checks) * 100) if checks else 0
    status = "READY" if pct == 100 else ("PARTIAL" if pct >= 60 else "SETUP_REQUIRED")
    return pct, status, missing


async def _enrich_store(db: AsyncClient, store: dict, cat_map: dict[str, dict], oid: str) -> dict:
    s_res = await db.table("store_settings").select("*").eq("warehouse_id", store["id"]).limit(1).execute()
    settings = s_res.data[0] if s_res.data else None

    stock_rows = (await db.table("current_stock")
                  .select("material_id,available_qty,materials(min_stock_alert)")
                  .eq("warehouse_id", store["id"]).execute()).data
    catalog_count = (await db.table("materials").select("id", count="exact").eq("owner_id", oid).execute()).count or 0
    staff_count = (await db.table("profiles").select("id", count="exact").eq("owner_id", oid).eq("warehouse_id", store["id"]).execute()).count or 0
    low_stock_count = sum(
        1 for r in stock_rows
        if float(r["available_qty"]) <= float((r.get("materials") or {}).get("min_stock_alert") or 0)
    )
    pct, cfg_status, missing = _compute_config_status(store, settings)
    return {
        **store,
        "business_category": cat_map.get(store.get("business_category_id") or "") if store.get("business_category_id") else None,
        "settings": settings,
        "total_products": catalog_count,
        "stocked_products": len(stock_rows),
        "low_stock_count": low_stock_count,
        "staff_count": staff_count,
        "config_completion_pct": pct,
        "config_status": cfg_status,
        "missing_config_items": missing,
    }


# ---------------------------------------------------------------------------
# Public & Admin Business Categories (Feature 2)
# ---------------------------------------------------------------------------

@router.get("/business-categories")
async def list_business_categories(include_inactive: bool = False, db: AsyncClient = Depends(get_db)):
    q = db.table("business_categories").select("*").order("is_system", desc=True).order("name")
    if not include_inactive:
        q = q.eq("is_active", True)
    return (await q.execute()).data


@router.post("/business-categories", status_code=201)
async def create_business_category(
    body: BusinessCategoryCreate,
    user: CurrentUser = Depends(require_permission("business_categories.manage")),
    db: AsyncClient = Depends(get_db),
):
    oid = owner_scope_id(user)
    slug = _slugify(body.name)
    payload = {
        "slug": slug,
        "name": body.name.strip(),
        "description": body.description,
        "default_fields": [f.model_dump() for f in body.default_fields],
        "default_preferences": body.default_preferences,
        "is_system": False,
        "is_active": True,
        "owner_id": oid,
        "created_by": str(user.id),
    }
    try:
        created = (await db.table("business_categories").insert(payload).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, f"Business category '{body.name}' already exists")
        raise
    org = await _get_org_for_owner(db, oid)
    await _log_audit(db, str(user.id), user.full_name, oid, org["id"] if org else None, None,
                     "BUSINESS_CATEGORY_CREATED", "business_category", created["id"], {"name": created["name"]})
    return created


@router.patch("/business-categories/{category_id}")
async def update_business_category(
    category_id: UUID,
    body: BusinessCategoryUpdate,
    user: CurrentUser = Depends(require_permission("business_categories.manage")),
    db: AsyncClient = Depends(get_db),
):
    oid = owner_scope_id(user)
    existing = (await db.table("business_categories").select("*").eq("id", str(category_id)).limit(1).execute()).data
    if not existing:
        raise HTTPException(404, "Business category not found")
    cat = existing[0]
    if cat.get("is_system") and not is_org_admin(user):
        raise HTTPException(403, "Only owner/admin can update categories")
    if cat.get("owner_id") and cat["owner_id"] != oid:
        raise HTTPException(403, "Category does not belong to your business")

    changes = body.model_dump(exclude_unset=True)
    if "default_fields" in changes and changes["default_fields"] is not None:
        changes["default_fields"] = [f.model_dump() if hasattr(f, "model_dump") else f for f in changes["default_fields"]]
    if not changes:
        raise HTTPException(400, "Nothing to update")
    try:
        updated = (await db.table("business_categories").update(changes).eq("id", str(category_id)).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Business category name already exists")
        raise
    return updated


# ---------------------------------------------------------------------------
# Feature 1: Complete Store Registration (Public Onboarding)
# ---------------------------------------------------------------------------

@router.post("/register", status_code=201)
async def register_store(body: StoreRegisterInput, db: AsyncClient = Depends(get_db)):
    email = validate_real_email(body.email)
    phone = _validate_phone(body.phone, required=True)
    gstin = _validate_gstin(body.gstin)
    logo = _validate_logo(body.logo_data_url)

    cat_res = await db.table("business_categories").select("*").eq("id", str(body.business_category_id)).eq("is_active", True).limit(1).execute()
    if not cat_res.data:
        raise HTTPException(400, "Selected business category does not exist or is inactive")
    cat = cat_res.data[0]

    # Create Supabase Auth owner account
    try:
        auth_res = await db.auth.sign_up({"email": email, "password": body.password})
    except Exception as e:
        msg = str(e)
        if "already" in msg.lower() or "registered" in msg.lower():
            raise HTTPException(409, "An account with this email already exists")
        raise HTTPException(400, f"Registration failed: {msg}")

    if not auth_res.user:
        raise HTTPException(400, "Could not create owner account")
    uid = str(auth_res.user.id)

    await db.table("profiles").upsert({
        "id": uid,
        "full_name": body.owner_name,
        "role": "owner",
        "warehouse_id": None,
        "owner_id": uid,
    }).execute()

    org = (await db.table("organizations").insert({
        "owner_id": uid,
        "business_name": body.business_name,
        "owner_name": body.owner_name,
        "email": email,
        "phone": phone,
        "business_category_id": cat["id"],
        "gstin": gstin,
        "logo_url": logo,
    }).execute()).data[0]

    try:
        store = (await db.table("warehouses").insert({
            "name": body.business_name,
            "location": body.store_address,
            "location_type": "store",
            "owner_id": uid,
            "organization_id": org["id"],
            "business_category_id": cat["id"],
            "phone": phone,
            "email": email,
            "gstin": gstin,
            "logo_url": logo,
            "status": "ACTIVE",
            "is_primary": True,
        }).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Store with this name already exists")
        raise

    invoice_prefix = re.sub(r"[^A-Z0-9]", "", body.business_name.upper())[:4] or "STR"
    await db.table("store_settings").insert({
        "warehouse_id": store["id"],
        "owner_id": uid,
        "organization_id": org["id"],
        "currency_code": "INR",
        "currency_symbol": "₹",
        "tax_enabled": True,
        "tax_inclusive": True,
        "default_gst_rate": 0,
        "gst_number": gstin,
        "invoice_prefix": invoice_prefix,
        "invoice_footer": f"Thank you for shopping at {body.business_name}!",
        "business_fields": cat.get("default_fields") or [],
        "preferences": cat.get("default_preferences") or {},
        "config_completed": True,
        "updated_by": uid,
    }).execute()

    # Starter categories (safe ignore if duplicate)
    try:
        await db.table("categories").insert([
            {"owner_id": uid, "name": "General"},
            {"owner_id": uid, "name": cat["name"]},
        ]).execute()
    except APIError:
        pass

    await _log_audit(
        db, uid, body.owner_name, uid, org["id"], store["id"],
        "STORE_REGISTERED", "store", store["id"],
        {"business_name": body.business_name, "category": cat["name"], "store_code": store.get("store_code")},
    )

    return {
        "message": "Store registered! Check your email inbox to verify your account, then sign in.",
        "email": email,
        "email_verified": bool(auth_res.user.email_confirmed_at),
        "organization": org,
        "store": store,
    }


# ---------------------------------------------------------------------------
# Feature 6: Permission Matrix & Store Staff RBAC
# ---------------------------------------------------------------------------

@router.get("/permissions/matrix")
async def permission_matrix(user: CurrentUser = Depends(require_permission("roles.view"))):
    return {
        "current_role": user.role,
        "current_permissions": ROLE_PERMISSIONS.get(user.role, []),
        "roles": [
            {"role": "owner", "label": "Business Owner", "scope": "All stores", "permissions": ROLE_PERMISSIONS["owner"]},
            {"role": "admin", "label": "Admin", "scope": "All stores", "permissions": ROLE_PERMISSIONS["admin"]},
            {"role": "manager", "label": "Store Manager", "scope": "Assigned store", "permissions": ROLE_PERMISSIONS["manager"]},
            {"role": "cashier", "label": "Cashier", "scope": "Assigned store", "permissions": ROLE_PERMISSIONS["cashier"]},
            {"role": "inventory_staff", "label": "Inventory Staff", "scope": "Assigned store", "permissions": ROLE_PERMISSIONS["inventory_staff"]},
        ],
    }


@router.get("/staff")
async def list_store_staff(
    store_id: UUID | None = None,
    user: CurrentUser = Depends(require_permission("staff.manage")),
    db: AsyncClient = Depends(get_db),
):
    oid = owner_scope_id(user)
    q = (db.table("profiles")
         .select("*, warehouses:warehouses!profiles_warehouse_id_fkey(name,store_code,location_type)")
         .eq("owner_id", oid)
         .order("created_at", desc=True))
    if store_id:
        q = q.eq("warehouse_id", str(store_id))
    profiles = (await q.execute()).data
    users = await db.auth.admin.list_users()
    user_map = {
        str(u.id): {"email": u.email, "last_sign_in_at": str(u.last_sign_in_at) if u.last_sign_in_at else None}
        for u in users
    }
    return [{**p, **user_map.get(p["id"], {"email": None, "last_sign_in_at": None})} for p in profiles]


@router.post("/staff", status_code=201)
async def create_store_staff(
    body: StaffCreate,
    user: CurrentUser = Depends(require_permission("staff.manage")),
    db: AsyncClient = Depends(get_db),
):
    email = validate_real_email(body.email)
    oid = owner_scope_id(user)
    if body.role == "owner" and user.role != "owner":
        raise HTTPException(403, "Only Business Owner can create another Owner")
    if body.warehouse_id:
        await _get_store_checked(db, user, str(body.warehouse_id))

    try:
        created = await db.auth.admin.create_user({"email": email, "password": body.password, "email_confirm": True})
    except Exception as e:
        raise HTTPException(400, f"Could not create user account: {e}")

    uid = str(created.user.id)
    row = {
        "id": uid,
        "full_name": body.full_name,
        "role": body.role,
        "warehouse_id": None if body.role in ("owner", "admin") else str(body.warehouse_id),
        "owner_id": oid,
    }
    profile = (await db.table("profiles").upsert(row).execute()).data[0]
    org = await _get_org_for_owner(db, oid)
    await _log_audit(
        db, str(user.id), user.full_name, oid, org["id"] if org else None,
        row["warehouse_id"], "STAFF_CREATED", "profile", uid,
        {"full_name": body.full_name, "role": body.role, "email": email},
    )
    return profile


@router.patch("/staff/{staff_id}")
async def update_store_staff(
    staff_id: UUID,
    body: StaffUpdate,
    user: CurrentUser = Depends(require_permission("staff.manage")),
    db: AsyncClient = Depends(get_db),
):
    oid = owner_scope_id(user)
    changes = body.model_dump(mode="json", exclude_unset=True)
    if changes.get("role") == "owner" and user.role != "owner":
        raise HTTPException(403, "Only Business Owner can grant Owner role")
    if changes.get("role") in ("owner", "admin"):
        changes["warehouse_id"] = None
    elif changes.get("warehouse_id"):
        await _get_store_checked(db, user, str(changes["warehouse_id"]))
    if not changes:
        raise HTTPException(400, "Nothing to update")

    res = await db.table("profiles").update(changes).eq("id", str(staff_id)).eq("owner_id", oid).execute()
    if not res.data:
        raise HTTPException(404, "Staff member not found")
    updated = res.data[0]
    org = await _get_org_for_owner(db, oid)
    await _log_audit(
        db, str(user.id), user.full_name, oid, org["id"] if org else None,
        updated.get("warehouse_id"), "STAFF_UPDATED", "profile", str(staff_id), changes,
    )
    return updated


# ---------------------------------------------------------------------------
# Features 3, 4, 5, 7: Multi-Store CRUD, Profile/Settings, Logo & Config
# ---------------------------------------------------------------------------

@router.get("")
async def list_stores(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    q = db.table("warehouses").select("*").eq("owner_id", oid).order("is_primary", desc=True).order("created_at")
    if not is_org_admin(user):
        if not user.warehouse_id:
            return []
        q = q.eq("id", str(user.warehouse_id))
    stores = (await q.execute()).data
    cats = (await db.table("business_categories").select("*").execute()).data
    cat_map = {c["id"]: c for c in cats}
    enriched = [await _enrich_store(db, s, cat_map, oid) for s in stores]
    return enriched


@router.post("", status_code=201)
async def create_store(
    body: StoreCreateInput,
    user: CurrentUser = Depends(require_permission("stores.create")),
    db: AsyncClient = Depends(get_db),
):
    oid = owner_scope_id(user)
    phone = _validate_phone(body.phone, required=False)
    email = validate_real_email(body.email) if body.email and body.email.strip() else None
    gstin = _validate_gstin(body.gstin)

    cat_res = await db.table("business_categories").select("*").eq("id", str(body.business_category_id)).eq("is_active", True).limit(1).execute()
    if not cat_res.data:
        raise HTTPException(400, "Invalid or inactive business category")
    cat = cat_res.data[0]

    # Case-insensitive duplicate store check within tenant
    existing = (await db.table("warehouses").select("id,name").eq("owner_id", oid).execute()).data
    if any((x.get("name") or "").strip().lower() == body.name.strip().lower() for x in existing):
        raise HTTPException(409, f"A store named '{body.name.strip()}' already exists in your business")

    org = await _get_org_for_owner(db, oid)
    try:
        store = (await db.table("warehouses").insert({
            "name": body.name.strip(),
            "location": body.location.strip(),
            "location_type": "store",
            "owner_id": oid,
            "organization_id": org["id"] if org else None,
            "business_category_id": cat["id"],
            "phone": phone,
            "email": email,
            "gstin": gstin,
            "status": body.status,
            "is_primary": len(existing) == 0,
        }).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, f"A store named '{body.name.strip()}' already exists")
        raise

    invoice_prefix = re.sub(r"[^A-Z0-9]", "", body.name.upper())[:4] or "STR"
    await db.table("store_settings").insert({
        "warehouse_id": store["id"],
        "owner_id": oid,
        "organization_id": org["id"] if org else None,
        "currency_code": "INR",
        "currency_symbol": "₹",
        "tax_enabled": True,
        "tax_inclusive": True,
        "default_gst_rate": 0,
        "gst_number": gstin,
        "invoice_prefix": invoice_prefix,
        "invoice_footer": f"Thank you for shopping at {body.name.strip()}!",
        "business_fields": cat.get("default_fields") or [],
        "preferences": cat.get("default_preferences") or {},
        "config_completed": False,
        "updated_by": str(user.id),
    }).execute()

    await _log_audit(
        db, str(user.id), user.full_name, oid, org["id"] if org else None, store["id"],
        "STORE_CREATED", "store", store["id"],
        {"name": store["name"], "store_code": store.get("store_code"), "category": cat["name"]},
    )
    return await _enrich_store(db, store, {cat["id"]: cat}, oid)


@router.get("/{store_id}")
async def get_store_dashboard(store_id: UUID, user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    store = await _get_store_checked(db, user, str(store_id))
    cats = (await db.table("business_categories").select("*").execute()).data
    cat_map = {c["id"]: c for c in cats}
    data = await _enrich_store(db, store, cat_map, oid)
    audits = (await db.table("store_audit_logs")
              .select("*")
              .eq("owner_id", oid)
              .eq("warehouse_id", store["id"])
              .order("created_at", desc=True).limit(10).execute()).data
    data["recent_audit_logs"] = audits
    return data


@router.patch("/{store_id}")
async def update_store_profile(
    store_id: UUID,
    body: StoreUpdateInput,
    user: CurrentUser = Depends(require_permission("stores.edit")),
    db: AsyncClient = Depends(get_db),
):
    oid = owner_scope_id(user)
    store = await _get_store_checked(db, user, str(store_id))
    raw = body.model_dump(exclude_unset=True)
    if not raw:
        raise HTTPException(400, "Nothing to update")

    wh_changes: dict = {}
    st_changes: dict = {}

    if "name" in raw and raw["name"] is not None:
        new_name = raw["name"].strip()
        others = (await db.table("warehouses").select("id,name").eq("owner_id", oid).neq("id", store["id"]).execute()).data
        if any((x.get("name") or "").strip().lower() == new_name.lower() for x in others):
            raise HTTPException(409, f"Another store named '{new_name}' already exists")
        wh_changes["name"] = new_name
    if "location" in raw and raw["location"] is not None:
        wh_changes["location"] = raw["location"].strip()
    if "phone" in raw:
        wh_changes["phone"] = _validate_phone(raw["phone"], required=False)
    if "email" in raw:
        wh_changes["email"] = validate_real_email(raw["email"]) if raw["email"] and raw["email"].strip() else None
    if "gstin" in raw:
        gst = _validate_gstin(raw["gstin"])
        wh_changes["gstin"] = gst
        st_changes["gst_number"] = gst
    if "status" in raw and raw["status"] is not None:
        wh_changes["status"] = raw["status"]
    if "business_category_id" in raw and raw["business_category_id"] is not None:
        cat_res = await db.table("business_categories").select("id").eq("id", str(raw["business_category_id"])).eq("is_active", True).limit(1).execute()
        if not cat_res.data:
            raise HTTPException(400, "Invalid business category")
        wh_changes["business_category_id"] = str(raw["business_category_id"])

    for key in (
        "currency_code", "currency_symbol", "tax_enabled", "tax_inclusive",
        "default_gst_rate", "invoice_prefix", "invoice_footer",
        "show_gst_on_receipt", "show_logo_on_receipt", "auto_print_receipt", "preferences",
    ):
        if key in raw:
            val = raw[key]
            if key == "default_gst_rate" and val is not None:
                val = float(val)
            if key == "currency_code" and val is not None:
                val = val.upper()
            if key == "invoice_prefix" and val is not None:
                val = val.upper()
            st_changes[key] = val

    if "gst_number" in raw and "gstin" not in raw:
        st_changes["gst_number"] = _validate_gstin(raw["gst_number"])

    now_iso = datetime.now(timezone.utc).isoformat()
    if wh_changes:
        wh_changes["updated_at"] = now_iso
        store = (await db.table("warehouses").update(wh_changes).eq("id", store["id"]).execute()).data[0]

    if st_changes:
        st_changes["updated_by"] = str(user.id)
        st_changes["updated_at"] = now_iso
        await db.table("store_settings").upsert({
            "warehouse_id": store["id"],
            "owner_id": oid,
            "organization_id": store.get("organization_id"),
            **st_changes,
        }, on_conflict="warehouse_id").execute()

    await _log_audit(
        db, str(user.id), user.full_name, oid, store.get("organization_id"), store["id"],
        "STORE_UPDATED", "store", store["id"],
        {"updated_fields": sorted(list(wh_changes.keys()) + list(st_changes.keys()))},
    )
    cats = (await db.table("business_categories").select("*").execute()).data
    return await _enrich_store(db, store, {c["id"]: c for c in cats}, oid)


@router.put("/{store_id}/config")
async def update_business_config(
    store_id: UUID,
    body: StoreConfigUpdateInput,
    user: CurrentUser = Depends(require_permission("stores.config")),
    db: AsyncClient = Depends(get_db),
):
    oid = owner_scope_id(user)
    store = await _get_store_checked(db, user, str(store_id))

    fields_payload = [f.model_dump() for f in body.business_fields]
    # Validate unique field keys
    keys = [f["key"] for f in fields_payload]
    if len(keys) != len(set(keys)):
        raise HTTPException(400, "Duplicate dynamic field keys are not allowed")

    cat = None
    if body.business_category_id:
        cat_res = await db.table("business_categories").select("*").eq("id", str(body.business_category_id)).eq("is_active", True).limit(1).execute()
        if not cat_res.data:
            raise HTTPException(400, "Invalid business category")
        cat = cat_res.data[0]
        store = (await db.table("warehouses").update({
            "business_category_id": cat["id"],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }).eq("id", store["id"]).execute()).data[0]
        if body.apply_category_template:
            fields_payload = cat.get("default_fields") or fields_payload

    settings_update = {
        "warehouse_id": store["id"],
        "owner_id": oid,
        "organization_id": store.get("organization_id"),
        "business_fields": fields_payload,
        "config_completed": any(f.get("enabled", True) for f in fields_payload),
        "updated_by": str(user.id),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    if body.preferences is not None:
        settings_update["preferences"] = body.preferences
    elif cat and body.apply_category_template:
        settings_update["preferences"] = cat.get("default_preferences") or {}

    await db.table("store_settings").upsert(settings_update, on_conflict="warehouse_id").execute()
    await _log_audit(
        db, str(user.id), user.full_name, oid, store.get("organization_id"), store["id"],
        "CONFIG_UPDATED", "store_settings", store["id"],
        {"fields_count": len(fields_payload), "category": cat["name"] if cat else None},
    )
    cats = (await db.table("business_categories").select("*").execute()).data
    return await _enrich_store(db, store, {c["id"]: c for c in cats}, oid)


@router.post("/{store_id}/logo")
async def upload_store_logo(
    store_id: UUID,
    body: StoreLogoInput,
    user: CurrentUser = Depends(require_permission("stores.logo")),
    db: AsyncClient = Depends(get_db),
):
    oid = owner_scope_id(user)
    store = await _get_store_checked(db, user, str(store_id))
    logo = _validate_logo(body.logo_data_url)

    updated = (await db.table("warehouses").update({
        "logo_url": logo,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", store["id"]).execute()).data[0]

    await _log_audit(
        db, str(user.id), user.full_name, oid, store.get("organization_id"), store["id"],
        "LOGO_UPDATED" if logo else "LOGO_REMOVED", "store", store["id"], {},
    )
    return {"id": updated["id"], "logo_url": updated.get("logo_url")}


@router.get("/{store_id}/audit-logs")
async def store_audit_logs(
    store_id: UUID,
    limit: int = Query(50, ge=1, le=200),
    user: CurrentUser = Depends(require_permission("audit.view")),
    db: AsyncClient = Depends(get_db),
):
    oid = owner_scope_id(user)
    store = await _get_store_checked(db, user, str(store_id))
    return (await db.table("store_audit_logs")
            .select("*")
            .eq("owner_id", oid)
            .eq("warehouse_id", store["id"])
            .order("created_at", desc=True).limit(limit).execute()).data
