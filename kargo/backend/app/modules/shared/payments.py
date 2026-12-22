import asyncio
import base64
import hashlib
import hmac
import json
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core.config import get_settings
from ...core.database import get_db
from ...core.plans import resolve_plan
from ...core.security import CurrentUser, require_roles
from ...schemas.wms import PaymentOrderCreateInput, PaymentVerifyInput

router = APIRouter(prefix="/api/payments", tags=["payments"])
owners = require_roles(["owner"])


def _create_razorpay_order(key_id: str, key_secret: str, amount_paise: int, receipt: str) -> dict:
    auth = base64.b64encode(f"{key_id}:{key_secret}".encode()).decode()
    req = urllib.request.Request(
        "https://api.razorpay.com/v1/orders",
        data=json.dumps({"amount": amount_paise, "currency": "INR", "receipt": receipt}).encode(),
        headers={"Authorization": f"Basic {auth}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode())


@router.post("/create-order", status_code=201)
async def create_payment_order(body: PaymentOrderCreateInput,
                               user: CurrentUser = Depends(owners),
                               db: AsyncClient = Depends(get_db)):
    oid = str(user.owner_id or user.id)
    plan = resolve_plan(body.tier)
    amount_inr = plan["price_annual"] if body.billing_cycle == "annual" else plan["price_monthly"]
    amount_paise = int(amount_inr) * 100
    receipt = f"kargo_{oid[:8]}_{uuid4().hex[:8]}"

    s = get_settings()
    if s.RAZORPAY_KEY_ID and s.RAZORPAY_KEY_SECRET:
        try:
            rzp = await asyncio.to_thread(
                _create_razorpay_order, s.RAZORPAY_KEY_ID, s.RAZORPAY_KEY_SECRET, amount_paise, receipt
            )
            order_id = rzp["id"]
            mode = "razorpay"
        except Exception as e:
            raise HTTPException(502, f"Payment gateway error: {e}")
    else:
        order_id = f"test_order_{uuid4().hex[:14]}"
        mode = "test"

    try:
        await db.table("payment_orders").insert({
            "owner_id": oid,
            "tier": body.tier,
            "billing_cycle": body.billing_cycle,
            "amount_paise": amount_paise,
            "currency": "INR",
            "provider": "razorpay" if mode == "razorpay" else "test_sandbox",
            "provider_order_id": order_id,
            "status": "created",
        }).execute()
    except APIError as e:
        raise HTTPException(400, f"Could not save payment order: {e.message}")

    return {
        "mode": mode,
        "key_id": s.RAZORPAY_KEY_ID if mode == "razorpay" else "rzp_test_sandbox",
        "order_id": order_id,
        "amount": amount_paise,
        "amount_inr": amount_inr,
        "currency": "INR",
        "tier": body.tier,
        "tier_name": plan["name"],
        "billing_cycle": body.billing_cycle,
    }


@router.post("/verify")
async def verify_payment(body: PaymentVerifyInput,
                         user: CurrentUser = Depends(owners),
                         db: AsyncClient = Depends(get_db)):
    oid = str(user.owner_id or user.id)
    res = (await db.table("payment_orders")
           .select("*")
           .eq("provider_order_id", body.order_id)
           .eq("owner_id", oid)
           .limit(1).execute()).data
    if not res:
        raise HTTPException(404, "Payment order not found")
    order = res[0]
    if order["status"] == "paid":
        return {"message": "Already verified", "tier": order["tier"]}

    s = get_settings()
    if order["provider"] == "razorpay":
        if not (body.payment_id and body.signature and s.RAZORPAY_KEY_SECRET):
            raise HTTPException(400, "Missing Razorpay payment signature")
        expected = hmac.new(
            s.RAZORPAY_KEY_SECRET.encode(),
            f"{body.order_id}|{body.payment_id}".encode(),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, body.signature):
            await db.table("payment_orders").update({"status": "failed"}).eq("id", order["id"]).execute()
            raise HTTPException(400, "Invalid payment signature")
        pay_id = body.payment_id
    else:
        pay_id = body.payment_id or f"test_pay_{uuid4().hex[:12]}"

    now = datetime.now(timezone.utc)
    days = 365 if order["billing_cycle"] == "annual" else 30
    period_end = (now + timedelta(days=days)).isoformat()
    plan = resolve_plan(order["tier"])

    await db.table("payment_orders").update({
        "status": "paid",
        "provider_payment_id": pay_id,
        "paid_at": now.isoformat(),
    }).eq("id", order["id"]).execute()

    await db.table("owner_subscriptions").upsert({
        "owner_id": oid,
        "tier": plan["tier"],
        "status": "active",
        "seat_limit": plan["seat_limit"],
        "warehouse_limit": plan["warehouse_limit"],
        "labels_daily_limit": plan["labels_daily_limit"],
        "trial_uses_used": 0,
        "trial_uses_limit": None,
        "current_period_end": period_end,
        "updated_at": now.isoformat(),
    }).execute()

    return {
        "message": f"Payment successful! Activated {plan['name']}.",
        "tier": plan["tier"],
        "current_period_end": period_end,
    }


@router.get("/history")
async def payment_history(user: CurrentUser = Depends(owners), db: AsyncClient = Depends(get_db)):
    oid = str(user.owner_id or user.id)
    return (await db.table("payment_orders")
            .select("*")
            .eq("owner_id", oid)
            .order("created_at", desc=True).limit(20).execute()).data
