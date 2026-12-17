from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ..core.database import get_db
from ..core.security import CurrentUser, get_current_user, require_roles
from ..schemas.wms import LocationCreate, StaffCreate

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
    return (await db.table("profiles").select("id,full_name,role,warehouse_id,created_at,warehouses(name)").order("created_at", desc=True).execute()).data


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
