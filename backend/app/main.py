from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .core.config import get_settings
from .modules.shared import auth, categories, hrms, materials, reports
from .modules.store import pos
from .modules.warehouse import inward, stock, transfers

app = FastAPI(title="KNIGHT API")
app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_list,
                   allow_methods=["*"], allow_headers=["Authorization", "Content-Type"])

# Module B: add its routers to this tuple
for module in (auth, categories, hrms, inward, materials, pos, stock, reports, transfers):
    app.include_router(module.router)


@app.get("/health")
async def health():
    return {"status": "ok"}
