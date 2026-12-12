"""FACISAC-WEB FastAPI ASGI entrypoint."""

import os
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.db import init_schema
from app.routers import afp, invoices, management, rapifac_flow, sire_accounting, system, whatsapp
from app.state import RCE_JOBS, STATIC_DIR


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_schema()
    yield


app = FastAPI(title="FACISAC - Sistema Integral Contable", lifespan=lifespan)

LOCAL_DEV_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"]
allowed_origins_env = os.environ.get("ALLOWED_ORIGINS", "*").strip()
if not allowed_origins_env or allowed_origins_env == "*":
    allowed_origins = list(LOCAL_DEV_ORIGINS)
    allow_origin_regex = ".*"
else:
    allowed_origins = [o.strip() for o in allowed_origins_env.split(",") if o.strip()]
    for origin in LOCAL_DEV_ORIGINS:
        if origin not in allowed_origins:
            allowed_origins.append(origin)
    allow_origin_regex = None

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=allow_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

app.include_router(system.router)
app.include_router(invoices.router)
app.include_router(sire_accounting.router)
app.include_router(management.router)
app.include_router(afp.router)
app.include_router(rapifac_flow.router)
app.include_router(whatsapp.router)


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8000"))
    host = os.environ.get("HOST", "0.0.0.0" if os.environ.get("PORT") else "127.0.0.1")
    uvicorn.run(app, host=host, port=port)
