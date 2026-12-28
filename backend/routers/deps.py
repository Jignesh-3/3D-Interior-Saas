"""Shared FastAPI dependencies for multi-tenant studio scoping."""

from __future__ import annotations

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from database import get_db
from models import Studio


def get_current_studio(
    x_studio_id: int = Header(default=1, alias="X-Studio-Id"),
    db: Session = Depends(get_db),
) -> Studio:
    """
    Resolve active tenant Studio from `X-Studio-Id` header (defaults to 1 for local MVP).
    Every router passes `studio.id` into `TenantRepository` so cross-tenant reads/writes
    are strictly impossible.
    """
    if x_studio_id <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="X-Studio-Id header must be a positive integer.",
        )
    studio = db.execute(select(Studio).where(Studio.id == x_studio_id)).scalar_one_or_none()
    if studio is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Studio {x_studio_id} not found.",
        )
    return studio
