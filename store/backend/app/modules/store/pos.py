import re
from datetime import date, datetime, time, timedelta, timezone
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.config import get_settings
from ...core.database import get_db
from ...core.security import CurrentUser, get_current_user, owner_scope_id, owner_warehouse_ids, scoped_warehouse
from ...schemas.wms import SaleCancelInput, SaleCreate, SaleReturnCreate

router = APIRouter(prefix="/api/pos", tags=["pos"])

INVOICE_SELECT = "*, warehouses(name,location), profiles!sales_invoices_cashier_id_fkey(full_name), sales_items(*, materials(sku_code,name,unit,hsn_code))"


def _clean_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    digits = re.sub(r"\D", "", phone)
    return digits[-10:] if len(digits) >= 10 else digits or None


def _redact_invoice(inv: dict, role: str) -> dict:
    if role not in ("owner", "manager"):
        for it in (inv.get("sales_items") or []):
            it.pop("cost_price", None)
            it.pop("profit", None)
    return inv


async def _fetch_invoice(db: AsyncClient, invoice_id: str) -> dict:
    # Use explicit FK hint; fallback safely if PostgREST alias differs
    try:
        res = await db.table("sales_invoices").select(INVOICE_SELECT).eq("id", invoice_id).limit(1).execute()
    except APIError:
        res = await db.table("sales_invoices").select(
            "*, warehouses(name,location), sales_items(*, materials(sku_code,name,unit,hsn_code))"
        ).eq("id", invoice_id).limit(1).execute()
    if not res.data:
        raise HTTPException(404, "Invoice not found")
    return res.data[0]


async def _verify_invoice_access(db: AsyncClient, user: CurrentUser, inv: dict) -> None:
    if user.role == "owner":
        wh_ids = set(await owner_warehouse_ids(db, user))
        if inv["warehouse_id"] not in wh_ids:
            raise HTTPException(403, "Invoice does not belong to your business")
    elif str(user.warehouse_id) != inv["warehouse_id"]:
        raise HTTPException(403, "Invoice does not belong to your store")


async def _compute_today_kpis(db: AsyncClient, wh: UUID | None, wh_ids: list[str] | None, role: str) -> dict:
    tz = ZoneInfo(get_settings().TIMEZONE)
    today_start = datetime.combine(datetime.now(tz).date(), time.min, tz).astimezone(timezone.utc).isoformat()
    q = db.table("sales_invoices").select(
        "id,total_amount,discount,refunded_amount,status,sales_items(quantity,returned_qty,profit)"
    ).gte("created_at", today_start)
    if wh:
        q = q.eq("warehouse_id", str(wh))
    elif wh_ids:
        q = q.in_("warehouse_id", wh_ids)
    else:
        return {"today_revenue": 0.0, "today_bills": 0, **({"today_profit": 0.0} if role in ("owner", "manager") else {})}

    rows = (await q.execute()).data
    active = [r for r in rows if r.get("status") != "CANCELLED"]
    today_revenue = sum(max(0.0, float(r["total_amount"]) - float(r.get("refunded_amount") or 0)) for r in active)
    def net_item_profit(it: dict) -> float:
        q_sold = float(it.get("quantity") or 0)
        q_ret = float(it.get("returned_qty") or 0)
        if q_sold <= 0:
            return 0.0
        kept_ratio = max(0.0, (q_sold - q_ret) / q_sold)
        return float(it.get("profit") or 0) * kept_ratio

    today_profit = sum(
        net_item_profit(it)
        for r in active
        for it in (r.get("sales_items") or [])
    ) - sum(
        float(r.get("discount") or 0)
        for r in active
        if r.get("status") != "RETURNED"
    )

    return {
        "today_revenue": round(today_revenue, 2),
        "today_bills": len(active),
        **({"today_profit": round(today_profit, 2)} if role in ("owner", "manager") else {}),
    }


async def _create_sale_internal(db: AsyncClient, user: CurrentUser, body: SaleCreate, wh: UUID) -> dict:
    oid = owner_scope_id(user)

    # 1. Idempotency check for offline POS queue retries
    if body.client_txn_id:
        existing_inv = (await db.table("sales_invoices")
                        .select("id,warehouse_id")
                        .eq("client_txn_id", str(body.client_txn_id))
                        .limit(1).execute()).data
        if existing_inv:
            inv = await _fetch_invoice(db, existing_inv[0]["id"])
            await _verify_invoice_access(db, user, inv)
            return _redact_invoice(inv, user.role)

    # 2. Fetch materials scoped to owner
    mat_ids = list({str(i.material_id) for i in body.items})
    mat_rows = (await db.table("materials")
                .select("id,sku_code,name,unit,cost_price,mrp,selling_price,gst_rate,hsn_code,owner_id")
                .in_("id", mat_ids)
                .eq("owner_id", oid)
                .execute()).data
    mat_map = {m["id"]: m for m in mat_rows}
    if len(mat_map) != len(mat_ids):
        raise HTTPException(400, "One or more products were not found in your catalog")

    # 3. Validate total stock BEFORE touching customer stats or stock ledger
    req_by_mat: dict[str, float] = {}
    for item in body.items:
        mid = str(item.material_id)
        req_by_mat[mid] = req_by_mat.get(mid, 0.0) + float(item.quantity)

    stock_rows = (await db.table("current_stock")
                  .select("material_id,available_qty")
                  .eq("warehouse_id", str(wh))
                  .in_("material_id", list(req_by_mat.keys()))
                  .execute()).data
    avail_map = {r["material_id"]: float(r["available_qty"]) for r in stock_rows}
    for mid, need in req_by_mat.items():
        have = avail_map.get(mid, 0.0)
        if have < need:
            mname = mat_map[mid]["name"]
            raise HTTPException(400, f"Insufficient stock for {mname}: available {have:g}, requested {need:g}")

    # 3b. Price-override guard: only manager/owner may bill below catalog selling price / MRP
    if user.role not in ("owner", "manager"):
        for item in body.items:
            m = mat_map[str(item.material_id)]
            floor_raw = m.get("selling_price") if m.get("selling_price") is not None else m.get("mrp")
            if floor_raw is not None:
                floor = float(floor_raw)
                if float(item.unit_price) + 0.01 < floor:
                    raise HTTPException(
                        403,
                        f"Only manager or owner can reduce price for {m['name']} below ₹{floor:.2f}",
                    )

    # 4. Totals, discount-aware GST, and split payment validation
    subtotal = sum(float(i.quantity) * float(i.unit_price) for i in body.items)
    discount = min(float(body.discount), subtotal)
    extra = float(body.extra_charges)
    total = round(subtotal - discount + extra, 2)
    disc_ratio = (discount / subtotal) if subtotal > 0 else 0.0

    payment_splits: list[dict] = []
    cash_amount = 0.0
    if body.payment_mode == "SPLIT":
        if not body.payment_splits:
            raise HTTPException(400, "Enter split payment breakdown")
        split_sum = round(sum(float(s.amount) for s in body.payment_splits), 2)
        if abs(split_sum - total) > 0.01:
            raise HTTPException(400, f"Split payments (₹{split_sum:.2f}) must equal bill total (₹{total:.2f})")
        payment_splits = [{"mode": s.mode, "amount": round(float(s.amount), 2)} for s in body.payment_splits]
        cash_amount = sum(s["amount"] for s in payment_splits if s["mode"] == "CASH")
    else:
        payment_splits = [{"mode": body.payment_mode, "amount": total}]
        if body.payment_mode == "CASH":
            cash_amount = total

    cash_tendered: float | None = None
    change_due: float | None = None
    if body.cash_tendered is not None:
        cash_tendered = round(float(body.cash_tendered), 2)
        if cash_amount > 0 and cash_tendered + 0.001 < cash_amount:
            raise HTTPException(400, f"Cash tendered (₹{cash_tendered:.2f}) is less than cash due (₹{cash_amount:.2f})")
        change_due = round(max(0.0, cash_tendered - cash_amount), 2)

    tz = ZoneInfo(get_settings().TIMEZONE)
    invoice_no = f"KNT-{datetime.now(tz).strftime('%y%m%d')}-{uuid4().hex[:6].upper()}"
    clean_phone = _clean_phone(body.customer_phone)
    party = body.customer_name or clean_phone or "Walk-in Customer"

    # 5. Deduct SALE from stock_ledger with clean compensating reversal if a race hits mid-loop
    deducted: list[tuple[str, float]] = []
    try:
        for item in body.items:
            mid = str(item.material_id)
            q_val = float(item.quantity)
            await db.table("stock_ledger").insert({
                "warehouse_id": str(wh),
                "material_id": mid,
                "txn_type": "SALE",
                "quantity": q_val,
                "party_name": party,
                "challan_no": invoice_no,
                "remarks": f"POS Sale ({body.payment_mode})",
                "created_by": str(user.id),
            }).execute()
            deducted.append((mid, q_val))
    except APIError as e:
        for mid, q_val in deducted:
            await db.table("stock_ledger").insert({
                "warehouse_id": str(wh),
                "material_id": mid,
                "txn_type": "RETURN",
                "quantity": q_val,
                "party_name": party,
                "challan_no": invoice_no,
                "remarks": "Rollback failed POS checkout",
                "created_by": str(user.id),
            }).execute()
        msg = e.message or ""
        if msg.startswith("INSUFFICIENT_STOCK"):
            raise HTTPException(400, msg.replace("INSUFFICIENT_STOCK:", "Insufficient stock:"))
        raise

    # 6. Auto-create or update customer profile AFTER stock deduction succeeded
    customer_id = None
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

    # 7. Calculate line items & discount-adjusted GST
    sale_items_payload = []
    total_cgst = 0.0
    total_sgst = 0.0
    total_taxable = 0.0
    for item in body.items:
        m = mat_map[str(item.material_id)]
        cp = float(m.get("cost_price") or 0)
        sp = float(item.unit_price)
        mrp = float(m.get("mrp") if m.get("mrp") is not None else sp)
        gst_rate = float(m.get("gst_rate") or 0)
        q = float(item.quantity)
        line_total = round(q * sp, 2)
        discounted_line = round(line_total * (1.0 - disc_ratio), 2)
        taxable = discounted_line / (1.0 + gst_rate / 100.0) if gst_rate > 0 else discounted_line
        gst_amt = discounted_line - taxable
        cgst = round(gst_amt / 2.0, 2)
        sgst = round(gst_amt - cgst, 2)
        total_cgst += cgst
        total_sgst += sgst
        total_taxable += taxable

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

    inv_payload = {
        "invoice_no": invoice_no,
        "warehouse_id": str(wh),
        "cashier_id": str(user.id),
        "customer_id": customer_id,
        "customer_name": body.customer_name,
        "customer_phone": clean_phone,
        "payment_mode": body.payment_mode,
        "payment_splits": payment_splits,
        "cash_tendered": cash_tendered,
        "change_due": change_due,
        "subtotal": round(subtotal, 2),
        "discount": round(discount, 2),
        "extra_charges": round(extra, 2),
        "taxable_amount": round(total_taxable, 2),
        "cgst_amount": round(total_cgst, 2),
        "sgst_amount": round(total_sgst, 2),
        "total_amount": total,
        "status": "COMPLETED",
        "refunded_amount": 0,
    }
    if body.client_txn_id:
        inv_payload["client_txn_id"] = str(body.client_txn_id)

    inv = (await db.table("sales_invoices").insert(inv_payload).execute()).data[0]
    for si in sale_items_payload:
        si["invoice_id"] = inv["id"]
    await db.table("sales_items").insert(sale_items_payload).execute()

    full_inv = await _fetch_invoice(db, inv["id"])
    return _redact_invoice(full_inv, user.role)


@router.get("/customers")
async def list_customers(search: str | None = None, limit: int = Query(50, ge=1, le=200),
                         user: CurrentUser = Depends(get_current_user),
                         db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    q = db.table("customers").select("*").eq("owner_id", oid).order("last_visit_at", desc=True).limit(limit)
    if search and search.strip():
        s = search.strip()
        q = q.or_(f"name.ilike.%{s}%,phone.ilike.%{s}%")
    return (await q.execute()).data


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
             .select("id,invoice_no,total_amount,payment_mode,status,refunded_amount,created_at")
             .eq("customer_id", cust["id"])
             .order("created_at", desc=True).limit(5).execute()).data
    return {"customer": cust, "recent_bills": bills}


@router.get("/customers/{customer_id}/bills")
async def customer_bills(customer_id: UUID, user: CurrentUser = Depends(get_current_user),
                         db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    cust_res = await db.table("customers").select("*").eq("id", str(customer_id)).eq("owner_id", oid).limit(1).execute()
    if not cust_res.data:
        raise HTTPException(404, "Customer not found")
    wh_ids = await owner_warehouse_ids(db, user)
    if not wh_ids:
        return {"customer": cust_res.data[0], "bills": []}
    try:
        bills = (await db.table("sales_invoices")
                 .select(INVOICE_SELECT)
                 .eq("customer_id", str(customer_id))
                 .in_("warehouse_id", wh_ids)
                 .order("created_at", desc=True).limit(100).execute()).data
    except APIError:
        bills = (await db.table("sales_invoices")
                 .select("*, warehouses(name,location), sales_items(*, materials(sku_code,name,unit,hsn_code))")
                 .eq("customer_id", str(customer_id))
                 .in_("warehouse_id", wh_ids)
                 .order("created_at", desc=True).limit(100).execute()).data
    return {"customer": cust_res.data[0], "bills": [_redact_invoice(b, user.role) for b in bills]}


@router.get("/sales")
async def list_sales(
    warehouse_id: UUID | None = None,
    search: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    status: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    user: CurrentUser = Depends(get_current_user),
    db: AsyncClient = Depends(get_db),
):
    wh = scoped_warehouse(user, warehouse_id)
    wh_ids = None if wh else await owner_warehouse_ids(db, user)
    if not wh and not wh_ids:
        return {"items": [], "today_revenue": 0.0, "today_bills": 0, **({"today_profit": 0.0} if user.role in ("owner", "manager") else {})}

    def build_query(sel: str):
        q = db.table("sales_invoices").select(sel).order("created_at", desc=True).limit(limit)
        if wh:
            q = q.eq("warehouse_id", str(wh))
        else:
            q = q.in_("warehouse_id", wh_ids or [])
        if status and status != "ALL":
            q = q.eq("status", status)
        tz = ZoneInfo(get_settings().TIMEZONE)
        if start_date:
            s_iso = datetime.combine(start_date, time.min, tz).astimezone(timezone.utc).isoformat()
            q = q.gte("created_at", s_iso)
        if end_date:
            e_iso = datetime.combine(end_date + timedelta(days=1), time.min, tz).astimezone(timezone.utc).isoformat()
            q = q.lt("created_at", e_iso)
        if search and search.strip():
            s = search.strip()
            q = q.or_(f"invoice_no.ilike.%{s}%,customer_name.ilike.%{s}%,customer_phone.ilike.%{s}%")
        return q

    try:
        rows = (await build_query(INVOICE_SELECT).execute()).data
    except APIError:
        rows = (await build_query("*, warehouses(name,location), sales_items(*, materials(sku_code,name,unit,hsn_code))").execute()).data

    rows = [_redact_invoice(r, user.role) for r in rows]
    kpis = await _compute_today_kpis(db, wh, wh_ids, user.role)
    return {"items": rows, **kpis}


@router.get("/returns")
async def list_returns(
    warehouse_id: UUID | None = None,
    limit: int = Query(50, ge=1, le=200),
    user: CurrentUser = Depends(get_current_user),
    db: AsyncClient = Depends(get_db),
):
    wh = scoped_warehouse(user, warehouse_id)
    q = (db.table("sales_returns")
         .select("*, sales_invoices!sales_returns_invoice_id_fkey(invoice_no,customer_name,customer_phone), warehouses(name)")
         .order("created_at", desc=True).limit(limit))
    if wh:
        q = q.eq("warehouse_id", str(wh))
    else:
        wh_ids = await owner_warehouse_ids(db, user)
        if not wh_ids:
            return []
        q = q.in_("warehouse_id", wh_ids)
    try:
        return (await q.execute()).data
    except APIError:
        q2 = db.table("sales_returns").select("*, warehouses(name)").order("created_at", desc=True).limit(limit)
        if wh:
            q2 = q2.eq("warehouse_id", str(wh))
        else:
            q2 = q2.in_("warehouse_id", await owner_warehouse_ids(db, user))
        return (await q2.execute()).data


@router.post("/checkout", status_code=201)
async def checkout(body: SaleCreate, user: CurrentUser = Depends(get_current_user),
                   db: AsyncClient = Depends(get_db)):
    wh = scoped_warehouse(user, body.warehouse_id)
    if not wh:
        raise HTTPException(400, "Select a store/warehouse for billing")
    return await _create_sale_internal(db, user, body, wh)


@router.post("/sales/{invoice_id}/return", status_code=201)
async def return_or_exchange_sale(invoice_id: UUID, body: SaleReturnCreate,
                                  user: CurrentUser = Depends(get_current_user),
                                  db: AsyncClient = Depends(get_db)):
    inv = await _fetch_invoice(db, str(invoice_id))
    await _verify_invoice_access(db, user, inv)

    if inv.get("status") == "CANCELLED":
        raise HTTPException(400, "Cannot return items from a cancelled bill")
    if inv.get("status") == "RETURNED":
        raise HTTPException(400, "All items in this bill have already been returned")

    item_map = {it["id"]: it for it in (inv.get("sales_items") or [])}
    subtotal = float(inv.get("subtotal") or 0)
    discount = float(inv.get("discount") or 0)
    paid_ratio = ((subtotal - discount) / subtotal) if subtotal > 0 else 1.0

    validated_returns: list[tuple[dict, float, float]] = []
    refund_total = 0.0
    for req in body.items:
        si = item_map.get(str(req.sales_item_id))
        if not si:
            raise HTTPException(400, "Selected line item does not belong to this invoice")
        sold_qty = float(si["quantity"])
        already_ret = float(si.get("returned_qty") or 0)
        rem = round(sold_qty - already_ret, 2)
        q_ret = float(req.quantity)
        if q_ret > rem + 0.001:
            name = si["materials"]["name"]
            raise HTTPException(400, f"Cannot return {q_ret:g} of {name}; only {rem:g} remaining")
        line_refund = round(q_ret * float(si["unit_price"]) * paid_ratio, 2)
        refund_total += line_refund
        validated_returns.append((si, q_ret, line_refund))

    refund_total = round(refund_total, 2)
    tz = ZoneInfo(get_settings().TIMEZONE)
    return_no = f"RET-{datetime.now(tz).strftime('%y%m%d')}-{uuid4().hex[:6].upper()}"
    party = inv.get("customer_name") or inv.get("customer_phone") or "Walk-in Customer"

    # 1. Post RETURN entries into stock_ledger (restores sellable stock)
    for si, q_ret, _ in validated_returns:
        await db.table("stock_ledger").insert({
            "warehouse_id": inv["warehouse_id"],
            "material_id": si["material_id"],
            "txn_type": "RETURN",
            "quantity": q_ret,
            "party_name": party,
            "challan_no": return_no,
            "remarks": f"{body.return_type} for {inv['invoice_no']}: {body.reason}",
            "created_by": str(user.id),
        }).execute()

    # 2. If EXCHANGE with replacement items, create linked exchange invoice
    exchange_invoice = None
    if body.return_type == "EXCHANGE" and body.exchange_items:
        ex_body = SaleCreate(
            warehouse_id=UUID(inv["warehouse_id"]),
            customer_name=inv.get("customer_name"),
            customer_phone=inv.get("customer_phone"),
            payment_mode=body.exchange_payment_mode,
            payment_splits=body.exchange_payment_splits,
            cash_tendered=body.exchange_cash_tendered,
            discount=body.exchange_discount,
            extra_charges=0,
            items=body.exchange_items,
        )
        exchange_invoice = await _create_sale_internal(db, user, ex_body, UUID(inv["warehouse_id"]))

    # 3. Update returned_qty on each sales_item
    items_snapshot = []
    for si, q_ret, line_refund in validated_returns:
        new_ret = round(float(si.get("returned_qty") or 0) + q_ret, 2)
        await db.table("sales_items").update({"returned_qty": new_ret}).eq("id", si["id"]).execute()
        items_snapshot.append({
            "sales_item_id": si["id"],
            "material_id": si["material_id"],
            "name": si["materials"]["name"],
            "sku_code": si["materials"]["sku_code"],
            "quantity": q_ret,
            "unit_price": float(si["unit_price"]),
            "refund_amount": line_refund,
        })

    # 4. Update invoice status & refunded_amount
    new_refunded = round(float(inv.get("refunded_amount") or 0) + refund_total, 2)
    refreshed_items = (await db.table("sales_items").select("quantity,returned_qty").eq("invoice_id", inv["id"]).execute()).data
    all_returned = all(float(i.get("returned_qty") or 0) + 0.001 >= float(i["quantity"]) for i in refreshed_items)
    new_status = "RETURNED" if all_returned else "PARTIAL_RETURN"

    await db.table("sales_invoices").update({
        "refunded_amount": new_refunded,
        "status": new_status,
    }).eq("id", inv["id"]).execute()

    # 5. Adjust customer total_spent (never negative)
    if inv.get("customer_id"):
        cust = (await db.table("customers").select("id,total_spent").eq("id", inv["customer_id"]).limit(1).execute()).data
        if cust:
            new_spent = max(0.0, round(float(cust[0].get("total_spent") or 0) - refund_total, 2))
            await db.table("customers").update({"total_spent": new_spent}).eq("id", inv["customer_id"]).execute()

    # 6. Insert sales_returns audit log
    ret_row = (await db.table("sales_returns").insert({
        "return_no": return_no,
        "invoice_id": inv["id"],
        "warehouse_id": inv["warehouse_id"],
        "owner_id": owner_scope_id(user),
        "return_type": body.return_type,
        "refund_mode": "EXCHANGE" if body.return_type == "EXCHANGE" else body.refund_mode,
        "refund_amount": refund_total,
        "exchange_invoice_id": exchange_invoice["id"] if exchange_invoice else None,
        "reason": body.reason,
        "items": items_snapshot,
        "created_by": str(user.id),
    }).execute()).data[0]

    updated_inv = await _fetch_invoice(db, inv["id"])
    return {
        "return_record": ret_row,
        "invoice": _redact_invoice(updated_inv, user.role),
        "exchange_invoice": exchange_invoice,
    }


@router.post("/sales/{invoice_id}/cancel")
async def cancel_sale(invoice_id: UUID, body: SaleCancelInput,
                      user: CurrentUser = Depends(get_current_user),
                      db: AsyncClient = Depends(get_db)):
    inv = await _fetch_invoice(db, str(invoice_id))
    await _verify_invoice_access(db, user, inv)

    if inv.get("status") == "CANCELLED":
        raise HTTPException(400, "Bill is already cancelled")
    if inv.get("status") == "RETURNED":
        raise HTTPException(400, "Cannot cancel a bill that is already fully returned")

    tz = ZoneInfo(get_settings().TIMEZONE)
    return_no = f"CAN-{datetime.now(tz).strftime('%y%m%d')}-{uuid4().hex[:6].upper()}"
    party = inv.get("customer_name") or inv.get("customer_phone") or "Walk-in Customer"

    items_snapshot = []
    for si in (inv.get("sales_items") or []):
        rem = round(float(si["quantity"]) - float(si.get("returned_qty") or 0), 2)
        if rem > 0:
            await db.table("stock_ledger").insert({
                "warehouse_id": inv["warehouse_id"],
                "material_id": si["material_id"],
                "txn_type": "RETURN",
                "quantity": rem,
                "party_name": party,
                "challan_no": return_no,
                "remarks": f"Cancelled bill {inv['invoice_no']}: {body.reason}",
                "created_by": str(user.id),
            }).execute()
            await db.table("sales_items").update({"returned_qty": float(si["quantity"])}).eq("id", si["id"]).execute()
            items_snapshot.append({
                "sales_item_id": si["id"],
                "material_id": si["material_id"],
                "name": si["materials"]["name"],
                "sku_code": si["materials"]["sku_code"],
                "quantity": rem,
                "unit_price": float(si["unit_price"]),
                "refund_amount": round(rem * float(si["unit_price"]), 2),
            })

    already_refunded = float(inv.get("refunded_amount") or 0)
    total_amt = float(inv.get("total_amount") or 0)
    net_reversal = round(max(0.0, total_amt - already_refunded), 2)

    await db.table("sales_invoices").update({
        "status": "CANCELLED",
        "refunded_amount": total_amt,
        "cancelled_by": str(user.id),
        "cancelled_at": datetime.now(timezone.utc).isoformat(),
        "cancel_reason": body.reason,
    }).eq("id", inv["id"]).execute()

    if inv.get("customer_id"):
        cust = (await db.table("customers").select("id,visits_count,total_spent").eq("id", inv["customer_id"]).limit(1).execute()).data
        if cust:
            c = cust[0]
            await db.table("customers").update({
                "visits_count": max(0, int(c.get("visits_count") or 0) - 1),
                "total_spent": max(0.0, round(float(c.get("total_spent") or 0) - net_reversal, 2)),
            }).eq("id", inv["customer_id"]).execute()

    await db.table("sales_returns").insert({
        "return_no": return_no,
        "invoice_id": inv["id"],
        "warehouse_id": inv["warehouse_id"],
        "owner_id": owner_scope_id(user),
        "return_type": "CANCEL",
        "refund_mode": "CASH" if inv.get("payment_mode") == "SPLIT" else inv.get("payment_mode", "CASH"),
        "refund_amount": net_reversal,
        "reason": body.reason,
        "items": items_snapshot,
        "created_by": str(user.id),
    }).execute()

    return _redact_invoice(await _fetch_invoice(db, inv["id"]), user.role)

