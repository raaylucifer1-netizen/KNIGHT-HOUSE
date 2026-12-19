import csv
import io
from datetime import datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.config import get_settings
from ...core.security import CurrentUser, owner_warehouse_ids, scoped_warehouse
from ...schemas.wms import LedgerFilter, StockTxnCreate

LEDGER_SELECT = "*, materials(sku_code,name,unit), profiles(full_name), warehouses(name)"
BATCH = 1000


async def fetch_all(build) -> list[dict]:
    rows: list[dict] = []
    while True:
        data = (await build().range(len(rows), len(rows) + BATCH - 1).execute()).data
        rows += data
        if len(data) < BATCH:
            return rows


async def post_transaction(db: AsyncClient, user: CurrentUser, txn: StockTxnCreate) -> dict:
    if txn.txn_type == "ADJUSTMENT" and user.role != "owner":
        raise HTTPException(403, "Only an owner can post ADJUSTMENT")
    scoped_warehouse(user, txn.warehouse_id)
    row = txn.model_dump(mode="json") | {"created_by": str(user.id)}
    try:
        return (await db.table("stock_ledger").insert(row).execute()).data[0]
    except APIError as e:
        message = e.message or ""
        if message.startswith("INSUFFICIENT_STOCK"):
            raise HTTPException(400, message.replace("INSUFFICIENT_STOCK:", "Insufficient stock:"))
        if e.code == "23505":  # replay of an offline-queued entry
            found = await (db.table("stock_ledger").select("*")
                           .eq("client_txn_id", str(txn.client_txn_id))
                           .eq("created_by", str(user.id)).execute())
            if found.data:
                return found.data[0]
        if e.code in ("23503", "23514", "22003"):
            raise HTTPException(400, "Invalid warehouse, material or quantity")
        raise


async def current_stock(db: AsyncClient, warehouse_id: UUID | None, wh_ids: list[str] | None = None, role: str | None = None) -> list[dict]:
    if warehouse_id is None and wh_ids is not None and not wh_ids:
        return []

    def build():
        q = db.table("current_stock").select("*, materials(*), warehouses(name)")
        if warehouse_id:
            q = q.eq("warehouse_id", str(warehouse_id))
        elif wh_ids is not None:
            q = q.in_("warehouse_id", wh_ids)
        return q.order("warehouse_id").order("material_id")

    hide_all_prices = role in ("supervisor", "gate")
    hide_cost = role == "cashier"
    result = []
    for r in await fetch_all(build):
        m = r["materials"]
        result.append({
            **{k: r[k] for k in ("warehouse_id", "material_id", "available_qty", "last_updated")},
            **{k: m[k] for k in ("sku_code", "name", "category", "unit", "min_stock_alert")},
            "barcode": m.get("barcode"),
            "brand": m.get("brand"),
            "cost_price": None if (hide_all_prices or hide_cost) else m.get("cost_price"),
            "mrp": None if hide_all_prices else m.get("mrp"),
            "selling_price": None if hide_all_prices else m.get("selling_price"),
            "warehouse_name": r["warehouses"]["name"],
            "is_low_stock": r["available_qty"] <= m["min_stock_alert"],
        })
    return sorted(result, key=lambda x: (x["sku_code"], x["warehouse_name"]))


def ledger_query(db: AsyncClient, user: CurrentUser, f: LedgerFilter, count: bool = False, wh_ids: list[str] | None = None):
    warehouse_id = scoped_warehouse(user, f.warehouse_id)
    q = db.table("stock_ledger").select(LEDGER_SELECT, count="exact" if count else None)
    if warehouse_id:
        q = q.eq("warehouse_id", str(warehouse_id))
    elif wh_ids is not None:
        q = q.in_("warehouse_id", wh_ids or ["00000000-0000-0000-0000-000000000000"])
    if f.material_id:
        q = q.eq("material_id", str(f.material_id))
    if f.txn_type:
        q = q.eq("txn_type", f.txn_type)
    if f.mine:
        q = q.eq("created_by", str(user.id))
    tz = ZoneInfo(get_settings().TIMEZONE)
    if f.start_date:
        q = q.gte("created_at", datetime.combine(f.start_date, time.min, tz).isoformat())
    if f.end_date:
        q = q.lt("created_at", datetime.combine(f.end_date + timedelta(days=1), time.min, tz).isoformat())
    return q


def safe_cell(value) -> str:
    text = "" if value is None else str(value)
    return "'" + text if text.startswith(("=", "+", "-", "@", "\t", "\r")) else text


async def csv_stream(db: AsyncClient, user: CurrentUser, f: LedgerFilter, wh_ids: list[str] | None = None):
    tz = ZoneInfo(get_settings().TIMEZONE)

    def line(values) -> str:
        buf = io.StringIO()
        csv.writer(buf).writerow([safe_cell(v) for v in values])
        return buf.getvalue()

    yield "﻿" + line(["Timestamp", "Warehouse", "SKU", "Material", "Type", "Quantity", "Unit",
                          "Party", "Vehicle", "Challan", "Remarks", "Created By", "Entry ID"])
    offset = 0
    while True:
        # ascending order keeps offsets stable while new rows are appended
        res = await (ledger_query(db, user, f, wh_ids=wh_ids).order("created_at").order("id")
                     .range(offset, offset + BATCH - 1).execute())
        for r in res.data:
            m = r["materials"]
            yield line([datetime.fromisoformat(r["created_at"]).astimezone(tz).isoformat(sep=" ", timespec="seconds"),
                        r["warehouses"]["name"], m["sku_code"], m["name"], r["txn_type"], r["quantity"],
                        m["unit"], r["party_name"], r["vehicle_no"], r["challan_no"], r["remarks"],
                        r["profiles"]["full_name"], r["id"]])
        if len(res.data) < BATCH:
            return
        offset += BATCH
