"""
Rooms & Per-Room Mumbai Site Photos Router.

Handles live editable room dimensions ("Rebuild Flat"), `is_verified` gate toggling,
and per-room site photo uploads (BEAM, COLUMN, OFFSET, SWITCHBOARD, WINDOW, PLUMBING).
Enforces `SELECT ... FOR UPDATE` and `HTTP 409 Conflict` on FINAL_LOCKED versions.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from database import TenantRepository, get_db
from models import (
    OptionSlotCategory,
    PhotoTag,
    Project,
    ProjectRoom,
    ProjectRoomPhoto,
    ProjectVersion,
    RateCardItem,
    SelectionAuditLog,
    SlotCategory,
    Studio,
    VersionSlotOption,
    VersionStatus,
)
from routers.deps import get_current_studio
from schemas import (
    ProjectRoomPhotoRead,
    ProjectRoomRead,
    RoomDimensionsUpdate,
    RoomFurnitureUpdate,
    RoomPlannerUpdate,
    RoomVerifyRequest,
    WallCustomizationRequest,
)
from services.pricing import get_room_wall_specs, recalculate_version_totals
from services.storage import storage_service

router = APIRouter(prefix="/api", tags=["Rooms & Site Photos"])


def _get_room_and_lock_version(
    db: Session,
    studio_id: int,
    room_id: int,
) -> tuple[ProjectRoom, ProjectVersion, Project]:
    room_repo = TenantRepository(db, studio_id, ProjectRoom)
    ver_repo = TenantRepository(db, studio_id, ProjectVersion)
    proj_repo = TenantRepository(db, studio_id, Project)

    room = room_repo.get_by_id(room_id)
    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Room {room_id} not found for this studio.",
        )

    version = ver_repo.get_by_id(room.version_id, for_update=True)
    if version is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Parent project version not found.",
        )

    if version.status == VersionStatus.FINAL_LOCKED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Version v{version.version_number} is FINAL_LOCKED and immutable. "
                "Create a paid revision clone (v2+) to make further changes."
            ),
        )

    project = proj_repo.get_by_id(version.project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    return room, version, project


@router.patch("/rooms/{room_id}/dimensions")
def update_room_dimensions(
    room_id: int,
    payload: RoomDimensionsUpdate,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Update room dimensions (Length x Width x Height + optional wardrobe/deduction sqft),
    recalculate all slot option quantities & INR+GST totals atomically, and return
    updated room + synced Budget-Delta HUD.
    """
    room, version, project = _get_room_and_lock_version(db, studio.id, room_id)
    prev_total = version.live_total
    prev_dims = {
        "length_ft": str(room.length_ft),
        "width_ft": str(room.width_ft),
        "height_ft": str(room.height_ft),
        "wardrobe_sqft": str(room.wardrobe_sqft),
        "deduction_sqft": str(room.deduction_sqft),
    }

    room.length_ft = payload.length_ft
    room.width_ft = payload.width_ft
    room.height_ft = payload.height_ft
    if payload.wardrobe_sqft is not None:
        room.wardrobe_sqft = payload.wardrobe_sqft
    if payload.deduction_sqft is not None:
        room.deduction_sqft = payload.deduction_sqft
    if payload.site_notes is not None:
        room.site_notes = payload.site_notes

    hud = recalculate_version_totals(db, studio, project, version)

    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)
    audit_repo.create(
        version_id=version.id,
        action="REBUILD_DIMS",
        previous_state={"room_id": room.id, "room_code": room.room_code, **prev_dims},
        new_state={
            "room_id": room.id,
            "room_code": room.room_code,
            "length_ft": str(room.length_ft),
            "width_ft": str(room.width_ft),
            "height_ft": str(room.height_ft),
            "wardrobe_sqft": str(room.wardrobe_sqft),
            "deduction_sqft": str(room.deduction_sqft),
        },
        delta_inr=(version.live_total - prev_total).quantize(Decimal("0.01")),
        remarks=f"Updated {room.display_name} measurements and recalculated INR totals.",
    )
    db.commit()
    db.refresh(room)

    return {
        "room": ProjectRoomRead.model_validate(room).model_dump(mode="json"),
        "hud": hud.model_dump(mode="json"),
    }


@router.patch("/rooms/{room_id}/verify")
def verify_room(
    room_id: int,
    payload: RoomVerifyRequest,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Toggle `is_verified` gate after physical Mumbai site measurement check."""
    room, version, project = _get_room_and_lock_version(db, studio.id, room_id)
    prev_verified = room.is_verified

    room.is_verified = payload.is_verified
    room.verified_at = datetime.now(timezone.utc) if payload.is_verified else None
    if payload.site_notes is not None:
        room.site_notes = payload.site_notes

    hud = recalculate_version_totals(db, studio, project, version)

    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)
    audit_repo.create(
        version_id=version.id,
        action="VERIFY_ROOM",
        previous_state={"room_id": room.id, "is_verified": prev_verified},
        new_state={"room_id": room.id, "is_verified": room.is_verified},
        delta_inr=Decimal("0.00"),
        remarks=f"Room '{room.display_name}' marked is_verified={room.is_verified}.",
    )
    db.commit()
    db.refresh(room)

    return {
        "room": ProjectRoomRead.model_validate(room).model_dump(mode="json"),
        "hud": hud.model_dump(mode="json"),
    }


@router.patch("/rooms/{room_id}/walls/{wall_id}")
def customize_single_wall(
    room_id: int,
    wall_id: str,
    payload: WallCustomizationRequest,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Customize an individual wall's material swatch and/or mounted wall decor ornament,
    or apply a wall swatch to all walls of THIS room only (`apply_to_all_room_walls=True`).
    Enforces `SELECT ... FOR UPDATE` and `HTTP 409 Conflict` when FINAL_LOCKED.
    """
    room, version, project = _get_room_and_lock_version(db, studio.id, room_id)
    opt_repo = TenantRepository(db, studio.id, VersionSlotOption)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    valid_wall_ids = {spec.wall_id for spec in get_room_wall_specs(room)}
    if not payload.apply_to_all_room_walls and wall_id != "all" and wall_id not in valid_wall_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Wall '{wall_id}' does not belong to room '{room.room_code}'.",
        )

    prev_total = version.live_total
    overrides: dict[str, Any] = {
        k: dict(v) if isinstance(v, dict) else v
        for k, v in (room.wall_overrides or {}).items()
    }

    target_opt: VersionSlotOption | None = None
    if payload.slot_option_id is not None:
        target_opt = opt_repo.get_one(
            VersionSlotOption.id == payload.slot_option_id,
            VersionSlotOption.version_id == version.id,
            VersionSlotOption.room_id == room.id,
            VersionSlotOption.slot_category == OptionSlotCategory.WALL,
        )
        if target_opt is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Wall option {payload.slot_option_id} not found for room {room.id}.",
            )

    if payload.apply_to_all_room_walls or wall_id == "all":
        if target_opt is not None:
            # Apply to ALL walls of THIS room only (never other rooms!)
            room_wall_opts = opt_repo.list_all(
                VersionSlotOption.version_id == version.id,
                VersionSlotOption.room_id == room.id,
                VersionSlotOption.slot_category == OptionSlotCategory.WALL,
            )
            for opt in room_wall_opts:
                opt.is_selected = opt.id == target_opt.id
            # Clear per-wall material overrides in this room while preserving mounted decor
            for wid in list(overrides.keys()):
                if isinstance(overrides[wid], dict):
                    overrides[wid].pop("slot_option_id", None)
                    if not overrides[wid]:
                        overrides.pop(wid, None)
    else:
        entry = dict(overrides.get(wall_id) or {})
        if target_opt is not None:
            entry["slot_option_id"] = target_opt.id
        if payload.decor is not None:
            if payload.decor.preset_id == "none":
                entry.pop("decor", None)
            else:
                entry["decor"] = payload.decor.model_dump()
        if entry:
            overrides[wall_id] = entry
        else:
            overrides.pop(wall_id, None)

    room.wall_overrides = overrides or None
    hud = recalculate_version_totals(db, studio, project, version)

    audit_repo.create(
        version_id=version.id,
        action="WALL_CUSTOMIZE",
        new_state={
            "room_id": room.id,
            "wall_id": wall_id,
            "slot_option_id": payload.slot_option_id,
            "decor": payload.decor.model_dump() if payload.decor else None,
            "apply_to_all_room_walls": payload.apply_to_all_room_walls,
        },
        delta_inr=(version.live_total - prev_total).quantize(Decimal("0.01")),
        remarks=f"Customized {room.display_name} ({wall_id}).",
    )

    db.commit()
    db.refresh(room)

    return {
        "room": ProjectRoomRead.model_validate(room).model_dump(mode="json"),
        "hud": hud.model_dump(mode="json"),
    }


@router.patch("/rooms/{room_id}/furniture")
def update_room_furniture(
    room_id: int,
    payload: RoomFurnitureUpdate,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Persist Dining Set & Accent Chair rate-card selections and floor drag coordinates (u, w)
    inside `project_rooms.wall_overrides["_furniture"]` and recalculate exact DECIMAL(12,2) totals.
    Enforces `SELECT ... FOR UPDATE` and `HTTP 409 Conflict` when FINAL_LOCKED.
    """
    room, version, project = _get_room_and_lock_version(db, studio.id, room_id)
    rc_repo = TenantRepository(db, studio.id, RateCardItem)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    for code in (payload.dining_item_code, payload.accent_item_code):
        if code:
            rc = rc_repo.get_one(
                RateCardItem.item_code == code,
                RateCardItem.slot_category == SlotCategory.FURNITURE,
            )
            if rc is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Furniture rate card item '{code}' not found for this studio.",
                )

    prev_total = version.live_total
    overrides: dict[str, Any] = {
        k: dict(v) if isinstance(v, dict) else v
        for k, v in (room.wall_overrides or {}).items()
    }
    furn = dict(overrides.get("_furniture") or {})

    if payload.dining_item_code is not None:
        furn["dining_item_code"] = payload.dining_item_code
    if payload.dining_u is not None:
        furn["dining_u"] = round(payload.dining_u, 4)
    if payload.dining_w is not None:
        furn["dining_w"] = round(payload.dining_w, 4)
    if payload.accent_item_code is not None:
        furn["accent_item_code"] = payload.accent_item_code
    if payload.accent_u is not None:
        furn["accent_u"] = round(payload.accent_u, 4)
    if payload.accent_w is not None:
        furn["accent_w"] = round(payload.accent_w, 4)

    overrides["_furniture"] = furn
    room.wall_overrides = overrides

    hud = recalculate_version_totals(db, studio, project, version)
    audit_repo.create(
        version_id=version.id,
        action="FURNITURE_UPDATE",
        new_state={"room_id": room.id, **furn},
        delta_inr=(version.live_total - prev_total).quantize(Decimal("0.01")),
        remarks=f"Updated {room.display_name} dining/accent furniture selection & placement.",
    )

    db.commit()
    db.refresh(room)

    return {
        "room": ProjectRoomRead.model_validate(room).model_dump(mode="json"),
        "hud": hud.model_dump(mode="json"),
    }


@router.patch("/rooms/{room_id}/planner")
def update_room_planner(
    room_id: int,
    payload: RoomPlannerUpdate,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Persist custom wall openings (windows/doors), modular kitchen layout/counter lengths,
    and resizable bedroom wardrobe configuration inside `project_rooms.wall_overrides["_planner"]`.
    Automatically updates `room.wardrobe_sqft` with exact `Decimal` math for wardrobe/kitchen
    resizes and recalculates exact INR + GST totals inside `SELECT ... FOR UPDATE`.
    """
    room, version, project = _get_room_and_lock_version(db, studio.id, room_id)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    prev_total = version.live_total
    overrides: dict[str, Any] = {
        k: dict(v) if isinstance(v, dict) else v
        for k, v in (room.wall_overrides or {}).items()
    }
    planner = dict(overrides.get("_planner") or {})

    if payload.openings is not None:
        valid_wall_ids = {spec.wall_id for spec in get_room_wall_specs(room)}
        cleaned_openings = []
        for op in payload.openings:
            if op.wall_id not in valid_wall_ids:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Opening wall_id '{op.wall_id}' does not belong to room '{room.room_code}'.",
                )
            item = op.model_dump(mode="json")
            if op.kind == "door":
                item["sill_ft"] = "0.00"
            cleaned_openings.append(item)
        planner["openings"] = cleaned_openings

    if payload.kitchen is not None:
        planner["kitchen"] = payload.kitchen.model_dump(mode="json")
        if room.room_code == "KITCHEN":
            total_run = payload.kitchen.counter_length_ft
            if payload.kitchen.layout in ("l_shaped", "parallel"):
                total_run = total_run + payload.kitchen.return_leg_ft
            # Standard modular elevation factor: base (2.75 ft) + wall cabinets (2.25 ft) + loft (1.50 ft)
            elev_factor = Decimal("6.50") if payload.kitchen.include_loft else Decimal("5.00")
            room.wardrobe_sqft = (total_run * elev_factor).quantize(Decimal("0.01"))

    if payload.wardrobe is not None:
        planner["wardrobe"] = payload.wardrobe.model_dump(mode="json")
        # Exact Decimal front elevation SQFT: Width * Height (plus 12% loft/carcass factor if floor-to-ceiling loft)
        base_sqft = payload.wardrobe.width_ft * payload.wardrobe.height_ft
        if payload.wardrobe.door_style == "loft_ceiling":
            base_sqft = base_sqft * Decimal("1.10")
        room.wardrobe_sqft = base_sqft.quantize(Decimal("0.01"))

    overrides["_planner"] = planner
    room.wall_overrides = overrides

    hud = recalculate_version_totals(db, studio, project, version)
    audit_repo.create(
        version_id=version.id,
        action="ROOM_PLANNER_UPDATE",
        new_state={
            "room_id": room.id,
            "wardrobe_sqft": str(room.wardrobe_sqft),
            "openings_count": len(planner.get("openings") or []),
            "has_kitchen": "kitchen" in planner,
            "has_wardrobe": "wardrobe" in planner,
        },
        delta_inr=(version.live_total - prev_total).quantize(Decimal("0.01")),
        remarks=f"Updated {room.display_name} 3D planner layout (openings/kitchen/wardrobe).",
    )

    db.commit()
    db.refresh(room)

    return {
        "room": ProjectRoomRead.model_validate(room).model_dump(mode="json"),
        "hud": hud.model_dump(mode="json"),
    }


@router.get("/rooms/{room_id}/photos", response_model=list[ProjectRoomPhotoRead])
def list_room_photos(
    room_id: int,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> list[ProjectRoomPhoto]:
    room_repo = TenantRepository(db, studio.id, ProjectRoom)
    if room_repo.get_by_id(room_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Room {room_id} not found for this studio.",
        )
    photo_repo = TenantRepository(db, studio.id, ProjectRoomPhoto)
    return list(
        photo_repo.list_all(
            ProjectRoomPhoto.room_id == room_id,
            order_by=ProjectRoomPhoto.uploaded_at.desc(),
        )
    )


@router.post(
    "/rooms/{room_id}/photos",
    response_model=ProjectRoomPhotoRead,
    status_code=status.HTTP_201_CREATED,
)
async def upload_room_photo(
    room_id: int,
    photo_file: UploadFile = File(...),
    photo_tag: PhotoTag = Form(default=PhotoTag.GENERAL),
    caption: str | None = Form(default=None),
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> ProjectRoomPhoto:
    """
    Upload a Mumbai site photo (beams, columns, offsets, switchboards, windows, plumbing)
    strictly fast: saves to local disk (`./local_storage`) and inserts into MySQL only
    (zero Gemini API calls on plain upload).
    """
    room, version, project = _get_room_and_lock_version(db, studio.id, room_id)

    image_bytes = await photo_file.read()
    if not image_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded photo file is empty.",
        )

    rel_dir = storage_service.save_room_photo_dir(studio.id, project.id, room.id)
    safe_name = storage_service.sanitize_filename(photo_file.filename, fallback="site_photo.jpg")
    import uuid

    rel_path = f"{rel_dir}/{uuid.uuid4().hex[:10]}_{safe_name}"
    saved_rel, public_url = storage_service.save_bytes(image_bytes, rel_path)

    photo_repo = TenantRepository(db, studio.id, ProjectRoomPhoto)
    photo = photo_repo.create(
        room_id=room.id,
        file_path=saved_rel,
        file_url=public_url,
        photo_tag=photo_tag,
        caption=caption,
        ai_annotations=None,
    )
    db.commit()
    db.refresh(photo)
    return photo


@router.delete("/rooms/{room_id}/photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_room_photo(
    room_id: int,
    photo_id: int,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> None:
    room, _, _ = _get_room_and_lock_version(db, studio.id, room_id)
    photo_repo = TenantRepository(db, studio.id, ProjectRoomPhoto)
    photo = photo_repo.get_one(
        ProjectRoomPhoto.id == photo_id,
        ProjectRoomPhoto.room_id == room.id,
    )
    if photo is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Photo {photo_id} not found for room {room_id}.",
        )
    photo_repo.delete(photo)
    db.commit()
