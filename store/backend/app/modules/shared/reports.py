from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from supabase import AsyncClient

from ...core.database import get_db
from ...core.security import CurrentUser, owner_warehouse_ids, require_roles, scoped_warehouse
from ...schemas.wms import LedgerFilter
from ..warehouse import wms_service as svc

router = APIRouter(prefix="/api/reports", tags=["reports"])
analysts = require_roles(["manager", "owner"])


@router.get("/dead-stock")
async def dead_stock(days: int = Query(30, ge=1, le=3650), warehouse_id: UUID | None = None,
                     user: CurrentUser = Depends(analysts), db: AsyncClient = Depends(get_db)):
    wh = scoped_warehouse(user, warehouse_id)
    res = await db.rpc("dead_stock", {"p_days": days, "p_warehouse": str(wh) if wh else None}).execute()
    if wh:
        return res.data
    allowed = set(await owner_warehouse_ids(db, user))
    return [r for r in res.data if r["warehouse_id"] in allowed]


@router.get("/analytics")
async def analytics(warehouse_id: UUID | None = None, user: CurrentUser = Depends(analysts),
                    db: AsyncClient = Depends(get_db)):
    wh = scoped_warehouse(user, warehouse_id)
    iq = db.table("sales_invoices").select("id,warehouse_id,total_amount,discount,refunded_amount,status,created_at,warehouses(name)")
    if wh:
        iq = iq.eq("warehouse_id", str(wh))
    else:
        wh_ids = await owner_warehouse_ids(db, user)
        if not wh_ids:
            return {"total_bills": 0, "total_revenue": 0.0, "total_discount": 0.0, "total_profit": 0.0, "by_store": [], "top_products": []}
        iq = iq.in_("warehouse_id", wh_ids)
    invoices = [i for i in (await iq.order("created_at", desc=True).limit(1000).execute()).data if i.get("status") != "CANCELLED"]

    inv_ids = [i["id"] for i in invoices]
    items: list[dict] = []
    if inv_ids:
        items = (await db.table("sales_items")
                 .select("invoice_id,material_id,quantity,returned_qty,line_total,discount_amount,profit,materials(sku_code,name)")
                 .in_("invoice_id", inv_ids).execute()).data

    def kept_ratio(it: dict) -> float:
        qs = float(it.get("quantity") or 0)
        qr = float(it.get("returned_qty") or 0)
        return max(0.0, (qs - qr) / qs) if qs > 0 else 0.0

    total_revenue = sum(max(0.0, float(i["total_amount"]) - float(i.get("refunded_amount") or 0)) for i in invoices)
    total_discount = sum(float(i.get("discount") or 0) for i in invoices if i.get("status") != "RETURNED") + sum(float(it.get("discount_amount") or 0) * kept_ratio(it) for it in items)
    total_profit = sum(float(it.get("profit") or 0) * kept_ratio(it) for it in items) - sum(float(i.get("discount") or 0) for i in invoices if i.get("status") != "RETURNED")

    by_store: dict[str, dict] = {}
    inv_store = {i["id"]: (i["warehouse_id"], i["warehouses"]["name"]) for i in invoices}
    for i in invoices:
        s = by_store.setdefault(i["warehouse_id"], {"warehouse_id": i["warehouse_id"], "name": i["warehouses"]["name"], "bills": 0, "revenue": 0.0, "profit": 0.0})
        s["bills"] += 1
        s["revenue"] += max(0.0, float(i["total_amount"]) - float(i.get("refunded_amount") or 0))
        if i.get("status") != "RETURNED":
            s["profit"] -= float(i.get("discount") or 0)
    for it in items:
        wid, _ = inv_store[it["invoice_id"]]
        by_store[wid]["profit"] += float(it.get("profit") or 0) * kept_ratio(it)

    by_product: dict[str, dict] = {}
    for it in items:
        kr = kept_ratio(it)
        if kr <= 0:
            continue
        mid = it["material_id"]
        m = it["materials"]
        p = by_product.setdefault(mid, {"material_id": mid, "sku_code": m["sku_code"], "name": m["name"], "qty": 0.0, "revenue": 0.0, "profit": 0.0})
        p["qty"] += float(it["quantity"]) - float(it.get("returned_qty") or 0)
        p["revenue"] += float(it["line_total"]) * kr
        p["profit"] += float(it.get("profit") or 0) * kr

    return {
        "total_bills": len(invoices),
        "total_revenue": round(total_revenue, 2),
        "total_discount": round(total_discount, 2),
        "total_profit": round(total_profit, 2),
        "by_store": sorted(by_store.values(), key=lambda x: x["revenue"], reverse=True),
        "top_products": sorted(by_product.values(), key=lambda x: x["revenue"], reverse=True)[:10],
    }


@router.get("/export-csv")
async def export_csv(f: LedgerFilter = Depends(), user: CurrentUser = Depends(analysts),
                     db: AsyncClient = Depends(get_db)):
    scoped_warehouse(user, f.warehouse_id)  # fail before streaming starts
    wh_ids = None if f.warehouse_id or user.role != "owner" else await owner_warehouse_ids(db, user)
    return StreamingResponse(
        svc.csv_stream(db, user, f, wh_ids=wh_ids), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="stock-ledger-{date.today()}.csv"'},
    )
