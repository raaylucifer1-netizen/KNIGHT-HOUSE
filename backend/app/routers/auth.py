from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ..core.database import get_db
from ..core.security import CurrentUser, get_current_user, require_roles
from ..schemas.wms import LocationCreate, StaffCreate, StaffUpdate

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.get("/me", response_model=CurrentUser)
async def me(user: CurrentUser = Depends(get_current_user)):
    return user


@router.get("/warehouses")
async def warehouses(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    q = db.table("warehouses").select("id,name,location,location_type").order("name")
    if user.role != "owner":
        q = q.eq("id", str(user.warehouse_id))
    return (await q.execute()).data


@router.get("/locations", dependencies=[Depends(get_current_user)])
async def all_locations(db: AsyncClient = Depends(get_db)):
    """All warehouses and stores (used as transfer destinations)."""
    return (await db.table("warehouses").select("id,name,location,location_type").order("name").execute()).data


@router.post("/locations", status_code=201, dependencies=[Depends(require_roles(["owner"]))])
async def create_location(body: LocationCreate, db: AsyncClient = Depends(get_db)):
    try:
        return (await db.table("warehouses").insert(body.model_dump(mode="json")).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Location with this name already exists")
        raise


@router.get("/staff", dependencies=[Depends(require_roles(["owner"]))])
async def list_staff(db: AsyncClient = Depends(get_db)):
    profiles = (await db.table("profiles").select("id,full_name,role,warehouse_id,created_at,warehouses(name)").order("created_at", desc=True).execute()).data
    users = await db.auth.admin.list_users()
    user_map = {str(u.id): {"email": u.email, "last_sign_in_at": str(u.last_sign_in_at) if u.last_sign_in_at else None} for u in users}
    return [{**p, **user_map.get(p["id"], {"email": None, "last_sign_in_at": None})} for p in profiles]


@router.patch("/staff/{user_id}", dependencies=[Depends(require_roles(["owner"]))])
async def update_staff(user_id: UUID, body: StaffUpdate, db: AsyncClient = Depends(get_db)):
    changes = body.model_dump(mode="json", exclude_unset=True)
    if changes.get("role") == "owner":
        changes["warehouse_id"] = None
    if not changes:
        raise HTTPException(400, "Nothing to update")
    res = await db.table("profiles").update(changes).eq("id", str(user_id)).execute()
    if not res.data:
        raise HTTPException(404, "Staff member not found")
    return res.data[0]


@router.post("/staff", status_code=201, dependencies=[Depends(require_roles(["owner"]))])
async def create_staff(body: StaffCreate, db: AsyncClient = Depends(get_db)):
    try:
        created = await db.auth.admin.create_user({
            "email": body.email,
            "password": body.password,
            "email_confirm": True,
        })
    except Exception as e:
        raise HTTPException(400, f"Could not create auth user: {e}")

    uid = created.user.id
    row = {
        "id": str(uid),
        "full_name": body.full_name,
        "role": body.role,
        "warehouse_id": str(body.warehouse_id) if body.role != "owner" and body.warehouse_id else None,
    }
    res = await db.table("profiles").upsert(row).execute()
    return res.data[0]
