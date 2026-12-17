from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ..core.database import get_db
from ..core.security import CurrentUser, get_current_user, require_roles
from ..schemas.wms import LocationCreate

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
