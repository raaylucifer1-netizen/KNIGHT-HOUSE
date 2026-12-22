from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.database import get_db
from ...core.plans import check_and_consume_trial
from ...core.security import CurrentUser, get_current_user, owner_scope_id, require_roles, scoped_warehouse
from ...schemas.wms import MaterialCreate, MaterialUpdate
from ..warehouse.inward import _decrypt_token
from ..warehouse.wms_service import fetch_all

router = APIRouter(prefix="/api/materials", tags=["materials"])
editors = require_roles(["manager", "owner"])


async def _ensure_category(db: AsyncClient, name: str | None, oid: str):
    if name:
        await db.table("categories").upsert({"name": name, "owner_id": oid}, on_conflict="owner_id,name").execute()


def _redact_pricing(mat: dict, role: str) -> dict:
    if role == "supervisor":
        return {k: v for k, v in mat.items() if k not in ("cost_price", "mrp", "selling_price")}
    if role == "cashier":
        return {k: v for k, v in mat.items() if k != "cost_price"}
    return mat


@router.get("")
async def list_materials(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    rows = await fetch_all(lambda: db.table("materials").select("*").eq("owner_id", oid).order("sku_code"))
    return [_redact_pricing(r, user.role) for r in rows]


@router.get("/barcode/{code}")
async def lookup_by_barcode(code: str, warehouse_id: UUID | None = None,
                            user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    clean = code.strip()
    oid = owner_scope_id(user)
    mat = None

    if clean.startswith("KNT1:") or clean.startswith("SN-"):
        dec = _decrypt_token(clean) if clean.startswith("KNT1:") else None
        sn = dec.get("sn") if dec else clean
        if sn:
            lbl = (await db.table("serialized_labels").select("material_id").eq("owner_id", oid).eq("serial_no", sn).limit(1).execute()).data
            if lbl:
                m_res = await db.table("materials").select("*").eq("id", lbl[0]["material_id"]).limit(1).execute()
                if m_res.data:
                    mat = m_res.data[0]
        if not mat and dec and dec.get("mid"):
            m_res = await db.table("materials").select("*").eq("id", dec["mid"]).eq("owner_id", oid).limit(1).execute()
            if m_res.data:
                mat = m_res.data[0]

    if not mat:
        res = await db.table("materials").select("*").eq("owner_id", oid).eq("barcode", clean).limit(1).execute()
        if not res.data:
            res = await db.table("materials").select("*").eq("owner_id", oid).eq("sku_code", clean).limit(1).execute()
        if res.data:
            mat = res.data[0]
    if not mat:
        raise HTTPException(404, f"No product found for barcode '{clean}'")
    wh = scoped_warehouse(user, warehouse_id)
    sq = db.table("current_stock").select("warehouse_id,available_qty,last_updated,warehouses(name)").eq("material_id", mat["id"])
    if wh:
        sq = sq.eq("warehouse_id", str(wh))
    stock_rows = (await sq.execute()).data
    return {
        "material": _redact_pricing(mat, user.role),
        "stock": [
            {
                "warehouse_id": s["warehouse_id"],
                "warehouse_name": s["warehouses"]["name"],
                "available_qty": s["available_qty"],
                "last_updated": s["last_updated"],
            }
            for s in stock_rows
        ],
    }


@router.post("", status_code=201)
async def create_material(body: MaterialCreate, user: CurrentUser = Depends(editors), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    await check_and_consume_trial(db, oid)
    payload = body.model_dump(mode="json") | {"owner_id": oid}
    if payload.get("barcode") == "":
        payload["barcode"] = None
    try:
        await _ensure_category(db, payload.get("category"), oid)
        return (await db.table("materials").insert(payload).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            msg = (e.message or "").lower()
            raise HTTPException(409, "Barcode already assigned to another product" if "barcode" in msg else "SKU code already exists")
        raise


@router.patch("/{material_id}")
async def update_material(material_id: UUID, body: MaterialUpdate, user: CurrentUser = Depends(editors),
                          db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    changes = body.model_dump(mode="json", exclude_unset=True)
    if "barcode" in changes and changes["barcode"] == "":
        changes["barcode"] = None
    if not changes:
        raise HTTPException(400, "Nothing to update")
    try:
        await _ensure_category(db, changes.get("category"), oid)
        res = await db.table("materials").update(changes).eq("id", str(material_id)).eq("owner_id", oid).execute()
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Barcode already assigned to another product")
        raise
    if not res.data:
        raise HTTPException(404, "Material not found")
    return res.data[0]
