from uuid import UUID

from fastapi import APIRouter, Depends
from postgrest.exceptions import APIError
from supabase import AsyncClient

from ...core import store_utils as svc
from ...core.database import get_db
from ...core.security import CurrentUser, get_current_user, owner_warehouse_ids, scoped_warehouse
from ...schemas.wms import LedgerFilter, StockResponse, StockTxnCreate

router = APIRouter(prefix="/api/stock", tags=["store-inventory"])


@router.post("/transaction", status_code=201)
async def transaction(body: StockTxnCreate, user: CurrentUser = Depends(get_current_user),
                      db: AsyncClient = Depends(get_db)):
    return await svc.post_transaction(db, user, body)


@router.get("/current", response_model=list[StockResponse])
async def current(warehouse_id: UUID | None = None, user: CurrentUser = Depends(get_current_user),
                  db: AsyncClient = Depends(get_db)):
    wh = scoped_warehouse(user, warehouse_id)
    wh_ids = None if wh else await owner_warehouse_ids(db, user)
    return await svc.current_stock(db, wh, wh_ids=wh_ids, role=user.role)


@router.get("/ledger")
async def ledger(f: LedgerFilter = Depends(), user: CurrentUser = Depends(get_current_user),
                 db: AsyncClient = Depends(get_db)):
    start = (f.page - 1) * f.page_size
    wh_ids = None if f.warehouse_id or user.role not in ("owner", "admin") else await owner_warehouse_ids(db, user)
    try:
        res = await (svc.ledger_query(db, user, f, count=True, wh_ids=wh_ids)
                     .order("created_at", desc=True).order("id")
                     .range(start, start + f.page_size - 1).execute())
    except APIError as e:
        if e.code != "PGRST103":
            raise
        return {"items": [], "total": 0, "page": f.page, "page_size": f.page_size}
    return {"items": res.data, "total": res.count or 0, "page": f.page, "page_size": f.page_size}
