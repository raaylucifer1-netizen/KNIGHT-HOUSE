import base64
import hashlib
import json
from datetime import datetime, timezone
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.config import get_settings
from ...core.database import get_db
from ...core.plans import check_and_consume_trial
from ...core.security import CurrentUser, get_current_user, owner_scope_id, owner_warehouse_ids, require_feature, require_roles, scoped_warehouse
from ...schemas.wms import DecodeInput, GateEntryInput, InspectBoxInput, LabelGenerateInput, OutPickInput, PutawayInput, ShelfCreate

router = APIRouter(prefix="/api/inward", tags=["inward"])
managers = require_roles(["manager", "owner"])
supervisors_plus = require_roles(["supervisor", "manager", "owner"])
supervisor_tier = require_feature("feat_supervisor_inspection", "Tier 2 (Growth)")


def _fernet_for(kind: str | None = None) -> Fernet:
    s = get_settings()
    secret = s.SUPABASE_JWT_SECRET or s.SUPABASE_SERVICE_ROLE_KEY
    salt = f":STOCK_{kind}" if kind in ("IN", "OUT") else ""
    key = base64.urlsafe_b64encode(hashlib.sha256((secret + salt).encode()).digest())
    return Fernet(key)


def _token_label_type(token: str | None) -> str:
    if token and token.startswith("KNTOUT1:"):
        return "OUT"
    return "IN"


def _encrypt_payload(data: dict, label_type: str = "IN") -> str:
    kind = "OUT" if label_type == "OUT" else "IN"
    prefix = "KNTOUT1:" if kind == "OUT" else "KNTIN1:"
    raw = json.dumps(data, separators=(",", ":")).encode()
    return prefix + _fernet_for(kind).encrypt(raw).decode()


def _decrypt_token(token: str) -> tuple[str, dict] | None:
    if token.startswith("KNTIN1:"):
        kind, body = "IN", token[7:]
    elif token.startswith("KNTOUT1:"):
        kind, body = "OUT", token[8:]
    elif token.startswith("KNT1:"):
        kind, body = None, token[5:]
    else:
        return None
    try:
        raw = _fernet_for(kind).decrypt(body.encode())
        return (kind or "IN"), json.loads(raw.decode())
    except (InvalidToken, ValueError):
        return None


@router.get("/labels", dependencies=[Depends(managers)])
async def list_labels(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    rows = (await db.table("serialized_labels")
            .select("*, materials(sku_code,name,unit)")
            .eq("owner_id", oid)
            .order("created_at", desc=True).limit(100).execute()).data
    return [{**r, "label_type": r.get("label_type") or _token_label_type(r.get("encrypted_token"))} for r in rows]


@router.post("/labels/generate", status_code=201, dependencies=[Depends(managers)])
async def generate_labels(body: LabelGenerateInput, user: CurrentUser = Depends(get_current_user),
                          db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    await check_and_consume_trial(db, oid)
    tz = ZoneInfo(get_settings().TIMEZONE)
    if user.labels_daily_limit is not None:
        today_start = datetime.now(tz).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc).isoformat()
        todays = (await db.table("serialized_labels").select("id").eq("owner_id", oid).gte("created_at", today_start).execute()).data
        if len(todays) + body.batch_count > user.labels_daily_limit:
            raise HTTPException(403, f"Daily label limit ({user.labels_daily_limit}/day) reached for your plan. Upgrade to generate more labels.")
    m_res = await db.table("materials").select("*").eq("id", str(body.material_id)).eq("owner_id", oid).limit(1).execute()
    if not m_res.data:
        raise HTTPException(404, "Material not found")
    mat = m_res.data[0]
    day = datetime.now(tz).strftime("%y%m%d")

    ltype = "OUT" if body.label_type == "OUT" else "IN"
    rows = []
    for _ in range(body.batch_count):
        sn = f"SN-{ltype}-{day}-{uuid4().hex[:6].upper()}"
        payload = {
            "sn": sn,
            "mid": mat["id"],
            "lt": ltype,
            "sku": mat["sku_code"],
            "name": mat["name"],
            "hsn": body.hsn_code or mat.get("hsn_code") or "",
            "price": float(body.unit_price) if body.unit_price is not None else float(mat.get("selling_price") or mat.get("mrp") or 0),
            "qty": float(body.quantity),
            "unit": mat["unit"],
            "from": body.sender_name or "",
            "to": body.receiver_name or "",
            "dest": body.destination or "",
            "notes": body.notes or "",
        }
        rows.append({
            "serial_no": sn,
            "owner_id": oid,
            "material_id": mat["id"],
            "label_type": ltype,
            "quantity": float(body.quantity),
            "hsn_code": payload["hsn"] or None,
            "unit_price": payload["price"],
            "sender_name": body.sender_name,
            "receiver_name": body.receiver_name,
            "destination": body.destination,
            "notes": body.notes,
            "encrypted_token": _encrypt_payload({"sn": sn, "mid": mat["id"], "lt": ltype}, ltype),
            "created_by": str(user.id),
        })

    try:
        created = (await db.table("serialized_labels").insert(rows).execute()).data
    except APIError as e:
        # Fallback if 016_label_type_in_out.sql hasn't been applied yet
        if "label_type" in str(e):
            stripped = [{k: v for k, v in r.items() if k != "label_type"} for r in rows]
            created = (await db.table("serialized_labels").insert(stripped).execute()).data
        else:
            raise
    return [{**c, "label_type": ltype, "materials": {"sku_code": mat["sku_code"], "name": mat["name"], "unit": mat["unit"]}} for c in created]


@router.post("/decode")
async def decode_scan(body: DecodeInput, user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    code = body.code.strip()
    oid = owner_scope_id(user)

    if code.upper().startswith("LOC:"):
        shelf_code = code[4:].strip()
        s_res = await db.table("warehouse_shelves").select("*, warehouses(name)").eq("owner_id", oid).eq("shelf_code", shelf_code).limit(1).execute()
        if not s_res.data:
            raise HTTPException(404, f"Shelf '{shelf_code}' not found")
        return {"kind": "shelf", "shelf": s_res.data[0]}

    dec_res = _decrypt_token(code)
    if dec_res:
        label_type, dec = dec_res
        if body.expected_type and label_type != body.expected_type:
            raise HTTPException(
                403,
                f"Encrypted Stock {label_type} label cannot be scanned with Stock {body.expected_type} scanner.",
            )
        sn = dec.get("sn", "")
        lbl = (await db.table("serialized_labels")
               .select("*, materials(sku_code,name,unit,hsn_code,mrp,selling_price)")
               .eq("owner_id", oid).eq("serial_no", sn).limit(1).execute()).data
        box = (await db.table("stock_boxes")
               .select("id,status,gate_action,quantity,damaged_qty,gate_remarks,inspection_remarks,warehouse_id,shelf_id,warehouse_shelves(shelf_code,zone,rack)")
               .eq("serial_no", sn).limit(1).execute()).data
        if body.expected_type == "OUT" and body.stage == "gate" and user.features.get("feat_supervisor_inspection", True):
            if not box:
                raise HTTPException(403, "Rejected: Material has not been picked/scanned from a warehouse shelf yet.")
            st = box[0]["status"]
            if st == "OUT_PENDING_INSPECTION":
                raise HTTPException(403, "Rejected: Waiting for Supervisor inspection approval before Gate OUT.")
            if st == "REJECTED":
                raise HTTPException(403, "Rejected by Supervisor — cannot leave warehouse.")
            if st == "OUT_DISPATCHED":
                raise HTTPException(409, "Already dispatched from Gate.")
            if st != "OUT_APPROVED":
                raise HTTPException(403, f"Rejected: Box status is {st}, not approved for Gate OUT.")
        if lbl:
            l = lbl[0]
            m = l["materials"]
            payload = {
                "sn": l["serial_no"], "mid": l["material_id"], "lt": label_type, "sku": m["sku_code"], "name": m["name"],
                "hsn": l.get("hsn_code") or m.get("hsn_code") or "",
                "price": l.get("unit_price") or m.get("selling_price") or m.get("mrp") or 0,
                "qty": l["quantity"], "unit": m["unit"], "from": l.get("sender_name") or "",
                "to": l.get("receiver_name") or "", "dest": l.get("destination") or "", "notes": l.get("notes") or "",
            }
        else:
            payload = dec
        return {"kind": "box", "encrypted": True, "label_type": label_type, "payload": payload, "box": box[0] if box else None}

    lbl = (await db.table("serialized_labels").select("*, materials(sku_code,name,unit,hsn_code,mrp,selling_price)").eq("owner_id", oid).eq("serial_no", code).limit(1).execute()).data
    if lbl:
        l = lbl[0]
        label_type = l.get("label_type") or _token_label_type(l.get("encrypted_token"))
        if body.expected_type and label_type != body.expected_type:
            raise HTTPException(
                403,
                f"Encrypted Stock {label_type} label cannot be scanned with Stock {body.expected_type} scanner.",
            )
        m = l["materials"]
        box = (await db.table("stock_boxes")
               .select("id,status,gate_action,quantity,damaged_qty,gate_remarks,inspection_remarks,warehouse_id,shelf_id,warehouse_shelves(shelf_code,zone,rack)")
               .eq("serial_no", code).limit(1).execute()).data
        if body.expected_type == "OUT" and body.stage == "gate" and user.features.get("feat_supervisor_inspection", True):
            if not box:
                raise HTTPException(403, "Rejected: Material has not been picked/scanned from a warehouse shelf yet.")
            st = box[0]["status"]
            if st == "OUT_PENDING_INSPECTION":
                raise HTTPException(403, "Rejected: Waiting for Supervisor inspection approval before Gate OUT.")
            if st == "REJECTED":
                raise HTTPException(403, "Rejected by Supervisor — cannot leave warehouse.")
            if st == "OUT_DISPATCHED":
                raise HTTPException(409, "Already dispatched from Gate.")
            if st != "OUT_APPROVED":
                raise HTTPException(403, f"Rejected: Box status is {st}, not approved for Gate OUT.")
        return {
            "kind": "box",
            "encrypted": False,
            "label_type": label_type,
            "payload": {
                "sn": l["serial_no"], "mid": l["material_id"], "lt": label_type, "sku": m["sku_code"], "name": m["name"],
                "hsn": l.get("hsn_code") or m.get("hsn_code") or "", "price": l.get("unit_price") or m.get("selling_price") or m.get("mrp") or 0,
                "qty": l["quantity"], "unit": m["unit"], "from": l.get("sender_name") or "",
                "to": l.get("receiver_name") or "", "dest": l.get("destination") or "", "notes": l.get("notes") or "",
            },
            "box": box[0] if box else None,
        }

    raise HTTPException(404, "Encrypted or unrecognized barcode — cannot be scanned here")


@router.get("/shelves")
async def list_shelves(warehouse_id: UUID | None = None, user: CurrentUser = Depends(get_current_user),
                       db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    wh = scoped_warehouse(user, warehouse_id)
    q = db.table("warehouse_shelves").select("*, warehouses(name)").eq("owner_id", oid).order("shelf_code")
    if wh:
        q = q.eq("warehouse_id", str(wh))
    return (await q.execute()).data


@router.post("/shelves", status_code=201, dependencies=[Depends(managers)])
async def create_shelf(body: ShelfCreate, user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    oid = owner_scope_id(user)
    payload = body.model_dump(mode="json") | {"owner_id": oid, "shelf_code": body.shelf_code.upper()}
    try:
        return (await db.table("warehouse_shelves").insert(payload).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, "Shelf code already exists in this warehouse")
        raise


async def _picked_out_by_shelf_mat(db: AsyncClient, wh_ids: list[str], material_id: str | None = None) -> dict[tuple[str, str], float]:
    q = (db.table("stock_boxes")
         .select("shelf_id,material_id,quantity")
         .in_("warehouse_id", wh_ids)
         .eq("gate_action", "OUT")
         .in_("status", ["OUT_PENDING_INSPECTION", "OUT_APPROVED", "OUT_DISPATCHED"]))
    if material_id:
        q = q.eq("material_id", material_id)
    out_rows = (await q.execute()).data
    totals: dict[tuple[str, str], float] = {}
    for r in out_rows:
        sid, mid = r.get("shelf_id"), r.get("material_id")
        if sid and mid:
            totals[(sid, mid)] = round(totals.get((sid, mid), 0.0) + float(r.get("quantity") or 0), 2)
    return totals


@router.get("/shelf-locations", dependencies=[Depends(supervisor_tier)])
async def shelf_locations_for_material(material_id: UUID, warehouse_id: UUID | None = None,
                                       user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    """Prior shelf history for a SKU/HSN so Level 1 knows which shelf to pick from."""
    wh = scoped_warehouse(user, warehouse_id)
    wh_ids = [str(wh)] if wh else await owner_warehouse_ids(db, user)
    if not wh_ids:
        return []
    rows = (await db.table("stock_boxes")
            .select("shelf_id,quantity,warehouse_shelves(id,shelf_code,zone,rack),warehouses(name)")
            .eq("material_id", str(material_id))
            .in_("warehouse_id", wh_ids)
            .eq("status", "SHELVED")
            .order("putaway_at", desc=True).limit(100).execute()).data
    picked = await _picked_out_by_shelf_mat(db, wh_ids, str(material_id))
    grouped: dict[str, dict] = {}
    for r in rows:
        sh = r.get("warehouse_shelves")
        if not sh:
            continue
        sid = sh["id"]
        if sid not in grouped:
            grouped[sid] = {
                "shelf_id": sid,
                "shelf_code": sh["shelf_code"],
                "zone": sh.get("zone"),
                "rack": sh.get("rack"),
                "warehouse_name": r["warehouses"]["name"] if r.get("warehouses") else "",
                "shelved_qty": 0.0,
            }
        grouped[sid]["shelved_qty"] += float(r.get("quantity") or 0)
    result = []
    for sid, item in grouped.items():
        rem = round(item["shelved_qty"] - picked.get((sid, str(material_id)), 0.0), 2)
        if rem > 0:
            item["shelved_qty"] = rem
            result.append(item)
    return result


@router.post("/out-pick", status_code=201, dependencies=[Depends(supervisor_tier)])
async def out_pick(body: OutPickInput, user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    """Stage 1 of Stock OUT: Level 1 worker picks from shelf (scans KNTOUT1 box + LOC shelf) -> sends to Supervisor."""
    scoped_warehouse(user, body.warehouse_id)
    oid = owner_scope_id(user)
    await check_and_consume_trial(db, oid)
    sn = body.serial_no.strip()
    lbl = (await db.table("serialized_labels").select("encrypted_token,label_type")
           .eq("owner_id", oid).eq("serial_no", sn).limit(1).execute()).data
    if lbl:
        ltype = lbl[0].get("label_type") or _token_label_type(lbl[0].get("encrypted_token"))
        if ltype != "OUT":
            raise HTTPException(403, f"Stock {ltype} label cannot be used for Stock OUT shelf pick.")

    sc = body.shelf_code.strip()
    if sc.upper().startswith("LOC:"):
        sc = sc[4:].strip()
    sc = sc.upper()
    s_res = (await db.table("warehouse_shelves").select("id,shelf_code")
             .eq("warehouse_id", str(body.warehouse_id)).eq("shelf_code", sc).limit(1).execute()).data
    if not s_res:
        raise HTTPException(404, f"Shelf '{sc}' not found in this warehouse")

    now_iso = datetime.now(timezone.utc).isoformat()
    row = {
        "serial_no": sn,
        "owner_id": oid,
        "warehouse_id": str(body.warehouse_id),
        "material_id": str(body.material_id),
        "quantity": float(body.quantity),
        "damaged_qty": 0,
        "gate_action": "OUT",
        "status": "OUT_PENDING_INSPECTION",
        "shelf_id": s_res[0]["id"],
        "gate_remarks": body.remarks or f"Picked from shelf {sc}",
        "gate_by": str(user.id),
        "picked_by": str(user.id),
        "picked_at": now_iso,
    }
    try:
        return (await db.table("stock_boxes").insert(row).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, f"Serial '{sn}' already picked or recorded")
        if "picked_by" in str(e) or "picked_at" in str(e):
            fallback = {k: v for k, v in row.items() if k not in ("picked_by", "picked_at")}
            return (await db.table("stock_boxes").insert(fallback).execute()).data[0]
        raise


@router.post("/gate-entry", status_code=201)
async def gate_entry(body: GateEntryInput, user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    scoped_warehouse(user, body.warehouse_id)
    oid = owner_scope_id(user)
    await check_and_consume_trial(db, oid)
    sn = body.serial_no.strip()
    if body.gate_action in ("IN", "OUT"):
        lbl = (await db.table("serialized_labels").select("encrypted_token,label_type")
               .eq("owner_id", oid).eq("serial_no", sn).limit(1).execute()).data
        if lbl:
            ltype = lbl[0].get("label_type") or _token_label_type(lbl[0].get("encrypted_token"))
            if ltype != body.gate_action:
                raise HTTPException(403, f"Stock {ltype} label cannot be submitted as Stock {body.gate_action}.")

    if not user.features.get("feat_supervisor_inspection", True):
        # Tier 1 Direct Gate Mode: no Supervisor inspection required — post IN/OUT directly to stock_ledger
        if body.gate_action in ("IN", "OUT"):
            await db.table("stock_ledger").insert({
                "warehouse_id": str(body.warehouse_id),
                "material_id": str(body.material_id),
                "txn_type": body.gate_action,
                "quantity": float(body.quantity),
                "challan_no": sn,
                "remarks": body.remarks or f"Tier 1 Direct Gate {body.gate_action} ({sn})",
                "created_by": str(user.id),
            }).execute()
        row = {
            "serial_no": sn,
            "owner_id": oid,
            "warehouse_id": str(body.warehouse_id),
            "material_id": str(body.material_id),
            "quantity": float(body.quantity),
            "damaged_qty": float(body.damaged_qty),
            "gate_action": body.gate_action,
            "status": "DAMAGED" if body.gate_action == "DAMAGE" else "INSPECTED_APPROVED",
            "gate_remarks": body.remarks,
            "gate_by": str(user.id),
        }
    elif body.gate_action == "OUT":
        existing = (await db.table("stock_boxes").select("*").eq("owner_id", oid).eq("serial_no", sn).limit(1).execute()).data
        if not existing:
            raise HTTPException(403, "Rejected: Material must be picked from a shelf and approved by Supervisor before Gate OUT.")
        box = existing[0]
        if box["status"] == "OUT_PENDING_INSPECTION":
            raise HTTPException(403, "Rejected: Waiting for Supervisor inspection approval before Gate OUT.")
        if box["status"] == "REJECTED":
            raise HTTPException(403, "Rejected by Supervisor — cannot leave warehouse.")
        if box["status"] == "OUT_DISPATCHED":
            raise HTTPException(409, "Already dispatched from Gate.")
        if box["status"] != "OUT_APPROVED":
            raise HTTPException(403, f"Rejected: Box status is {box['status']}, not approved for Gate OUT.")

        await db.table("stock_ledger").insert({
            "warehouse_id": str(body.warehouse_id),
            "material_id": str(body.material_id),
            "txn_type": "OUT",
            "quantity": float(body.quantity),
            "challan_no": sn,
            "remarks": body.remarks or f"Gate Stock OUT ({sn})",
            "created_by": str(user.id),
        }).execute()
        return (await db.table("stock_boxes").update({
            "status": "OUT_DISPATCHED",
            "gate_by": str(user.id),
            "gate_at": datetime.now(timezone.utc).isoformat(),
            "gate_remarks": body.remarks or box.get("gate_remarks"),
        }).eq("id", box["id"]).execute()).data[0]
    else:
        status = "DAMAGED" if body.gate_action == "DAMAGE" else "PENDING_INSPECTION"
        row = {
            "serial_no": sn,
            "owner_id": oid,
            "warehouse_id": str(body.warehouse_id),
            "material_id": str(body.material_id),
            "quantity": float(body.quantity),
            "damaged_qty": float(body.damaged_qty),
            "gate_action": body.gate_action,
            "status": status,
            "gate_remarks": body.remarks,
            "gate_by": str(user.id),
        }
    try:
        return (await db.table("stock_boxes").insert(row).execute()).data[0]
    except APIError as e:
        if e.code == "23505":
            raise HTTPException(409, f"Serial '{body.serial_no}' already recorded at gate")
        raise


@router.get("/gate-mine")
async def gate_mine(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    uid = str(user.id)
    return (await db.table("stock_boxes")
            .select("*, materials(sku_code,name,unit), warehouses(name)")
            .or_(f"gate_by.eq.{uid},putaway_by.eq.{uid}")
            .order("gate_at", desc=True).limit(50).execute()).data


async def _attach_label_details(db: AsyncClient, rows: list[dict]) -> list[dict]:
    sns = [r["serial_no"] for r in rows if r.get("serial_no")]
    if not sns:
        return rows
    lbls = (await db.table("serialized_labels")
            .select("serial_no,hsn_code,unit_price,sender_name,receiver_name,destination,notes,created_at")
            .in_("serial_no", sns).execute()).data
    lmap = {l["serial_no"]: l for l in lbls}
    return [{**r, "label_info": lmap.get(r.get("serial_no"))} for r in rows]


@router.get("/pending-inspection", dependencies=[Depends(supervisors_plus), Depends(supervisor_tier)])
async def pending_inspection(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    wh_ids = [str(user.warehouse_id)] if user.role != "owner" and user.warehouse_id else await owner_warehouse_ids(db, user)
    if not wh_ids:
        return []
    rows = (await db.table("stock_boxes")
            .select("*, materials(sku_code,name,unit,hsn_code,barcode,brand,mrp,selling_price,cost_price,gst_rate), warehouses(name), warehouse_shelves(shelf_code,zone,rack), gate_user:profiles!stock_boxes_gate_by_fkey(full_name,employee_code)")
            .in_("warehouse_id", wh_ids)
            .in_("status", ["PENDING_INSPECTION", "DAMAGED", "OUT_PENDING_INSPECTION"])
            .order("gate_at", desc=True).limit(100).execute()).data
    return await _attach_label_details(db, rows)


@router.post("/inspect/{box_id}", dependencies=[Depends(supervisors_plus), Depends(supervisor_tier)])
async def inspect_box(box_id: UUID, body: InspectBoxInput, user: CurrentUser = Depends(get_current_user),
                      db: AsyncClient = Depends(get_db)):
    res = await db.table("stock_boxes").select("*").eq("id", str(box_id)).limit(1).execute()
    if not res.data:
        raise HTTPException(404, "Box entry not found")
    box = res.data[0]
    if box["status"] not in ("PENDING_INSPECTION", "DAMAGED", "OUT_PENDING_INSPECTION"):
        raise HTTPException(400, f"Box already {box['status']}")

    if box["status"] == "OUT_PENDING_INSPECTION" or box["gate_action"] == "OUT":
        # Stock OUT approval: do NOT post stock_ledger yet; Gate final scan posts OUT & dispatches
        new_status = "OUT_APPROVED" if body.action == "APPROVE" else ("DAMAGED" if body.action == "DAMAGE" else "REJECTED")
    elif body.action == "APPROVE":
        # Post IN to main warehouse stock_ledger only after Supervisor approval!
        await db.table("stock_ledger").insert({
            "warehouse_id": box["warehouse_id"],
            "material_id": box["material_id"],
            "txn_type": "IN",
            "quantity": float(box["quantity"]),
            "challan_no": box["serial_no"],
            "remarks": body.remarks or f"Inspected & approved ({box['serial_no']})",
            "created_by": str(user.id),
        }).execute()
        new_status = "INSPECTED_APPROVED"
    elif body.action == "DAMAGE":
        new_status = "DAMAGED"
    else:
        new_status = "REJECTED"

    return (await db.table("stock_boxes").update({
        "status": new_status,
        "inspected_by": str(user.id),
        "inspected_at": datetime.now(timezone.utc).isoformat(),
        "inspection_remarks": body.remarks,
    }).eq("id", str(box_id)).execute()).data[0]


@router.get("/ready-for-putaway", dependencies=[Depends(supervisor_tier)])
async def ready_for_putaway(user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    wh_ids = [str(user.warehouse_id)] if user.role != "owner" and user.warehouse_id else await owner_warehouse_ids(db, user)
    if not wh_ids:
        return []
    return (await db.table("stock_boxes")
            .select("id,serial_no,warehouse_id,material_id,quantity,status,materials(sku_code,name,unit),warehouses(name)")
            .in_("warehouse_id", wh_ids)
            .eq("status", "INSPECTED_APPROVED")
            .order("inspected_at", desc=True).limit(50).execute()).data


@router.post("/putaway", dependencies=[Depends(supervisor_tier)])
async def putaway_box(body: PutawayInput, user: CurrentUser = Depends(get_current_user), db: AsyncClient = Depends(get_db)):
    sn = body.serial_no.strip()
    sc = body.shelf_code.strip()
    if sc.upper().startswith("LOC:"):
        sc = sc[4:].strip()
    sc = sc.upper()

    box_res = await db.table("stock_boxes").select("*").eq("serial_no", sn).limit(1).execute()
    if not box_res.data:
        raise HTTPException(404, f"Box '{sn}' not found")
    box = box_res.data[0]
    if box["status"] != "INSPECTED_APPROVED":
        raise HTTPException(400, f"Box must be INSPECTED_APPROVED before shelf put-away (current: {box['status']})")

    shelf_res = await db.table("warehouse_shelves").select("*").eq("warehouse_id", box["warehouse_id"]).eq("shelf_code", sc).limit(1).execute()
    if not shelf_res.data:
        raise HTTPException(404, f"Shelf '{sc}' not found in this warehouse")
    shelf = shelf_res.data[0]

    return (await db.table("stock_boxes").update({
        "shelf_id": shelf["id"],
        "status": "SHELVED",
        "putaway_by": str(user.id),
        "putaway_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", box["id"]).execute()).data[0]


@router.get("/shelf-stock", dependencies=[Depends(supervisors_plus), Depends(supervisor_tier)])
async def shelf_stock(warehouse_id: UUID | None = None, user: CurrentUser = Depends(get_current_user),
                      db: AsyncClient = Depends(get_db)):
    """Visible ONLY to Level 2 (Supervisor) and above."""
    wh = scoped_warehouse(user, warehouse_id)
    wh_ids = [str(wh)] if wh else await owner_warehouse_ids(db, user)
    if not wh_ids:
        return []
    rows = (await db.table("stock_boxes")
            .select("*, materials(sku_code,name,unit,hsn_code,barcode,brand,mrp,selling_price,cost_price,gst_rate), warehouses(name), "
                    "warehouse_shelves(shelf_code,zone,rack), "
                    "putaway_user:profiles!stock_boxes_putaway_by_fkey(full_name,employee_code)")
            .in_("warehouse_id", wh_ids)
            .eq("status", "SHELVED")
            .order("putaway_at", desc=True).limit(100).execute()).data
    picked = await _picked_out_by_shelf_mat(db, wh_ids)
    out = []
    for r in rows:
        sid, mid = r.get("shelf_id"), r.get("material_id")
        qty_val = float(r.get("quantity") or 0)
        if sid and mid and picked.get((sid, mid), 0.0) > 0:
            deduct = min(qty_val, picked[(sid, mid)])
            qty_val = round(qty_val - deduct, 2)
            picked[(sid, mid)] = round(picked[(sid, mid)] - deduct, 2)
        if qty_val > 0:
            out.append({**r, "quantity": qty_val})
    return await _attach_label_details(db, out)
