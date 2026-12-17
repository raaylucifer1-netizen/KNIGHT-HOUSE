from datetime import datetime, time
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ..core.config import get_settings
from ..core.database import get_db
from ..core.security import CurrentUser, get_current_user, scoped_warehouse
from ..schemas.wms import SaleCreate

router = APIRouter(prefix="/api/pos", tags=["pos"])


@router.get("/sales")
async def list_sales(warehouse_id: UUID | None = None, user: CurrentUser = Depends(get_current_user),
                     db: AsyncClient = Depends(get_db)):
    wh = scoped_warehouse(user, warehouse_id)
    q = (db.table("sales_invoices")
         .select("*, warehouses(name), profiles(full_name), sales_items(*, materials(sku_code,name,unit))")
         .order("created_at", desc=True).limit(50))
    if wh:
        q = q.eq("warehouse_id", str(wh))
    rows = (await q.execute()).data

    tz = ZoneInfo(get_settings().TIMEZONE)
    today_start = datetime.combine(datetime.now(tz).date(), time.min, tz)
    today_rows = [r for r in rows if datetime.fromisoformat(r["created_at"]).astimezone(tz) >= today_start]

    today_profit = sum(
        float(it.get("profit") or 0)
        for r in today_rows
        for it in (r.get("sales_items") or [])
    ) - sum(float(r.get("discount") or 0) for r in today_rows)

    if user.role not in ("owner", "manager"):
        for r in rows:
            for it in (r.get("sales_items") or []):
                it.pop("cost_price", None)
                it.pop("profit", None)

    return {
        "items": rows,
        "today_revenue": sum(float(r["total_amount"]) for r in today_rows),
        "today_bills": len(today_rows),
        **({"today_profit": round(today_profit, 2)} if user.role in ("owner", "manager") else {}),
    }


@router.post("/checkout", status_code=201)
async def checkout(body: SaleCreate, user: CurrentUser = Depends(get_current_user),
                   db: AsyncClient = Depends(get_db)):
    wh = scoped_warehouse(user, body.warehouse_id)
    if not wh:
        raise HTTPException(400, "Select a store/warehouse for billing")

    mat_ids = [str(i.material_id) for i in body.items]
    mat_rows = (await db.table("materials").select("id,cost_price,mrp,selling_price").in_("id", mat_ids).execute()).data
    mat_map = {m["id"]: m for m in mat_rows}

    tz = ZoneInfo(get_settings().TIMEZONE)
    invoice_no = f"KNT-{datetime.now(tz).strftime('%y%m%d')}-{uuid4().hex[:6].upper()}"
    subtotal = sum(float(i.quantity) * float(i.unit_price) for i in body.items)
    discount = min(float(body.discount), subtotal)
    total = round(subtotal - discount, 2)
    party = body.customer_name or body.customer_phone or "Walk-in Customer"

    for item in body.items:
        try:
            await db.table("stock_ledger").insert({
                "warehouse_id": str(wh),
                "material_id": str(item.material_id),
                "txn_type": "SALE",
                "quantity": float(item.quantity),
                "party_name": party,
                "challan_no": invoice_no,
                "remarks": f"POS Sale ({body.payment_mode})",
                "created_by": str(user.id),
            }).execute()
        except APIError as e:
            msg = e.message or ""
            if msg.startswith("INSUFFICIENT_STOCK"):
                raise HTTPException(400, msg.replace("INSUFFICIENT_STOCK:", "Insufficient stock:"))
            raise

    inv = (await db.table("sales_invoices").insert({
        "invoice_no": invoice_no,
        "warehouse_id": str(wh),
        "cashier_id": str(user.id),
        "customer_name": body.customer_name,
        "customer_phone": body.customer_phone,
        "payment_mode": body.payment_mode,
        "subtotal": round(subtotal, 2),
        "discount": round(discount, 2),
        "total_amount": total,
    }).execute()).data[0]

    sale_items_payload = []
    for item in body.items:
        m = mat_map.get(str(item.material_id), {})
        cp = float(m.get("cost_price") or 0)
        sp = float(item.unit_price)
        mrp = float(m.get("mrp") if m.get("mrp") is not None else sp)
        q = float(item.quantity)
        sale_items_payload.append({
            "invoice_id": inv["id"],
            "material_id": str(item.material_id),
            "quantity": q,
            "unit_price": sp,
            "cost_price": cp,
            "mrp": mrp,
            "discount_amount": round(max(0.0, (mrp - sp) * q), 2),
            "profit": round((sp - cp) * q, 2),
            "line_total": round(q * sp, 2),
        })

    await db.table("sales_items").insert(sale_items_payload).execute()
    return inv
