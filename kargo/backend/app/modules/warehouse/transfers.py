from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.database import get_db
from ...core.security import CurrentUser, get_current_user, owner_scope_id, owner_warehouse_ids, require_feature, require_roles, scoped_warehouse
from ...schemas.wms import TransferCreate

router = APIRouter(prefix="/api/transfers", tags=["transfers"])
dispatchers = require_roles(["manager", "owner"])
manager_tier = require_feature("feat_manager_ops", "Tier 3 (Operations Pro)")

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
    else:
        wh_ids = await owner_warehouse_ids(db, user)
        if not wh_ids:
            return []
        q = q.in_("from_warehouse_id", wh_ids)
    return (await q.execute()).data


@router.get("/replenishment", dependencies=[Depends(dispatchers), Depends(manager_tier)])
async def replenishment_alerts(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    """Low-stock warehouse items paired with hub availability & supplier reorder flags."""
    oid = owner_scope_id(user)
    locs = (await db.table("warehouses").select("id,name,location,location_type").eq("owner_id", oid).execute()).data
    loc_map = {l["id"]: l for l in locs}
    wh_ids = [l["id"] for l in locs if l.get("location_type", "warehouse") == "warehouse"]

    # If user is a warehouse manager, prefer their assigned warehouse as source
    source_wh_id = str(user.warehouse_id) if user.warehouse_id and str(user.warehouse_id) in wh_ids else (wh_ids[0] if wh_ids else None)

    stock_rows = (await db.table("current_stock").select("warehouse_id,material_id,available_qty,materials(id,sku_code,name,unit,min_stock_alert,hsn_code)").execute()).data
    wh_stock: dict[str, float] = {}
    for r in stock_rows:
        if source_wh_id and r["warehouse_id"] == source_wh_id:
            wh_stock[r["material_id"]] = float(r["available_qty"])
        elif not source_wh_id and r["warehouse_id"] in wh_ids:
            wh_stock[r["material_id"]] = wh_stock.get(r["material_id"], 0.0) + float(r["available_qty"])

    warehouse_alerts = []
    for r in stock_rows:
        if r["warehouse_id"] not in wh_ids or r["warehouse_id"] == source_wh_id:
            continue
        m = r["materials"]
        avail = float(r["available_qty"])
        min_req = float(m["min_stock_alert"])
        if avail <= min_req:
            target = max(min_req * 2, min_req + 10)
            suggested = round(max(1.0, target - avail), 2)
            wh_avail = wh_stock.get(r["material_id"], 0.0)
            warehouse_alerts.append({
                "warehouse_id": r["warehouse_id"],
                "warehouse_name": loc_map[r["warehouse_id"]]["name"],
                "source_warehouse_id": source_wh_id,
                "source_warehouse_name": loc_map[source_wh_id]["name"] if source_wh_id else None,
                "material_id": r["material_id"],
                "sku_code": m["sku_code"],
                "name": m["name"],
                "unit": m["unit"],
                "current_qty": avail,
                "min_stock_alert": min_req,
                "suggested_dispatch": suggested,
                "source_qty": wh_avail,
                "needs_supplier_reorder": wh_avail < suggested or (wh_avail - suggested) <= min_req,
            })

    # Flag primary warehouse items below min_stock_alert for supplier procurement
    warehouse_reorders = []
    if source_wh_id:
        for r in stock_rows:
            if r["warehouse_id"] != source_wh_id:
                continue
            m = r["materials"]
            avail = float(r["available_qty"])
            min_req = float(m["min_stock_alert"])
            if avail <= min_req:
                warehouse_reorders.append({
                    "warehouse_id": source_wh_id,
                    "warehouse_name": loc_map[source_wh_id]["name"],
                    "material_id": r["material_id"],
                    "sku_code": m["sku_code"],
                    "name": m["name"],
                    "unit": m["unit"],
                    "available_qty": avail,
                    "min_stock_alert": min_req,
                })

    return {
        "warehouse_alerts": sorted(warehouse_alerts, key=lambda x: x["current_qty"]),
        "warehouse_reorders": sorted(warehouse_reorders, key=lambda x: x["available_qty"]),
    }


@router.post("/dispatch", status_code=201, dependencies=[Depends(manager_tier)])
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
