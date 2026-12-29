"""
FastAPI entrypoint for Multi-Studio Interior Approval, AI Call-to-Draft & 3D Walkthrough SaaS.

Run locally on Windows 11:
    cd backend
    uvicorn main:app --reload --host 127.0.0.1 --port 8000
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncGenerator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from database import engine, settings
from routers import projects, rooms, walkthrough
from services.storage import storage_service

BACKEND_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = (BACKEND_DIR.parent / "frontend").resolve()

from pathlib import Path
from fastapi.responses import FileResponse



@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    storage_service.base_dir.mkdir(parents=True, exist_ok=True)
    # Safe additive column check so existing MySQL rows gain `wall_overrides` seamlessly
    try:
        with engine.connect() as conn:
            col = conn.execute(
                text(
                    "SELECT COUNT(*) FROM information_schema.COLUMNS "
                    "WHERE TABLE_SCHEMA = DATABASE() "
                    "AND TABLE_NAME = 'project_rooms' "
                    "AND COLUMN_NAME = 'wall_overrides'"
                )
            ).scalar()
            if not col:
                conn.execute(
                    text("ALTER TABLE project_rooms ADD COLUMN wall_overrides JSON NULL AFTER site_notes")
                )
                conn.commit()
            # Ensure rate_card_items.slot_category ENUM supports 'FURNITURE'
            enum_type = conn.execute(
                text(
                    "SELECT COLUMN_TYPE FROM information_schema.COLUMNS "
                    "WHERE TABLE_SCHEMA = DATABASE() "
                    "AND TABLE_NAME = 'rate_card_items' "
                    "AND COLUMN_NAME = 'slot_category'"
                )
            ).scalar()
            if enum_type and "'FURNITURE'" not in str(enum_type):
                conn.execute(
                    text(
                        "ALTER TABLE rate_card_items MODIFY COLUMN slot_category "
                        "ENUM('WALL', 'POP_CEILING', 'LAMINATE', 'FURNITURE', 'GENERAL') NOT NULL"
                    )
                )
                conn.commit()
    except Exception:
        pass
    yield


app = FastAPI(
    title="InteriorSaaS — Multi-Studio Interior Approval & 3D Walkthrough API",
    version="0.4.0",
    description=(
        "Local-first multi-tenant FastAPI backend with exact Decimal INR + Indian GST "
        "pricing, AI call-to-draft intake, Mumbai per-room site photos, live 3D swaps, "
        "atomic OTP FINAL_LOCKED, gapless GST invoice PDFs, and paid v2 revision clones."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)



FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"

@app.get("/logo.png")
def get_logo():
    return FileResponse(FRONTEND_DIR / "assets" / "logo.png")

@app.middleware("http")
async def no_cache_frontend_in_dev(request, call_next):
    response = await call_next(request)
    if settings.APP_ENV == "development" and (
        request.url.path == "/"
        or request.url.path.startswith("/js/")
        or request.url.path.startswith("/css/")
    ):
        response.headers["Cache-Control"] = "no-store, must-revalidate"
    return response

# Mount local disk storage (`backend/local_storage`) at /files
storage_service.base_dir.mkdir(parents=True, exist_ok=True)
app.mount(
    settings.FILES_URL_PREFIX,
    StaticFiles(directory=str(storage_service.base_dir), check_dir=False),
    name="files",
)

# Register API routers before root static mount
app.include_router(projects.router)
app.include_router(rooms.router)
app.include_router(walkthrough.router)


@app.get("/health", tags=["System"])
def health_check() -> dict[str, str]:
    """Verify FastAPI process and local MySQL 8+ connectivity."""
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "database": settings.DB_NAME,
        "storage_dir": str(storage_service.base_dir),
        "frontend_dir": str(FRONTEND_DIR),
        "files_mount": settings.FILES_URL_PREFIX,
    }


# Mount `../frontend` at `/` last so /api, /files, /docs, and /health always match first
FRONTEND_DIR.mkdir(parents=True, exist_ok=True)
app.mount(
    "/",
    StaticFiles(directory=str(FRONTEND_DIR), html=True),
    name="frontend",
)
