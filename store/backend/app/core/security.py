import asyncio
import re
import socket
from functools import lru_cache
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from supabase import AsyncClient

from .config import get_settings
from .database import get_db

bearer = HTTPBearer(auto_error=False)


TRUSTED_PROVIDERS = {
    "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
    "yahoo.com", "yahoo.in", "yahoo.co.in", "icloud.com", "me.com",
    "proton.me", "protonmail.com", "zoho.com", "zoho.in", "aol.com", "rediffmail.com",
}
BLOCKED_DOMAINS = {
    "mailinator.com", "tempmail.com", "guerrillamail.com", "yopmail.com", "10minutemail.com",
    "trashmail.com", "fakeinbox.com", "throwawaymail.com", "getnada.com", "dispostable.com",
}


def validate_real_email(email: str) -> str:
    clean = email.strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", clean):
        raise HTTPException(400, "Enter a valid email address")
    domain = clean.rsplit("@", 1)[1]
    if domain in BLOCKED_DOMAINS or domain.endswith((".local", ".test", ".example", ".invalid")):
        raise HTTPException(400, "Temporary or fake email domains are not allowed. Use your real Google, Microsoft, Yahoo, or company email.")
    if domain not in TRUSTED_PROVIDERS:
        try:
            socket.getaddrinfo(domain, None)
        except socket.gaierror:
            raise HTTPException(400, f"Email domain '{domain}' could not be verified. Use a real email provider.")
    return clean


class CurrentUser(BaseModel):
    id: UUID
    full_name: str
    role: str
    warehouse_id: UUID | None = None
    owner_id: UUID | None = None
    employee_code: str | None = None


@lru_cache
def jwks_client() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{get_settings().SUPABASE_URL.rstrip('/')}/auth/v1/.well-known/jwks.json")


def decode_token(token: str) -> dict:
    alg = jwt.get_unverified_header(token).get("alg")
    if alg == "HS256" and get_settings().SUPABASE_JWT_SECRET:
        key = get_settings().SUPABASE_JWT_SECRET
    elif alg in ("ES256", "RS256"):
        key = jwks_client().get_signing_key_from_jwt(token).key
    else:
        raise jwt.InvalidAlgorithmError("Unsupported algorithm")
    return jwt.decode(token, key, algorithms=[alg], audience="authenticated",
                      options={"require": ["exp", "sub"]})


async def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: AsyncClient = Depends(get_db),
) -> CurrentUser:
    if creds is None:
        raise HTTPException(401, "Missing bearer token")
    try:
        claims = await asyncio.to_thread(decode_token, creds.credentials)
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token")
    res = await db.table("profiles").select("*").eq("id", claims["sub"]).execute()
    if not res.data:
        raise HTTPException(403, "No profile assigned to this account")
    return CurrentUser(**res.data[0])


ROLE_PERMISSIONS: dict[str, list[str]] = {
    "owner": [
        "stores.view_all", "stores.create", "stores.edit", "stores.config", "stores.logo",
        "business_categories.manage", "staff.manage", "roles.view", "audit.view",
        "pos.bill", "pos.return", "pos.price_override", "inventory.view", "inventory.write",
        "reports.view", "hrms.self", "hrms.manage",
    ],
    "admin": [
        "stores.view_all", "stores.create", "stores.edit", "stores.config", "stores.logo",
        "business_categories.manage", "staff.manage", "roles.view", "audit.view",
        "pos.bill", "pos.return", "pos.price_override", "inventory.view", "inventory.write",
        "reports.view", "hrms.self", "hrms.manage",
    ],
    "manager": [
        "stores.view_own", "stores.edit", "stores.config", "stores.logo",
        "roles.view", "audit.view", "pos.bill", "pos.return", "pos.price_override",
        "inventory.view", "inventory.write", "reports.view", "hrms.self", "hrms.manage",
    ],
    "cashier": [
        "stores.view_own", "pos.bill", "pos.return", "inventory.view", "hrms.self",
    ],
    "inventory_staff": [
        "stores.view_own", "inventory.view", "inventory.write", "hrms.self",
    ],
    "supervisor": [
        "stores.view_own", "pos.bill", "inventory.view", "inventory.write", "hrms.self",
    ],
    "gate": [
        "stores.view_own", "inventory.view", "inventory.write", "hrms.self",
    ],
}


def is_org_admin(user: CurrentUser) -> bool:
    return user.role in ("owner", "admin")


def has_permission(user: CurrentUser, permission: str) -> bool:
    return permission in ROLE_PERMISSIONS.get(user.role, [])


def require_permission(permission: str):
    async def dependency(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if not has_permission(user, permission):
            raise HTTPException(403, f"Missing permission: {permission}")
        return user

    return dependency


def require_roles(roles: list[str]):
    async def dependency(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if user.role not in roles:
            raise HTTPException(403, "Insufficient role")
        return user

    return dependency


def scoped_warehouse(user: CurrentUser, requested: UUID | None) -> UUID | None:
    """Owners & admins may query any or all org stores; everyone else is pinned to their own."""
    if is_org_admin(user):
        return requested
    if requested and requested != user.warehouse_id:
        raise HTTPException(403, "Warehouse not assigned to you")
    return user.warehouse_id


def owner_scope_id(user: CurrentUser) -> str:
    return str(user.owner_id or user.id)


async def owner_warehouse_ids(db: AsyncClient, user: CurrentUser) -> list[str]:
    oid = owner_scope_id(user)
    rows = (await db.table("warehouses").select("id").eq("owner_id", oid).execute()).data
    return [r["id"] for r in rows]
