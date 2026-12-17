from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from supabase import AsyncClient

from ..core.database import get_db
from ..core.security import CurrentUser, require_roles, scoped_warehouse
from ..schemas.wms import LedgerFilter
from ..services import wms_service as svc

router = APIRouter(prefix="/api/reports", tags=["reports"])
analysts = require_roles(["manager", "owner"])


@router.get("/dead-stock")
async def dead_stock(days: int = Query(30, ge=1, le=3650), warehouse_id: UUID | None = None,
                     user: CurrentUser = Depends(analysts), db: AsyncClient = Depends(get_db)):
    wh = scoped_warehouse(user, warehouse_id)
    res = await db.rpc("dead_stock", {"p_days": days, "p_warehouse": str(wh) if wh else None}).execute()
    return res.data


@router.get("/export-csv")
async def export_csv(f: LedgerFilter = Depends(), user: CurrentUser = Depends(analysts),
                     db: AsyncClient = Depends(get_db)):
    scoped_warehouse(user, f.warehouse_id)  # fail before streaming starts
    return StreamingResponse(
        svc.csv_stream(db, user, f), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="stock-ledger-{date.today()}.csv"'},
    )
