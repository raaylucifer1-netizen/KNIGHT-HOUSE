from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ..core.database import get_db
from ..core.security import get_current_user, require_roles
from ..schemas.wms import CategoryCreate
from ..services.wms_service import fetch_all

router = APIRouter(prefix="/api/categories", tags=["categories"])
editors = require_roles(["manager", "owner"])


@router.get("", dependencies=[Depends(get_current_user)])
async def list_categories(db: AsyncClient = Depends(get_db)):
    return await fetch_all(lambda: db.table("categories").select("id,name,created_at").order("name"))


@router.post("", status_code=201, dependencies=[Depends(editors)])
async def create_category(body: CategoryCreate, db: AsyncClient = Depends(get_db)):
    try:
        return (await db.table("categories").insert({"name": body.name}).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Category already exists")
        raise


@router.delete("/{category_id}", status_code=204, dependencies=[Depends(editors)])
async def delete_category(category_id: UUID, db: AsyncClient = Depends(get_db)):
    res = await db.table("categories").delete().eq("id", str(category_id)).execute()
    if not res.data:
        raise HTTPException(404, "Category not found")
