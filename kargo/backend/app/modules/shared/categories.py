from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.database import get_db
from ...core.security import CurrentUser, get_current_user, owner_scope_id, require_roles
from ...schemas.wms import CategoryCreate
from ..warehouse.wms_service import fetch_all

router = APIRouter(prefix="/api/categories", tags=["categories"])
editors = require_roles(["manager", "owner"])


@router.get("")
async def list_categories(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    return await fetch_all(lambda: db.table("categories").select("id,name,created_at").eq("owner_id", oid).order("name"))


@router.post("", status_code=201)
async def create_category(body: CategoryCreate, user: CurrentUser = Depends(editors), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    try:
        return (await db.table("categories").insert({"name": body.name, "owner_id": oid}).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Category already exists")
        raise


@router.delete("/{category_id}", status_code=204)
async def delete_category(category_id: UUID, user: CurrentUser = Depends(editors), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    res = await db.table("categories").delete().eq("id", str(category_id)).eq("owner_id", oid).execute()
    if not res.data:
        raise HTTPException(404, "Category not found")
