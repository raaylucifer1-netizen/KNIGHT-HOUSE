from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .core.config import get_settings
from .modules.shared import auth, categories, hrms, materials, reports
from .modules.store import pos, stores
from .modules.warehouse import stock

app = FastAPI(title="KNIGHT Store API")
app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_list,
                   allow_methods=["*"], allow_headers=["Authorization", "Content-Type"])

for module in (auth, categories, hrms, materials, pos, reports, stock, stores):
    app.include_router(module.router)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "store"}
