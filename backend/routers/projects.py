"""
Projects, Rate Card, AI Call-to-Draft Intake, Version Retrieval, and Paid Revision (v2) Router.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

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
    CloneRevisionRequest,
    ManualProjectCreate,
    ProjectRead,
    ProjectVersionDetailRead,
    RateCardItemCreate,
    RateCardItemRead,
    SelectionAuditLogRead,
    StudioRead,
    VisionRoomEstimate,
)
from services.ai_call_parser import analyze_discovery_call, analyze_room_photos
from services.pricing import match_top_template_options, recalculate_version_totals
from services.storage import storage_service

router = APIRouter(prefix="/api", tags=["Projects & Versions"])

# Default Mumbai 2BHK Street-View marker coordinates for AI-drafted rooms
DEFAULT_ROOM_MARKERS: dict[str, tuple[Decimal, Decimal]] = {
    "MAIN_DOOR": (Decimal("0.00"), Decimal("11.00")),
    "HALL": (Decimal("0.00"), Decimal("0.00")),
    "KITCHEN": (Decimal("-13.00"), Decimal("-2.00")),
    "MASTER_BEDROOM": (Decimal("14.00"), Decimal("-4.00")),
    "WASHROOM": (Decimal("14.00"), Decimal("-14.00")),
    "BEDROOM_2": (Decimal("-13.00"), Decimal("-14.00")),
    "BALCONY": (Decimal("0.00"), Decimal("-13.00")),
}


def _load_version_detail(
    db: Session, studio_id: int, version_id: int
) -> ProjectVersion:
    stmt = (
        select(ProjectVersion)
        .where(
            ProjectVersion.studio_id == studio_id,
            ProjectVersion.id == version_id,
        )
        .options(
            selectinload(ProjectVersion.project),
            selectinload(ProjectVersion.invoice),
            selectinload(ProjectVersion.rooms).selectinload(ProjectRoom.photos),
            selectinload(ProjectVersion.rooms).selectinload(ProjectRoom.slot_options),
        )
    )
    version = db.execute(stmt).scalar_one_or_none()
    if version is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Version {version_id} not found for this studio.",
        )
    return version


@router.get("/studios/current", response_model=StudioRead)
def get_studio_profile(studio: Studio = Depends(get_current_studio)) -> Studio:
    return studio


@router.get("/rate-card", response_model=list[RateCardItemRead])
def list_rate_card_items(
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> list[RateCardItem]:
    repo = TenantRepository(db, studio.id, RateCardItem)
    return list(
        repo.list_all(
            RateCardItem.is_active == True,  # noqa: E712
            order_by=(RateCardItem.slot_category.asc(), RateCardItem.unit_rate.asc()),
        )
    )


@router.post("/rate-card", response_model=RateCardItemRead, status_code=status.HTTP_201_CREATED)
def create_rate_card_item(
    payload: RateCardItemCreate,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> RateCardItem:
    repo = TenantRepository(db, studio.id, RateCardItem)
    existing = repo.get_one(RateCardItem.item_code == payload.item_code)
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Rate card item code '{payload.item_code}' already exists for this studio.",
        )
    item = repo.create(**payload.model_dump())
    db.commit()
    db.refresh(item)
    return item


@router.get("/projects", response_model=list[dict[str, Any]])
def list_projects(
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    proj_repo = TenantRepository(db, studio.id, Project)
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    projects = proj_repo.list_all(order_by=Project.created_at.desc())

    result: list[dict[str, Any]] = []
    for proj in projects:
        versions = ver_repo.list_all(
            ProjectVersion.project_id == proj.id,
            order_by=ProjectVersion.version_number.desc(),
        )
        result.append(
            {
                "project": ProjectRead.model_validate(proj).model_dump(mode="json"),
                "versions": [
                    {
                        "id": v.id,
                        "version_number": v.version_number,
                        "status": v.status.value,
                        "is_paid_revision": v.is_paid_revision,
                        "live_total": str(v.live_total),
                        "budget_delta": str(v.budget_delta),
                        "locked_at": v.locked_at.isoformat() if v.locked_at else None,
                    }
                    for v in versions
                ],
            }
        )
    return result


@router.post("/projects/manual", status_code=status.HTTP_201_CREATED)
def create_manual_project(
    payload: ManualProjectCreate,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Create a brand-new Project + v1 DRAFT + custom raw-measured rooms without
    modifying or overwriting any existing project in MySQL.
    """
    proj_repo = TenantRepository(db, studio.id, Project)
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    room_repo = TenantRepository(db, studio.id, ProjectRoom)
    opt_repo = TenantRepository(db, studio.id, VersionSlotOption)
    rc_repo = TenantRepository(db, studio.id, RateCardItem)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    project = proj_repo.create(
        title=payload.title.strip(),
        flat_type=payload.flat_type.strip(),
        site_address=payload.site_address,
        client_name=payload.client_name.strip(),
        client_gstin=payload.client_gstin,
        client_state_code=payload.client_state_code.strip(),
        target_budget=payload.target_budget,
        ai_summary=(
            f"Manual flat intake ({payload.flat_type}) created with {len(payload.rooms)} "
            f"custom-measured rooms for {payload.client_name.strip()}."
        ),
    )
    db.flush()

    version = ver_repo.create(
        project_id=project.id,
        version_number=1,
        status=VersionStatus.DRAFT,
        is_paid_revision=False,
        revision_fee=Decimal("0.00"),
    )
    db.flush()

    rate_card_items = rc_repo.list_all(RateCardItem.is_active == True)  # noqa: E712

    seen_codes: set[str] = set()
    for idx, room_in in enumerate(payload.rooms, start=1):
        code = room_in.room_code.strip().upper().replace(" ", "_")
        if code in seen_codes:
            code = f"{code}_{idx}"
        seen_codes.add(code)

        mx, mz = DEFAULT_ROOM_MARKERS.get(
            code, (Decimal(str((idx - 1) * 10)), Decimal("0.00"))
        )
        room = room_repo.create(
            version_id=version.id,
            room_code=code,
            display_name=room_in.display_name.strip(),
            length_ft=room_in.length_ft,
            width_ft=room_in.width_ft,
            height_ft=room_in.height_ft,
            wardrobe_sqft=room_in.wardrobe_sqft,
            deduction_sqft=room_in.deduction_sqft,
            is_verified=False,
            site_notes=room_in.site_notes,
            marker_x=mx,
            marker_z=mz,
            display_order=idx,
        )
        db.flush()

        for slot_cat in (
            OptionSlotCategory.WALL,
            OptionSlotCategory.POP_CEILING,
            OptionSlotCategory.LAMINATE,
        ):
            matched = match_top_template_options(
                rate_card_items=rate_card_items,
                slot_category=slot_cat,
                limit=6,
            )
            for opt_rank, (rc_item, score) in enumerate(matched):
                opt_repo.create(
                    version_id=version.id,
                    room_id=room.id,
                    rate_card_item_id=rc_item.id,
                    slot_category=slot_cat,
                    option_label=rc_item.name,
                    unit_type=rc_item.unit_type,
                    sac_hsn_code=rc_item.sac_hsn_code,
                    gst_rate_pct=rc_item.gst_rate_pct,
                    locked_rate=rc_item.unit_rate,
                    material_meta=rc_item.material_meta,
                    match_score=score,
                    is_selected=(opt_rank == 0),
                )

    db.flush()
    hud = recalculate_version_totals(db, studio, project, version)
    audit_repo.create(
        version_id=version.id,
        action="MANUAL_PROJECT_CREATE",
        new_state={"title": project.title, "room_count": len(payload.rooms)},
        delta_inr=version.live_total,
        remarks=f"Created new project '{project.title}' with custom raw dimensions.",
    )
    db.commit()

    loaded = _load_version_detail(db, studio.id, version.id)
    return {
        "version": ProjectVersionDetailRead.model_validate(loaded).model_dump(mode="json"),
        "hud": hud.model_dump(mode="json"),
    }


@router.post("/projects/from-call", status_code=status.HTTP_201_CREATED)
async def create_project_from_call(
    title: str = Form(...),
    client_name: str = Form(...),
    target_budget: Decimal = Form(default=Decimal("450000.00")),
    flat_type: str = Form(default="2BHK"),
    site_address: str | None = Form(default=None),
    client_phone: str | None = Form(default=None),
    client_email: str | None = Form(default=None),
    client_gstin: str | None = Form(default=None),
    client_state_code: str = Form(default="27"),
    call_transcript: str | None = Form(default=None),
    audio_file: UploadFile | None = File(default=None),
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    AI Call-to-Draft Intake:
    Uploads optional Hinglish/English call audio + transcript, extracts rooms via
    Gemini 4 Hydrogen (or deterministic local fallback), creates v1 DRAFT with all
    rooms strictly `is_verified = FALSE`, matches Top 6 rate-card swatches per slot,
    and calculates exact Decimal INR + GST totals.
    """
    if len(client_state_code.strip()) != 2 or not client_state_code.strip().isdigit():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="client_state_code must be a 2-digit Indian GST state code (e.g. '27').",
        )

    audio_bytes: bytes | None = None
    audio_mime: str | None = None
    if audio_file is not None:
        audio_bytes = await audio_file.read()
        audio_mime = audio_file.content_type or "audio/mp3"

    draft_payload, provider_mode = analyze_discovery_call(
        transcript=call_transcript,
        audio_bytes=audio_bytes,
        audio_mime_type=audio_mime,
        flat_type_hint=flat_type,
        target_budget=target_budget,
    )

    effective_budget = (
        draft_payload.inferred_budget_inr
        if (target_budget <= Decimal("0.00") and draft_payload.inferred_budget_inr)
        else target_budget.quantize(Decimal("0.01"))
    )

    proj_repo = TenantRepository(db, studio.id, Project)
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    room_repo = TenantRepository(db, studio.id, ProjectRoom)
    opt_repo = TenantRepository(db, studio.id, VersionSlotOption)
    rc_repo = TenantRepository(db, studio.id, RateCardItem)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    project = proj_repo.create(
        title=title.strip(),
        flat_type=draft_payload.flat_type,
        site_address=site_address,
        client_name=client_name.strip(),
        client_phone=client_phone,
        client_email=client_email,
        client_gstin=client_gstin.strip().upper() if client_gstin and client_gstin.strip() else None,
        client_state_code=client_state_code.strip(),
        target_budget=effective_budget,
        call_transcript=call_transcript,
        ai_summary=draft_payload.summary,
        ai_raw_json=draft_payload.model_dump(mode="json"),
    )
    db.flush()

    if audio_bytes and audio_file is not None:
        safe_name = storage_service.sanitize_filename(audio_file.filename, fallback="call.mp3")
        rel_dir = storage_service.save_call_audio_path(studio.id, project.id)
        rel_path, _ = storage_service.save_bytes(audio_bytes, f"{rel_dir}/{safe_name}")
        project.call_audio_path = rel_path

    version = ver_repo.create(
        project_id=project.id,
        version_number=1,
        status=VersionStatus.DRAFT,
        is_paid_revision=False,
        revision_fee=Decimal("0.00"),
    )
    db.flush()

    rate_card_items = rc_repo.list_all(RateCardItem.is_active == True)  # noqa: E712

    seen_codes: set[str] = set()
    for idx, room_draft in enumerate(draft_payload.rooms, start=1):
        code = room_draft.room_code.strip().upper().replace(" ", "_")
        if code in seen_codes:
            code = f"{code}_{idx}"
        seen_codes.add(code)

        mx, mz = DEFAULT_ROOM_MARKERS.get(
            code, (Decimal(str((idx - 1) * 10)), Decimal("0.00"))
        )
        room = room_repo.create(
            version_id=version.id,
            room_code=code,
            display_name=room_draft.display_name,
            length_ft=room_draft.length_ft,
            width_ft=room_draft.width_ft,
            height_ft=room_draft.height_ft,
            wardrobe_sqft=room_draft.wardrobe_sqft,
            deduction_sqft=room_draft.deduction_sqft,
            is_verified=False,  # Mandatory site-verification gate
            site_notes=room_draft.site_notes,
            marker_x=mx,
            marker_z=mz,
            display_order=idx,
        )
        db.flush()

        pref_map = {
            OptionSlotCategory.WALL: room_draft.wall_preference,
            OptionSlotCategory.POP_CEILING: room_draft.ceiling_preference,
            OptionSlotCategory.LAMINATE: room_draft.laminate_preference,
        }
        for slot_cat, pref_hint in pref_map.items():
            matched = match_top_template_options(
                rate_card_items=rate_card_items,
                slot_category=slot_cat,
                preference_hint=pref_hint,
                style_keywords=draft_payload.style_keywords,
                limit=6,
            )
            for opt_rank, (rc_item, score) in enumerate(matched):
                opt_repo.create(
                    version_id=version.id,
                    room_id=room.id,
                    rate_card_item_id=rc_item.id,
                    slot_category=slot_cat,
                    option_label=rc_item.name,
                    unit_type=rc_item.unit_type,
                    sac_hsn_code=rc_item.sac_hsn_code,
                    gst_rate_pct=rc_item.gst_rate_pct,
                    locked_rate=rc_item.unit_rate,
                    material_meta=rc_item.material_meta,
                    match_score=score,
                    is_selected=(opt_rank == 0),
                )

    db.flush()
    hud = recalculate_version_totals(db, studio, project, version)
    audit_repo.create(
        version_id=version.id,
        action="AI_CALL_DRAFT",
        new_state={"provider": provider_mode, "room_count": len(draft_payload.rooms)},
        delta_inr=version.live_total,
        remarks=f"AI call-to-draft generated ({provider_mode}); all rooms unverified.",
    )
    db.commit()

    loaded = _load_version_detail(db, studio.id, version.id)
    return {
        "ai_provider": provider_mode,
        "version": ProjectVersionDetailRead.model_validate(loaded).model_dump(mode="json"),
        "hud": hud.model_dump(mode="json"),
    }


def _rate_card_catalog_summary(rate_card_items: list[RateCardItem]) -> list[dict[str, Any]]:
    return [
        {
            "item_code": rc.item_code,
            "name": rc.name,
            "slot_category": rc.slot_category.value,
            "unit_type": rc.unit_type.value,
            "unit_rate": str(rc.unit_rate),
        }
        for rc in rate_card_items
        if rc.is_active
    ]


def _apply_vision_estimate_to_room(
    db: Session,
    studio_id: int,
    version_id: int,
    room: ProjectRoom,
    est: VisionRoomEstimate,
    rate_card_items: list[RateCardItem],
    provider_mode: str,
) -> None:
    """Populate or update room slot options, furniture preset, and Vision metadata."""
    opt_repo = TenantRepository(db, studio_id, VersionSlotOption)
    existing_opts = opt_repo.list_all(
        VersionSlotOption.version_id == version_id,
        VersionSlotOption.room_id == room.id,
    )
    rc_by_id = {rc.id: rc for rc in rate_card_items}

    pref_map = {
        OptionSlotCategory.WALL: est.wall_style,
        OptionSlotCategory.POP_CEILING: est.ceiling_type,
        OptionSlotCategory.LAMINATE: est.laminate_style,
    }

    if not existing_opts:
        for slot_cat, pref_hint in pref_map.items():
            matched = match_top_template_options(
                rate_card_items=rate_card_items,
                slot_category=slot_cat,
                preference_hint=pref_hint,
                limit=6,
            )
            for opt_rank, (rc_item, score) in enumerate(matched):
                opt_repo.create(
                    version_id=version_id,
                    room_id=room.id,
                    rate_card_item_id=rc_item.id,
                    slot_category=slot_cat,
                    option_label=rc_item.name,
                    unit_type=rc_item.unit_type,
                    sac_hsn_code=rc_item.sac_hsn_code,
                    gst_rate_pct=rc_item.gst_rate_pct,
                    locked_rate=rc_item.unit_rate,
                    material_meta=rc_item.material_meta,
                    match_score=score,
                    is_selected=(opt_rank == 0),
                )
    else:
        for slot_cat, pref_hint in pref_map.items():
            if not pref_hint:
                continue
            target_code = pref_hint.strip().upper()
            cat_opts = [o for o in existing_opts if o.slot_category == slot_cat]
            matched_opt = next(
                (
                    o
                    for o in cat_opts
                    if o.rate_card_item_id
                    and rc_by_id.get(o.rate_card_item_id)
                    and rc_by_id[o.rate_card_item_id].item_code.upper() == target_code
                ),
                None,
            )
            if matched_opt is not None:
                for o in cat_opts:
                    o.is_selected = o.id == matched_opt.id

    overrides: dict[str, Any] = {
        k: dict(v) if isinstance(v, dict) else v
        for k, v in (room.wall_overrides or {}).items()
    }
    overrides["_vision_meta"] = {
        "estimated": True,
        "provider": provider_mode,
        "lighting_mode": est.lighting_mode,
        "furniture_preset": est.furniture_preset,
        "missing_info_flags": list(est.missing_info_flags),
        "wall_style": est.wall_style,
        "ceiling_type": est.ceiling_type,
        "laminate_style": est.laminate_style,
    }

    if room.room_code == "HALL":
        valid_furn_codes = {
            rc.item_code
            for rc in rate_card_items
            if rc.is_active and rc.slot_category == SlotCategory.FURNITURE
        }
        furn = dict(overrides.get("_furniture") or {})
        raw_preset = (est.furniture_preset or "keep_existing").strip()
        if raw_preset.lower() in ("keep_existing", "none", "furn-dining-none"):
            furn["dining_item_code"] = "FURN-DINING-NONE"
        elif raw_preset.upper() in valid_furn_codes:
            furn["dining_item_code"] = raw_preset.upper()
        furn.setdefault("dining_u", 0.77)
        furn.setdefault("dining_w", 0.3)
        furn.setdefault("accent_item_code", "FURN-ACCENT-NONE")
        furn.setdefault("accent_u", 0.18)
        furn.setdefault("accent_w", 0.76)
        overrides["_furniture"] = furn

    room.wall_overrides = overrides


@router.post("/projects/from-photos", status_code=status.HTTP_201_CREATED)
async def create_project_from_photos(
    photos: list[UploadFile] = File(...),
    title: str = Form(default="Photo-Drafted Mumbai Flat"),
    client_name: str = Form(default="Site Walk-in Client"),
    flat_type: str = Form(default="2BHK"),
    target_budget: Decimal = Form(default=Decimal("500000.00")),
    client_state_code: str = Form(default="27"),
    room_type: str | None = Form(default=None),
    notes: str | None = Form(default=None),
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Create a brand-new Project + v1 DRAFT directly from uploaded room photographs
    via Gemini Vision (`gemini-4-hydrogen` or local deterministic fallback).
    Never overwrites existing projects, persists all uploaded photos to `./local_storage`
    and `project_room_photos`, and enforces `is_verified = False` on every AI-estimated room.
    """
    if len(client_state_code.strip()) != 2 or not client_state_code.strip().isdigit():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="client_state_code must be a 2-digit Indian GST state code (e.g. '27').",
        )

    image_items: list[dict[str, Any]] = []
    for up in photos:
        raw = await up.read()
        if not raw:
            continue
        image_items.append(
            {
                "filename": up.filename or "room_photo.jpg",
                "bytes": raw,
                "mime_type": up.content_type or "image/jpeg",
            }
        )
    if not image_items:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload at least one non-empty room image file.",
        )

    proj_repo = TenantRepository(db, studio.id, Project)
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    room_repo = TenantRepository(db, studio.id, ProjectRoom)
    photo_repo = TenantRepository(db, studio.id, ProjectRoomPhoto)
    rc_repo = TenantRepository(db, studio.id, RateCardItem)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    rate_card_items = list(rc_repo.list_all(RateCardItem.is_active == True))  # noqa: E712
    vision_payload, provider_mode = analyze_room_photos(
        images=image_items,
        notes=notes,
        room_type_override=room_type,
        available_rate_cards=_rate_card_catalog_summary(rate_card_items),
        flat_type_hint=flat_type,
        include_full_flat_defaults=True,
    )

    project = proj_repo.create(
        title=title.strip() or "Photo-Drafted Mumbai Flat",
        flat_type=vision_payload.flat_type or flat_type,
        client_name=client_name.strip() or "Site Walk-in Client",
        client_state_code=client_state_code.strip(),
        target_budget=target_budget.quantize(Decimal("0.01")),
        ai_summary=vision_payload.summary,
    )
    db.flush()

    version = ver_repo.create(
        project_id=project.id,
        version_number=1,
        status=VersionStatus.DRAFT,
        is_paid_revision=False,
        revision_fee=Decimal("0.00"),
    )
    db.flush()

    rooms_by_code: dict[str, ProjectRoom] = {}
    for idx, est in enumerate(vision_payload.rooms, start=1):
        code = est.room_type.strip().upper().replace(" ", "_")
        if code in rooms_by_code:
            continue
        mx, mz = DEFAULT_ROOM_MARKERS.get(
            code, (Decimal(str((idx - 1) * 10)), Decimal("0.00"))
        )
        room = room_repo.create(
            version_id=version.id,
            room_code=code,
            display_name=est.label.strip(),
            length_ft=est.length_ft,
            width_ft=est.width_ft,
            height_ft=est.height_ft,
            wardrobe_sqft=est.wardrobe_sqft,
            deduction_sqft=est.beam_window_deduction_sqft,
            is_verified=False,  # Hard safety gate
            site_notes=est.site_notes,
            marker_x=mx,
            marker_z=mz,
            display_order=idx,
        )
        db.flush()
        rooms_by_code[code] = room
        _apply_vision_estimate_to_room(
            db=db,
            studio_id=studio.id,
            version_id=version.id,
            room=room,
            est=est,
            rate_card_items=rate_card_items,
            provider_mode=provider_mode,
        )

    # Persist every uploaded image into ./local_storage and project_room_photos
    fallback_room = next(iter(rooms_by_code.values()))
    mapping_by_idx = {pm.photo_index: pm for pm in vision_payload.photo_mappings}
    for idx, img in enumerate(image_items):
        pm = mapping_by_idx.get(idx)
        target_code = (pm.room_type.strip().upper().replace(" ", "_") if pm else fallback_room.room_code)
        target_room = rooms_by_code.get(target_code, fallback_room)
        tag = pm.photo_tag if pm else PhotoTag.GENERAL
        caption = pm.caption if pm else f"Uploaded photo: {img['filename']}"

        rel_dir = storage_service.save_room_photo_dir(studio.id, project.id, target_room.id)
        safe_name = storage_service.sanitize_filename(img["filename"], fallback="room_photo.jpg")
        rel_path = f"{rel_dir}/{uuid.uuid4().hex[:10]}_{safe_name}"
        saved_rel, public_url = storage_service.save_bytes(img["bytes"], rel_path)

        photo_repo.create(
            room_id=target_room.id,
            file_path=saved_rel,
            file_url=public_url,
            photo_tag=tag,
            caption=caption,
            ai_annotations={
                "detected_features": list(pm.detected_features) if pm else [],
                "suggested_tag": tag.value,
                "analyzer_mode": provider_mode,
                "source": "vision_room_draft",
            },
        )

    db.flush()
    hud = recalculate_version_totals(db, studio, project, version)
    audit_repo.create(
        version_id=version.id,
        action="AI_PHOTO_DRAFT",
        new_state={
            "provider": provider_mode,
            "photo_count": len(image_items),
            "room_codes": list(rooms_by_code.keys()),
        },
        delta_inr=version.live_total,
        remarks=f"Vision photo-to-draft created from {len(image_items)} photo(s) ({provider_mode}); all rooms unverified.",
    )
    db.commit()

    loaded = _load_version_detail(db, studio.id, version.id)
    return {
        "ai_provider": provider_mode,
        "vision_analysis": vision_payload.model_dump(mode="json"),
        "version": ProjectVersionDetailRead.model_validate(loaded).model_dump(mode="json"),
        "hud": hud.model_dump(mode="json"),
    }


@router.post("/projects/{project_id}/rooms/analyze-photos", status_code=status.HTTP_200_OK)
async def analyze_project_room_photos(
    project_id: int,
    photos: list[UploadFile] | None = File(default=None),
    room_id: int | None = Form(default=None),
    room_type: str | None = Form(default=None),
    notes: str | None = Form(default=None),
    version_id: int | None = Form(default=None),
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Analyze uploaded room photos (or re-analyze already uploaded photos for `room_id`)
    on an existing editable project version inside a `SELECT ... FOR UPDATE` transaction.
    Enforces `HTTP 409 Conflict` if the version is `FINAL_LOCKED` and forces `is_verified = False`
    on every Vision-estimated room.
    """
    proj_repo = TenantRepository(db, studio.id, Project)
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    room_repo = TenantRepository(db, studio.id, ProjectRoom)
    photo_repo = TenantRepository(db, studio.id, ProjectRoomPhoto)
    rc_repo = TenantRepository(db, studio.id, RateCardItem)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    project = proj_repo.get_by_id(project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project {project_id} not found for this studio.",
        )

    if version_id is not None:
        version = ver_repo.get_by_id(version_id, for_update=True)
        if version is None or version.project_id != project.id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Version {version_id} not found for project {project_id}.",
            )
    else:
        latest = ver_repo.list_all(
            ProjectVersion.project_id == project.id,
            order_by=ProjectVersion.version_number.desc(),
        )
        if not latest:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No versions found for project {project_id}.",
            )
        version = ver_repo.get_by_id(latest[0].id, for_update=True)
        assert version is not None

    if version.status == VersionStatus.FINAL_LOCKED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Version v{version.version_number} is FINAL_LOCKED and immutable. "
                "Clone a Paid Revision (v2) or create a new project from photos instead."
            ),
        )

    existing_rooms = list(
        room_repo.list_all(
            ProjectRoom.version_id == version.id,
            order_by=ProjectRoom.display_order.asc(),
        )
    )
    rooms_by_id = {r.id: r for r in existing_rooms}
    rooms_by_code = {r.room_code.upper(): r for r in existing_rooms}

    target_room_override = room_type
    specific_room: ProjectRoom | None = None
    if room_id is not None:
        specific_room = rooms_by_id.get(room_id)
        if specific_room is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Room {room_id} not found in version {version.id}.",
            )
        if not target_room_override:
            target_room_override = specific_room.room_code

    # Collect newly uploaded files, OR load already-uploaded photos from disk for `room_id`
    uploaded_image_items: list[dict[str, Any]] = []
    reused_photo_rows: list[ProjectRoomPhoto] = []

    if photos:
        for up in photos:
            raw = await up.read()
            if not raw:
                continue
            uploaded_image_items.append(
                {
                    "filename": up.filename or "room_photo.jpg",
                    "bytes": raw,
                    "mime_type": up.content_type or "image/jpeg",
                }
            )

    analysis_images: list[dict[str, Any]] = list(uploaded_image_items)
    if not analysis_images:
        if specific_room is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Upload one or more room photos, or supply room_id with existing uploaded photos.",
            )
        existing_photos = list(
            photo_repo.list_all(
                ProjectRoomPhoto.room_id == specific_room.id,
                order_by=ProjectRoomPhoto.uploaded_at.desc(),
            )
        )
        for p in existing_photos:
            try:
                abs_path = storage_service.get_absolute_path(p.file_path)
                if abs_path.exists():
                    raw = abs_path.read_bytes()
                    ext = abs_path.suffix.lower()
                    mime = (
                        "image/png"
                        if ext == ".png"
                        else ("image/webp" if ext == ".webp" else "image/jpeg")
                    )
                    analysis_images.append(
                        {
                            "filename": abs_path.name,
                            "bytes": raw,
                            "mime_type": mime,
                        }
                    )
                    reused_photo_rows.append(p)
            except ValueError:
                continue
        if not analysis_images:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"No uploaded site photos found for {specific_room.display_name}. Upload at least one photo first.",
            )

    rate_card_items = list(rc_repo.list_all(RateCardItem.is_active == True))  # noqa: E712
    vision_payload, provider_mode = analyze_room_photos(
        images=analysis_images,
        notes=notes,
        room_type_override=target_room_override,
        available_rate_cards=_rate_card_catalog_summary(rate_card_items),
        flat_type_hint=project.flat_type,
        include_full_flat_defaults=False,
    )

    prev_total = version.live_total
    next_order = max((r.display_order for r in existing_rooms), default=0) + 1
    touched_rooms: list[str] = []

    for est in vision_payload.rooms:
        code = est.room_type.strip().upper().replace(" ", "_")
        room = specific_room if (specific_room is not None and specific_room.room_code.upper() == code) else rooms_by_code.get(code)
        if room is None:
            mx, mz = DEFAULT_ROOM_MARKERS.get(
                code, (Decimal(str((next_order - 1) * 10)), Decimal("0.00"))
            )
            room = room_repo.create(
                version_id=version.id,
                room_code=code,
                display_name=est.label.strip(),
                length_ft=est.length_ft,
                width_ft=est.width_ft,
                height_ft=est.height_ft,
                wardrobe_sqft=est.wardrobe_sqft,
                deduction_sqft=est.beam_window_deduction_sqft,
                is_verified=False,
                site_notes=est.site_notes,
                marker_x=mx,
                marker_z=mz,
                display_order=next_order,
            )
            next_order += 1
            db.flush()
            rooms_by_code[code] = room
        else:
            room.length_ft = est.length_ft
            room.width_ft = est.width_ft
            room.height_ft = est.height_ft
            if est.wardrobe_sqft > Decimal("0.00"):
                room.wardrobe_sqft = est.wardrobe_sqft
            room.deduction_sqft = est.beam_window_deduction_sqft
            room.site_notes = est.site_notes
            # Hard Safety Rule: AI-estimated room must be re-verified with tape measure
            room.is_verified = False
            room.verified_at = None

        _apply_vision_estimate_to_room(
            db=db,
            studio_id=studio.id,
            version_id=version.id,
            room=room,
            est=est,
            rate_card_items=rate_card_items,
            provider_mode=provider_mode,
        )
        touched_rooms.append(room.room_code)

    mapping_by_idx = {pm.photo_index: pm for pm in vision_payload.photo_mappings}
    fallback_room = specific_room or next(iter(rooms_by_code.values()))

    if uploaded_image_items:
        for idx, img in enumerate(uploaded_image_items):
            pm = mapping_by_idx.get(idx)
            tcode = (pm.room_type.strip().upper().replace(" ", "_") if pm else fallback_room.room_code)
            target_room = rooms_by_code.get(tcode, fallback_room)
            tag = pm.photo_tag if pm else PhotoTag.GENERAL
            caption = pm.caption if pm else f"Uploaded photo: {img['filename']}"

            rel_dir = storage_service.save_room_photo_dir(studio.id, project.id, target_room.id)
            safe_name = storage_service.sanitize_filename(img["filename"], fallback="room_photo.jpg")
            rel_path = f"{rel_dir}/{uuid.uuid4().hex[:10]}_{safe_name}"
            saved_rel, public_url = storage_service.save_bytes(img["bytes"], rel_path)

            photo_repo.create(
                room_id=target_room.id,
                file_path=saved_rel,
                file_url=public_url,
                photo_tag=tag,
                caption=caption,
                ai_annotations={
                    "detected_features": list(pm.detected_features) if pm else [],
                    "suggested_tag": tag.value,
                    "analyzer_mode": provider_mode,
                    "source": "vision_room_analyze",
                },
            )
    else:
        for idx, photo_row in enumerate(reused_photo_rows):
            pm = mapping_by_idx.get(idx)
            if pm is None:
                continue
            photo_row.photo_tag = pm.photo_tag
            photo_row.ai_annotations = {
                "detected_features": list(pm.detected_features),
                "suggested_tag": pm.photo_tag.value,
                "analyzer_mode": provider_mode,
                "source": "vision_room_reestimate",
            }

    project.ai_summary = vision_payload.summary
    db.flush()
    hud = recalculate_version_totals(db, studio, project, version)
    audit_repo.create(
        version_id=version.id,
        action="AI_PHOTO_ANALYZE",
        new_state={
            "provider": provider_mode,
            "photo_count": len(analysis_images),
            "rooms_updated": touched_rooms,
        },
        delta_inr=(version.live_total - prev_total).quantize(Decimal("0.01")),
        remarks=f"Vision analyzed {len(analysis_images)} photo(s) ({provider_mode}); rooms reset to unverified.",
    )
    db.commit()

    loaded = _load_version_detail(db, studio.id, version.id)
    return {
        "ai_provider": provider_mode,
        "vision_analysis": vision_payload.model_dump(mode="json"),
        "version": ProjectVersionDetailRead.model_validate(loaded).model_dump(mode="json"),
        "hud": hud.model_dump(mode="json"),
    }


@router.get("/versions/{version_id}", response_model=ProjectVersionDetailRead)
def get_version_detail(
    version_id: int,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> ProjectVersion:
    return _load_version_detail(db, studio.id, version_id)


@router.get("/versions/{version_id}/audit-logs", response_model=list[SelectionAuditLogRead])
def list_version_audit_logs(
    version_id: int,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> list[SelectionAuditLog]:
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    if ver_repo.get_by_id(version_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Version {version_id} not found for this studio.",
        )
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)
    return list(
        audit_repo.list_all(
            SelectionAuditLog.version_id == version_id,
            order_by=SelectionAuditLog.created_at.desc(),
        )
    )


@router.post(
    "/versions/{version_id}/clone-revision",
    response_model=ProjectVersionDetailRead,
    status_code=status.HTTP_201_CREATED,
)
def clone_paid_revision(
    version_id: int,
    payload: CloneRevisionRequest,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> ProjectVersion:
    """
    Create a Paid Revision Clone (v2+) from an immutable FINAL_LOCKED version.
    Deep-clones rooms, site photo references, and slot selections while leaving
    the locked parent version untouched.
    """
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    proj_repo = TenantRepository(db, studio.id, Project)
    room_repo = TenantRepository(db, studio.id, ProjectRoom)
    photo_repo = TenantRepository(db, studio.id, ProjectRoomPhoto)
    opt_repo = TenantRepository(db, studio.id, VersionSlotOption)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    source_ver = ver_repo.get_by_id(version_id, for_update=True)
    if source_ver is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Version {version_id} not found for this studio.",
        )
    if source_ver.status != VersionStatus.FINAL_LOCKED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only FINAL_LOCKED versions can be cloned into a paid revision.",
        )

    project = proj_repo.get_by_id(source_ver.project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    max_ver_num = db.execute(
        select(func.max(ProjectVersion.version_number)).where(
            ProjectVersion.studio_id == studio.id,
            ProjectVersion.project_id == project.id,
        )
    ).scalar_one() or 1

    new_ver = ver_repo.create(
        project_id=project.id,
        parent_version_id=source_ver.id,
        version_number=int(max_ver_num) + 1,
        status=VersionStatus.DRAFT,
        is_paid_revision=True,
        revision_fee=payload.revision_fee,
    )
    db.flush()

    source_rooms = room_repo.list_all(
        ProjectRoom.version_id == source_ver.id,
        order_by=ProjectRoom.display_order.asc(),
    )
    old_to_new_room: dict[int, ProjectRoom] = {}
    for sroom in source_rooms:
        cloned_room = room_repo.create(
            version_id=new_ver.id,
            room_code=sroom.room_code,
            display_name=sroom.display_name,
            length_ft=sroom.length_ft,
            width_ft=sroom.width_ft,
            height_ft=sroom.height_ft,
            wardrobe_sqft=sroom.wardrobe_sqft,
            deduction_sqft=sroom.deduction_sqft,
            is_verified=sroom.is_verified,
            verified_at=sroom.verified_at,
            verified_by_user_id=sroom.verified_by_user_id,
            site_notes=sroom.site_notes,
            marker_x=sroom.marker_x,
            marker_z=sroom.marker_z,
            display_order=sroom.display_order,
        )
        db.flush()
        old_to_new_room[sroom.id] = cloned_room

        # Clone room photo metadata references
        for photo in photo_repo.list_all(ProjectRoomPhoto.room_id == sroom.id):
            photo_repo.create(
                room_id=cloned_room.id,
                file_path=photo.file_path,
                file_url=photo.file_url,
                photo_tag=photo.photo_tag,
                caption=photo.caption,
                ai_annotations=photo.ai_annotations,
                uploaded_by_user_id=photo.uploaded_by_user_id,
            )

    source_options = opt_repo.list_all(VersionSlotOption.version_id == source_ver.id)
    old_to_new_opt_id: dict[int, int] = {}
    for sopt in source_options:
        target_room = old_to_new_room.get(sopt.room_id)
        if target_room is None:
            continue
        cloned_opt = opt_repo.create(
            version_id=new_ver.id,
            room_id=target_room.id,
            rate_card_item_id=sopt.rate_card_item_id,
            slot_category=sopt.slot_category,
            option_label=sopt.option_label,
            unit_type=sopt.unit_type,
            sac_hsn_code=sopt.sac_hsn_code,
            gst_rate_pct=sopt.gst_rate_pct,
            locked_rate=sopt.locked_rate,
            computed_qty=sopt.computed_qty,
            line_total=sopt.line_total,
            material_meta=sopt.material_meta,
            match_score=sopt.match_score,
            is_selected=sopt.is_selected,
        )
        db.flush()
        old_to_new_opt_id[sopt.id] = cloned_opt.id

    # Deep-clone & remap per-wall overrides (materials + mounted wall decor)
    for sroom in source_rooms:
        if not sroom.wall_overrides:
            continue
        cloned_room = old_to_new_room[sroom.id]
        remapped: dict[str, Any] = {}
        for wid, cfg in sroom.wall_overrides.items():
            if not isinstance(cfg, dict):
                continue
            new_cfg = dict(cfg)
            if new_cfg.get("slot_option_id") in old_to_new_opt_id:
                new_cfg["slot_option_id"] = old_to_new_opt_id[new_cfg["slot_option_id"]]
            remapped[wid] = new_cfg
        cloned_room.wall_overrides = remapped or None

    recalculate_version_totals(db, studio, project, new_ver)
    audit_repo.create(
        version_id=new_ver.id,
        actor_user_id=payload.actor_user_id,
        action="CLONE_V2",
        previous_state={"parent_version_id": source_ver.id, "parent_total": str(source_ver.live_total)},
        new_state={"version_number": new_ver.version_number, "revision_fee": str(new_ver.revision_fee)},
        delta_inr=(new_ver.live_total - source_ver.live_total).quantize(Decimal("0.01")),
        remarks=payload.remarks or f"Paid revision v{new_ver.version_number} cloned from v{source_ver.version_number}.",
    )
    db.commit()
    return _load_version_detail(db, studio.id, new_ver.id)
