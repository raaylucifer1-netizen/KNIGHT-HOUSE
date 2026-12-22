from typing import Any
from postgrest.exceptions import APIError
from supabase import AsyncClient

TIER_ORDER = ("tier_1", "tier_2", "tier_3", "tier_4")

TIER_CONFIG: dict[str, dict[str, Any]] = {
    "tier_1": {
        "tier": "tier_1",
        "name": "Micro / Starter",
        "price_monthly": 499,
        "price_annual": 4990,
        "seat_limit": 5,
        "warehouse_limit": 1,
        "labels_daily_limit": 100,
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
            return {
                **plan,
                "status": row.get("status", "active"),
                "seat_limit": row.get("seat_limit") if row.get("seat_limit") is not None else plan["seat_limit"],
                "warehouse_limit": row.get("warehouse_limit") if row.get("warehouse_limit") is not None else plan["warehouse_limit"],
                "labels_daily_limit": row.get("labels_daily_limit") if row.get("labels_daily_limit") is not None else plan["labels_daily_limit"],
            }
    except APIError:
        # Table not created yet -> default to full tier_4 so existing live accounts are uninterrupted
        pass
    return {**TIER_CONFIG["tier_4"], "status": "active"}
