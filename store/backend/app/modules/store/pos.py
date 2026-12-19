import re
from datetime import datetime, time, timezone
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.config import get_settings
from ...core.database import get_db
from ...core.security import CurrentUser, get_current_user, owner_scope_id, owner_warehouse_ids, scoped_warehouse
from ...schemas.wms import SaleCreate

router = APIRouter(prefix="/api/pos", tags=["pos"])


def _clean_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    digits = re.sub(r"\D", "", phone)
    return digits[-10:] if len(digits) >= 10 else digits or None


@router.get("/customers/lookup")
async def lookup_customer(phone: str = Query(min_length=4, max_length=20),
                          user: CurrentUser = Depends(get_current_user),
                          db: AsyncClient = Depends(get_db)):
    clean = _clean_phone(phone)
    if not clean:
        return {"customer": None, "recent_bills": []}
    oid = owner_scope_id(user)
    res = await db.table("customers").select("*").eq("owner_id", oid).eq("phone", clean).limit(1).execute()
    if not res.data:
        return {"customer": None, "recent_bills": []}
    cust = res.data[0]
    bills = (await db.table("sales_invoices")
             .select("id,invoice_no,total_amount,payment_mode,created_at")
             .eq("customer_id", cust["id"])
             .order("created_at", desc=True).limit(5).execute()).data
    return {"customer": cust, "recent_bills": bills}


@router.get("/sales")
async def list_sales(warehouse_id: UUID | None = None, user: CurrentUser = Depends(get_current_user),
                     db: AsyncClient = Depends(get_db)):
    wh = scoped_warehouse(user, warehouse_id)
    q = (db.table("sales_invoices")
         .select("*, warehouses(name,location), profiles(full_name), sales_items(*, materials(sku_code,name,unit,hsn_code))")
         .order("created_at", desc=True).limit(50))
    if wh:
        q = q.eq("warehouse_id", str(wh))
    else:
        wh_ids = await owner_warehouse_ids(db, user)
        if not wh_ids:
            return {"items": [], "today_revenue": 0.0, "today_bills": 0, **({"today_profit": 0.0} if user.role in ("owner", "manager") else {})}
        q = q.in_("warehouse_id", wh_ids)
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
    mat_rows = (await db.table("materials").select("id,sku_code,name,unit,cost_price,mrp,selling_price,gst_rate,hsn_code").in_("id", mat_ids).execute()).data
    mat_map = {m["id"]: m for m in mat_rows}

    tz = ZoneInfo(get_settings().TIMEZONE)
    invoice_no = f"KNT-{datetime.now(tz).strftime('%y%m%d')}-{uuid4().hex[:6].upper()}"
    subtotal = sum(float(i.quantity) * float(i.unit_price) for i in body.items)
    discount = min(float(body.discount), subtotal)
    extra = float(body.extra_charges)
    total = round(subtotal - discount + extra, 2)

    clean_phone = _clean_phone(body.customer_phone)
    party = body.customer_name or clean_phone or "Walk-in Customer"

    # Auto-create or update customer profile by phone (scoped to owner)
    customer_id = None
    oid = owner_scope_id(user)
    if clean_phone:
        existing = (await db.table("customers").select("*").eq("owner_id", oid).eq("phone", clean_phone).limit(1).execute()).data
        if existing:
            c = existing[0]
            customer_id = c["id"]
            await db.table("customers").update({
                "name": body.customer_name or c.get("name"),
                "visits_count": int(c.get("visits_count") or 0) + 1,
                "total_spent": round(float(c.get("total_spent") or 0) + total, 2),
                "last_visit_at": datetime.now(timezone.utc).isoformat(),
            }).eq("id", customer_id).execute()
        else:
            created = (await db.table("customers").insert({
                "owner_id": oid,
                "phone": clean_phone,
                "name": body.customer_name or None,
                "visits_count": 1,
                "total_spent": total,
                "last_visit_at": datetime.now(timezone.utc).isoformat(),
            }).execute()).data[0]
            customer_id = created["id"]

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

    sale_items_payload = []
    total_cgst = 0.0
    total_sgst = 0.0
    for item in body.items:
        m = mat_map.get(str(item.material_id), {})
        cp = float(m.get("cost_price") or 0)
        sp = float(item.unit_price)
        mrp = float(m.get("mrp") if m.get("mrp") is not None else sp)
        gst_rate = float(m.get("gst_rate") or 0)
        q = float(item.quantity)
        line_total = round(q * sp, 2)
        taxable = line_total / (1.0 + gst_rate / 100.0) if gst_rate > 0 else line_total
        gst_amt = line_total - taxable
        cgst = round(gst_amt / 2.0, 2)
        sgst = round(gst_amt - cgst, 2)
        total_cgst += cgst
        total_sgst += sgst

        sale_items_payload.append({
            "material_id": str(item.material_id),
            "quantity": q,
            "unit_price": sp,
            "cost_price": cp,
            "mrp": mrp,
            "discount_amount": round(max(0.0, (mrp - sp) * q), 2),
            "profit": round((sp - cp) * q, 2),
            "gst_rate": gst_rate,
            "cgst_amount": cgst,
            "sgst_amount": sgst,
            "line_total": line_total,
        })

    total_cgst = round(total_cgst, 2)
    total_sgst = round(total_sgst, 2)
    taxable_amount = round(total - total_cgst - total_sgst, 2)

    inv = (await db.table("sales_invoices").insert({
        "invoice_no": invoice_no,
        "warehouse_id": str(wh),
        "cashier_id": str(user.id),
        "customer_id": customer_id,
        "customer_name": body.customer_name,
        "customer_phone": clean_phone,
        "payment_mode": body.payment_mode,
        "subtotal": round(subtotal, 2),
        "discount": round(discount, 2),
        "extra_charges": round(extra, 2),
        "taxable_amount": taxable_amount,
        "cgst_amount": total_cgst,
        "sgst_amount": total_sgst,
        "total_amount": total,
    }).execute()).data[0]

    for si in sale_items_payload:
        si["invoice_id"] = inv["id"]
    await db.table("sales_items").insert(sale_items_payload).execute()

    full_inv = (await db.table("sales_invoices")
                .select("*, warehouses(name,location), profiles(full_name), sales_items(*, materials(sku_code,name,unit,hsn_code))")
                .eq("id", inv["id"]).single().execute()).data
    if user.role not in ("owner", "manager"):
        for it in (full_inv.get("sales_items") or []):
            it.pop("cost_price", None)
            it.pop("profit", None)
    return full_inv
