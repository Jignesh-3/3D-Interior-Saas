"""
Walkthrough Live 3D Swap, Budget-Delta HUD, Atomic OTP Hard Lock (`FINAL_LOCKED`),
and Gapless Indian GST Invoice PDF Router.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from database import TenantRepository, get_db, settings
from models import (
    DocType,
    Invoice,
    Project,
    ProjectRoom,
    ProjectVersion,
    SelectionAuditLog,
    Studio,
    StudioSequence,
    TaxType,
    VersionSlotOption,
    VersionStatus,
)
from routers.deps import get_current_studio
from schemas import (
    BudgetHUDRead,
    InvoiceRead,
    LockVersionRequest,
    LockVersionResponse,
    RequestOTPResponse,
    SwapOptionRequest,
    SwapOptionResponse,
    VersionSlotOptionRead,
)
from services.invoice_pdf import generate_gst_invoice_pdf
from services.pricing import (
    current_indian_fy,
    get_place_of_supply,
    recalculate_version_totals,
)
from services.storage import storage_service

router = APIRouter(prefix="/api", tags=["Walkthrough, Swaps & Atomic Lock"])


@router.get("/versions/{version_id}/hud", response_model=BudgetHUDRead)
def get_version_hud(
    version_id: int,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> BudgetHUDRead:
    """Return exact server-authoritative INR + GST Budget-Delta HUD."""
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    proj_repo = TenantRepository(db, studio.id, Project)
    room_repo = TenantRepository(db, studio.id, ProjectRoom)

    version = ver_repo.get_by_id(version_id)
    if version is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Version {version_id} not found for this studio.",
        )
    project = proj_repo.get_by_id(version.project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    rooms = room_repo.list_all(
        ProjectRoom.version_id == version.id,
        order_by=ProjectRoom.display_order.asc(),
    )
    unverified = [r.display_name for r in rooms if not r.is_verified]
    budget_status = "OVER_BUDGET" if version.budget_delta > Decimal("0.00") else "WITHIN_BUDGET"

    return BudgetHUDRead(
        version_id=version.id,
        version_number=version.version_number,
        status=version.status,
        target_budget=project.target_budget,
        revision_fee=version.revision_fee,
        subtotal=version.subtotal,
        cgst_total=version.cgst_total,
        sgst_total=version.sgst_total,
        igst_total=version.igst_total,
        gst_total=version.gst_total,
        live_total=version.live_total,
        budget_delta=version.budget_delta,
        budget_status=budget_status,
        all_rooms_verified=len(unverified) == 0 and len(rooms) > 0,
        unverified_rooms=unverified,
    )


@router.post("/versions/{version_id}/swap", response_model=SwapOptionResponse)
def swap_slot_option(
    version_id: int,
    payload: SwapOptionRequest,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> SwapOptionResponse:
    """
    Atomically swap a Wall, POP Ceiling, or Laminate option in the 3D walkthrough.
    Uses `SELECT ... FOR UPDATE` on `project_versions` to prevent race conditions
    and enforces `HTTP 409 Conflict` if the version is already FINAL_LOCKED.
    """
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    proj_repo = TenantRepository(db, studio.id, Project)
    opt_repo = TenantRepository(db, studio.id, VersionSlotOption)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    version = ver_repo.get_by_id(version_id, for_update=True)
    if version is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Version {version_id} not found for this studio.",
        )

    if version.status == VersionStatus.FINAL_LOCKED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Version v{version.version_number} is FINAL_LOCKED. "
                "Swaps are blocked; clone a paid revision (v2+) to make changes."
            ),
        )

    target_opt = opt_repo.get_one(
        VersionSlotOption.id == payload.slot_option_id,
        VersionSlotOption.version_id == version.id,
    )
    if target_opt is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Slot option {payload.slot_option_id} not found in version {version_id}.",
        )

    project = proj_repo.get_by_id(version.project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    prev_total = version.live_total
    siblings = opt_repo.list_all(
        VersionSlotOption.version_id == version.id,
        VersionSlotOption.room_id == target_opt.room_id,
        VersionSlotOption.slot_category == target_opt.slot_category,
    )

    prev_selected_info: dict[str, Any] | None = None
    for sib in siblings:
        if sib.is_selected:
            prev_selected_info = {
                "option_id": sib.id,
                "label": sib.option_label,
                "line_total": str(sib.line_total),
            }
        sib.is_selected = sib.id == target_opt.id

    hud = recalculate_version_totals(db, studio, project, version)
    delta_inr = (version.live_total - prev_total).quantize(Decimal("0.01"))

    audit_repo.create(
        version_id=version.id,
        actor_user_id=payload.actor_user_id,
        action="SWAP",
        previous_state=prev_selected_info,
        new_state={
            "room_id": target_opt.room_id,
            "slot_category": target_opt.slot_category.value,
            "option_id": target_opt.id,
            "label": target_opt.option_label,
            "line_total": str(target_opt.line_total),
        },
        delta_inr=delta_inr,
        remarks=f"Swapped {target_opt.slot_category.value} to '{target_opt.option_label}'.",
    )

    db.commit()
    db.refresh(target_opt)

    return SwapOptionResponse(
        swapped_option=VersionSlotOptionRead.model_validate(target_opt),
        hud=hud,
    )


@router.post("/versions/{version_id}/request-otp", response_model=RequestOTPResponse)
def request_lock_otp(
    version_id: int,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> RequestOTPResponse:
    """
    Generate an approval OTP before FINAL_LOCKED.
    Enforces the `is_verified` gate early so unverified rooms are surfaced immediately.
    """
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    room_repo = TenantRepository(db, studio.id, ProjectRoom)

    version = ver_repo.get_by_id(version_id, for_update=True)
    if version is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Version {version_id} not found for this studio.",
        )
    if version.status == VersionStatus.FINAL_LOCKED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Version v{version.version_number} is already FINAL_LOCKED.",
        )

    rooms = room_repo.list_all(ProjectRoom.version_id == version.id)
    unverified = [r.display_name for r in rooms if not r.is_verified]
    if unverified:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "message": "All rooms must be site-verified (`is_verified = TRUE`) before requesting lock OTP.",
                "unverified_rooms": unverified,
            },
        )

    otp = settings.DEMO_OTP_CODE
    expires = datetime.now(timezone.utc) + timedelta(minutes=15)
    version.otp_code = otp
    version.otp_expires_at = expires.replace(tzinfo=None)
    db.commit()

    return RequestOTPResponse(
        version_id=version.id,
        message="Approval OTP generated for client lock confirmation.",
        demo_otp_hint=otp if settings.APP_ENV == "development" else None,
        expires_at=expires,
    )


@router.post("/versions/{version_id}/lock", response_model=LockVersionResponse)
def lock_version_and_generate_invoice(
    version_id: int,
    payload: LockVersionRequest,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> LockVersionResponse:
    """
    Atomic OTP Hard Lock (`FINAL_LOCKED`) + Gapless Indian GST Invoice PDF:
      1. Locks `project_versions` with `SELECT ... FOR UPDATE`.
      2. Rejects already-locked versions with `HTTP 409 Conflict`.
      3. Enforces `is_verified = TRUE` across all rooms (`HTTP 422` if any unverified).
      4. Validates OTP (`HTTP 400` if invalid/expired).
      5. Locks `studio_sequences` via `SELECT ... FOR UPDATE` for gapless FY numbering.
      6. Persists immutable `invoices` record (CGST+SGST vs IGST) + audit log + PDF.
    """
    ver_repo = TenantRepository(db, studio.id, ProjectVersion)
    proj_repo = TenantRepository(db, studio.id, Project)
    room_repo = TenantRepository(db, studio.id, ProjectRoom)
    opt_repo = TenantRepository(db, studio.id, VersionSlotOption)
    seq_repo = TenantRepository(db, studio.id, StudioSequence)
    inv_repo = TenantRepository(db, studio.id, Invoice)
    audit_repo = TenantRepository(db, studio.id, SelectionAuditLog)

    version = ver_repo.get_by_id(version_id, for_update=True)
    if version is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Version {version_id} not found for this studio.",
        )

    if version.status == VersionStatus.FINAL_LOCKED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Version v{version.version_number} is already FINAL_LOCKED.",
        )

    rooms = room_repo.list_all(
        ProjectRoom.version_id == version.id,
        order_by=ProjectRoom.display_order.asc(),
    )
    if not rooms:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Cannot lock a version with zero rooms.",
        )

    unverified = [r.display_name for r in rooms if not r.is_verified]
    if unverified:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "message": "Site verification gate failed: verify all rooms before locking.",
                "unverified_rooms": unverified,
            },
        )

    # Validate OTP
    expected_otp = version.otp_code or (
        settings.DEMO_OTP_CODE if settings.APP_ENV == "development" else None
    )
    if not expected_otp or payload.otp_code.strip() != expected_otp:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid OTP code for version lock.",
        )
    if version.otp_expires_at is not None:
        now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
        if now_naive > version.otp_expires_at:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="OTP code has expired. Please request a fresh OTP.",
            )

    project = proj_repo.get_by_id(version.project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    # Recompute exact Decimal totals under lock
    recalculate_version_totals(db, studio, project, version)

    # Gapless FY sequential invoice numbering under SELECT ... FOR UPDATE
    fy = current_indian_fy()
    seq = seq_repo.get_one(
        StudioSequence.financial_year == fy,
        StudioSequence.doc_type == payload.doc_type,
        for_update=True,
    )
    if seq is None:
        prefix_suffix = "INV" if payload.doc_type == DocType.INVOICE else "PRO"
        seq = seq_repo.create(
            financial_year=fy,
            doc_type=payload.doc_type,
            prefix=f"{studio.invoice_prefix}/{prefix_suffix}",
            last_number=0,
        )
        db.flush()
        seq = seq_repo.get_by_id(seq.id, for_update=True)
        assert seq is not None

    seq.last_number += 1
    invoice_number = f"{seq.prefix}/{fy}/{seq.last_number:04d}"

    # Build immutable line-item snapshot
    rooms_by_id = {r.id: r for r in rooms}
    selected_opts = opt_repo.list_all(
        VersionSlotOption.version_id == version.id,
        VersionSlotOption.is_selected == True,  # noqa: E712
    )
    line_items_snapshot: list[dict[str, Any]] = []
    for opt in selected_opts:
        room = rooms_by_id.get(opt.room_id)
        line_items_snapshot.append(
            {
                "room_code": room.room_code if room else "UNKNOWN",
                "room_name": room.display_name if room else "Room",
                "slot_category": opt.slot_category.value,
                "option_label": opt.option_label,
                "unit_type": opt.unit_type.value,
                "sac_hsn_code": opt.sac_hsn_code,
                "gst_rate_pct": str(opt.gst_rate_pct),
                "qty": str(opt.computed_qty),
                "rate": str(opt.locked_rate),
                "line_total": str(opt.line_total),
            }
        )

    if version.revision_fee > Decimal("0.00"):
        line_items_snapshot.append(
            {
                "room_code": "REVISION",
                "room_name": f"Paid Revision v{version.version_number}",
                "slot_category": "DESIGN_REVISION",
                "option_label": "Interior Design Revision & Re-Estimation Fee",
                "unit_type": "LUMPSUM",
                "sac_hsn_code": "998391",
                "gst_rate_pct": str(studio.default_gst_rate),
                "qty": "1.00",
                "rate": str(version.revision_fee),
                "line_total": str(version.revision_fee),
            }
        )

    tax_type = (
        TaxType.CGST_SGST
        if studio.state_code.strip() == project.client_state_code.strip()
        else TaxType.IGST
    )
    now_utc = datetime.now(timezone.utc)

    invoice = inv_repo.create(
        project_id=project.id,
        version_id=version.id,
        invoice_number=invoice_number,
        doc_type=payload.doc_type,
        financial_year=fy,
        studio_gstin=studio.gstin,
        studio_state_code=studio.state_code,
        client_name=project.client_name,
        client_gstin=project.client_gstin,
        client_state_code=project.client_state_code,
        place_of_supply=get_place_of_supply(project.client_state_code),
        tax_type=tax_type,
        taxable_amount=version.subtotal,
        cgst_amount=version.cgst_total,
        sgst_amount=version.sgst_total,
        igst_amount=version.igst_total,
        gst_total=version.gst_total,
        grand_total=version.live_total,
        line_items_snapshot=line_items_snapshot,
        issued_at=now_utc.replace(tzinfo=None),
    )
    db.flush()

    # Render and save GST PDF into local storage
    pdf_bytes = generate_gst_invoice_pdf(studio, invoice)
    pdf_rel_path = storage_service.build_invoice_pdf_relpath(
        studio.id, fy, invoice_number
    )
    saved_rel, public_url = storage_service.save_bytes(pdf_bytes, pdf_rel_path)
    invoice.pdf_path = saved_rel
    invoice.pdf_url = public_url

    # Hard-lock the version
    version.status = VersionStatus.FINAL_LOCKED
    version.locked_at = now_utc.replace(tzinfo=None)
    version.locked_by_user_id = payload.actor_user_id
    version.otp_code = None

    audit_repo.create(
        version_id=version.id,
        actor_user_id=payload.actor_user_id,
        action="FINAL_LOCK",
        previous_state={"status": VersionStatus.DRAFT.value},
        new_state={
            "status": VersionStatus.FINAL_LOCKED.value,
            "invoice_number": invoice.invoice_number,
            "grand_total": str(invoice.grand_total),
        },
        delta_inr=Decimal("0.00"),
        remarks=f"OTP-verified hard lock completed; issued {invoice.invoice_number}.",
    )

    db.commit()
    db.refresh(invoice)

    return LockVersionResponse(
        version_id=version.id,
        status=version.status,
        locked_at=version.locked_at,
        invoice=InvoiceRead.model_validate(invoice),
    )


@router.get("/invoices/{invoice_id}", response_model=InvoiceRead)
def get_invoice(
    invoice_id: int,
    studio: Studio = Depends(get_current_studio),
    db: Session = Depends(get_db),
) -> Invoice:
    inv_repo = TenantRepository(db, studio.id, Invoice)
    invoice = inv_repo.get_by_id(invoice_id)
    if invoice is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Invoice {invoice_id} not found for this studio.",
        )
    return invoice
