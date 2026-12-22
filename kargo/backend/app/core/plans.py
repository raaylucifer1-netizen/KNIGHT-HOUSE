from typing import Any
from fastapi import HTTPException
from postgrest.exceptions import APIError
from supabase import AsyncClient

PAID_TIER_ORDER = ("tier_1", "tier_2", "tier_3", "tier_4")

TIER_CONFIG: dict[str, dict[str, Any]] = {
    "free_trial": {
        "tier": "free_trial",
        "name": "Free Trial (3 Uses)",
        "price_monthly": 0,
        "price_annual": 0,
        "seat_limit": 5,
        "warehouse_limit": 1,
        "labels_daily_limit": 25,
        "trial_uses_limit": 3,
        "extra_seat_price": None,
        "allowed_roles": ["owner", "manager", "supervisor", "gate"],
        "features": {
            "feat_gate_ops": True,
            "feat_supervisor_inspection": True,
            "feat_shelf_putaway": True,
            "feat_hrms_attendance": True,
            "feat_manager_ops": True,
            "feat_hrms_swaps": True,
            "feat_hrms_payroll": True,
            "feat_enterprise_automation": False,
        },
    },
    "tier_1": {
        "tier": "tier_1",
        "name": "Micro / Starter",
        "price_monthly": 499,
        "price_annual": 4990,
        "seat_limit": 5,
        "warehouse_limit": 1,
        "labels_daily_limit": 100,
        "trial_uses_limit": None,
        "extra_seat_price": None,
        "allowed_roles": ["owner", "gate"],
        "features": {
            "feat_gate_ops": True,
            "feat_supervisor_inspection": False,
            "feat_shelf_putaway": False,
            "feat_hrms_attendance": False,
            "feat_manager_ops": False,
            "feat_hrms_swaps": False,
            "feat_hrms_payroll": False,
            "feat_enterprise_automation": False,
        },
    },
    "tier_2": {
        "tier": "tier_2",
        "name": "Growth Warehouse",
        "price_monthly": 1299,
        "price_annual": 12990,
        "seat_limit": 15,
        "warehouse_limit": 2,
        "labels_daily_limit": 500,
        "trial_uses_limit": None,
        "extra_seat_price": 79,
        "allowed_roles": ["owner", "supervisor", "gate"],
        "features": {
            "feat_gate_ops": True,
            "feat_supervisor_inspection": True,
            "feat_shelf_putaway": True,
            "feat_hrms_attendance": True,
            "feat_manager_ops": False,
            "feat_hrms_swaps": False,
            "feat_hrms_payroll": False,
            "feat_enterprise_automation": False,
        },
    },
    "tier_3": {
        "tier": "tier_3",
        "name": "Operations Pro",
        "price_monthly": 2499,
        "price_annual": 24990,
        "seat_limit": 40,
        "warehouse_limit": 5,
        "labels_daily_limit": None,
        "trial_uses_limit": None,
        "extra_seat_price": 59,
        "allowed_roles": ["owner", "manager", "supervisor", "gate"],
        "features": {
            "feat_gate_ops": True,
            "feat_supervisor_inspection": True,
            "feat_shelf_putaway": True,
            "feat_hrms_attendance": True,
            "feat_manager_ops": True,
            "feat_hrms_swaps": True,
            "feat_hrms_payroll": True,
            "feat_enterprise_automation": False,
        },
    },
    "tier_4": {
        "tier": "tier_4",
        "name": "Enterprise Suite",
        "price_monthly": 4499,
        "price_annual": 44990,
        "seat_limit": None,
        "warehouse_limit": None,
        "labels_daily_limit": None,
        "trial_uses_limit": None,
        "extra_seat_price": 0,
        "allowed_roles": ["owner", "manager", "supervisor", "gate"],
        "features": {
            "feat_gate_ops": True,
            "feat_supervisor_inspection": True,
            "feat_shelf_putaway": True,
            "feat_hrms_attendance": True,
            "feat_manager_ops": True,
            "feat_hrms_swaps": True,
            "feat_hrms_payroll": True,
            "feat_enterprise_automation": True,
        },
    },
}


def resolve_plan(tier: str | None) -> dict[str, Any]:
    return TIER_CONFIG.get(tier or "tier_4", TIER_CONFIG["tier_4"])


async def get_owner_subscription(db: AsyncClient, owner_id: str) -> dict[str, Any]:
    try:
        res = await db.table("owner_subscriptions").select("*").eq("owner_id", owner_id).limit(1).execute()
        if res.data:
            row = res.data[0]
            plan = resolve_plan(row.get("tier"))
            used = int(row.get("trial_uses_used") or 0)
            limit = row.get("trial_uses_limit") if row.get("trial_uses_limit") is not None else plan.get("trial_uses_limit")
            return {
                **plan,
                "status": row.get("status", "active"),
                "seat_limit": row.get("seat_limit") if row.get("seat_limit") is not None else plan["seat_limit"],
                "warehouse_limit": row.get("warehouse_limit") if row.get("warehouse_limit") is not None else plan["warehouse_limit"],
                "labels_daily_limit": row.get("labels_daily_limit") if row.get("labels_daily_limit") is not None else plan["labels_daily_limit"],
                "trial_uses_used": used,
                "trial_uses_limit": limit,
            }
    except APIError:
        pass
    return {**TIER_CONFIG["tier_4"], "status": "active", "trial_uses_used": 0, "trial_uses_limit": None}


async def check_and_consume_trial(db: AsyncClient, owner_id: str) -> None:
    """For free_trial accounts, enforce 3-use limit across core actions and increment usage."""
    try:
        res = await db.table("owner_subscriptions").select("tier,trial_uses_used,trial_uses_limit").eq("owner_id", owner_id).limit(1).execute()
        if not res.data:
            return
        row = res.data[0]
        if row.get("tier") != "free_trial":
            return
        used = int(row.get("trial_uses_used") or 0)
        limit = int(row.get("trial_uses_limit") or 3)
        if used >= limit:
            raise HTTPException(
                402,
                f"Free trial limit reached ({used}/{limit} uses). Please choose a subscription plan to continue.",
            )
        await db.table("owner_subscriptions").update({"trial_uses_used": used + 1}).eq("owner_id", owner_id).execute()
    except HTTPException:
        raise
    except APIError:
        pass
