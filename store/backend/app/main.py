from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .core.config import get_settings
from .modules.shared import auth, categories, hrms, materials, reports
from .modules.store import inventory, pos, stores

app = FastAPI(title="KNIGHT Store API (Standalone)")
app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_list,
                   allow_methods=["*"], allow_headers=["Authorization", "Content-Type"])

for module in (auth, categories, hrms, inventory, materials, pos, reports, stores):
    app.include_router(module.router)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "store", "mode": "standalone"}
