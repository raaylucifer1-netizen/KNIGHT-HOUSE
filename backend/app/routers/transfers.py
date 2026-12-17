from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ..core.database import get_db
from ..core.security import CurrentUser, get_current_user, require_roles, scoped_warehouse
from ..schemas.wms import TransferCreate

router = APIRouter(prefix="/api/transfers", tags=["transfers"])
dispatchers = require_roles(["manager", "owner"])

TRANSFER_SELECT = (
    "*, materials(sku_code,name,unit), "
    "from_wh:warehouses!stock_transfers_from_warehouse_id_fkey(name,location_type), "
    "to_wh:warehouses!stock_transfers_to_warehouse_id_fkey(name,location_type)"
)


@router.get("")
async def list_transfers(status: str | None = None, user: CurrentUser = Depends(get_current_user),
                         db: AsyncClient = Depends(get_db)):
    q = db.table("stock_transfers").select(TRANSFER_SELECT).order("dispatched_at", desc=True).limit(100)
    if status:
        q = q.eq("status", status)
    if user.role != "owner":
        wh = str(user.warehouse_id)
        q = q.or_(f"from_warehouse_id.eq.{wh},to_warehouse_id.eq.{wh}")
    return (await q.execute()).data


@router.post("/dispatch", status_code=201)
async def dispatch_transfer(body: TransferCreate, user: CurrentUser = Depends(dispatchers),
                            db: AsyncClient = Depends(get_db)):
    scoped_warehouse(user, body.from_warehouse_id)
    try:
        await db.table("stock_ledger").insert({
            "warehouse_id": str(body.from_warehouse_id),
            "material_id": str(body.material_id),
            "txn_type": "TRANSFER_OUT",
            "quantity": float(body.quantity),
            "challan_no": body.challan_no,
            "remarks": body.remarks or "Stock transfer dispatch",
            "created_by": str(user.id),
        }).execute()
    except APIError as e:
        msg = e.message or ""
        if msg.startswith("INSUFFICIENT_STOCK"):
            raise HTTPException(400, msg.replace("INSUFFICIENT_STOCK:", "Insufficient stock:"))
        if e.code in ("23503", "23514", "22003"):
            raise HTTPException(400, "Invalid warehouse, material, or quantity")
        raise

    row = body.model_dump(mode="json") | {"dispatched_by": str(user.id), "status": "DISPATCHED"}
    return (await db.table("stock_transfers").insert(row).execute()).data[0]


@router.post("/{transfer_id}/receive")
async def receive_transfer(transfer_id: UUID, user: CurrentUser = Depends(get_current_user),
                           db: AsyncClient = Depends(get_db)):
    res = await db.table("stock_transfers").select("*").eq("id", str(transfer_id)).limit(1).execute()
    if not res.data:
        raise HTTPException(404, "Transfer not found")
    tr = res.data[0]
    if tr["status"] != "DISPATCHED":
        raise HTTPException(400, "Transfer already received")
    if user.role != "owner" and str(user.warehouse_id) != tr["to_warehouse_id"]:
        raise HTTPException(403, "Only destination warehouse/store or owner can receive")

    await db.table("stock_ledger").insert({
        "warehouse_id": tr["to_warehouse_id"],
        "material_id": tr["material_id"],
        "txn_type": "TRANSFER_IN",
        "quantity": float(tr["quantity"]),
        "challan_no": tr.get("challan_no"),
        "remarks": tr.get("remarks") or "Stock transfer received",
        "created_by": str(user.id),
    }).execute()

    updated = await db.table("stock_transfers").update({
        "status": "RECEIVED",
        "received_by": str(user.id),
        "received_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", str(transfer_id)).execute()
    return updated.data[0]
