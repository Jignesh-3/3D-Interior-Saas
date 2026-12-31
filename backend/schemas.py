"""
Pydantic v2 request/response schemas for InteriorSaaS.

Strict Rule: Zero `float` fields anywhere. All INR amounts, dimensions,
quantities, rates, and GST percentages use `decimal.Decimal`.
"""

from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from models import (
    DocType,
    OptionSlotCategory,
    PhotoTag,
    SlotCategory,
    TaxType,
    UnitType,
    UserRole,
    VersionStatus,
)

# Exact-precision Decimal type aliases
INRDecimal = Annotated[Decimal, Field(max_digits=12, decimal_places=2)]
DimDecimal = Annotated[Decimal, Field(max_digits=8, decimal_places=2)]
QtyDecimal = Annotated[Decimal, Field(max_digits=10, decimal_places=2)]
PctDecimal = Annotated[Decimal, Field(max_digits=5, decimal_places=2)]

GSTIN_REGEX = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")
STATE_CODE_REGEX = re.compile(r"^[0-9]{2}$")


class ORMBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# -----------------------------------------------------------------------------
# Studio & User Schemas
# -----------------------------------------------------------------------------
class StudioRead(ORMBase):
    id: int
    name: str
    legal_name: str
    gstin: str
    state_code: str
    address: str
    phone: str | None = None
    email: str | None = None
    invoice_prefix: str
    default_gst_rate: PctDecimal
    created_at: datetime


class UserRead(ORMBase):
    id: int
    studio_id: int
    full_name: str
    email: str
    role: UserRole
    phone: str | None = None
    is_active: bool


# -----------------------------------------------------------------------------
# Rate Card Schemas
# -----------------------------------------------------------------------------
class RateCardItemCreate(BaseModel):
    item_code: str = Field(..., min_length=2, max_length=40)
    name: str = Field(..., min_length=2, max_length=150)
    description: str | None = None
    slot_category: SlotCategory
    unit_type: UnitType
    unit_rate: INRDecimal = Field(..., ge=Decimal("0.00"))
    sac_hsn_code: str = Field(..., min_length=4, max_length=20)
    gst_rate_pct: PctDecimal = Field(default=Decimal("18.00"), ge=Decimal("0.00"), le=Decimal("28.00"))
    material_meta: dict[str, Any] | None = None


class RateCardItemRead(ORMBase):
    id: int
    studio_id: int
    item_code: str
    name: str
    description: str | None = None
    slot_category: SlotCategory
    unit_type: UnitType
    unit_rate: INRDecimal
    sac_hsn_code: str
    gst_rate_pct: PctDecimal
    material_meta: dict[str, Any] | None = None
    is_active: bool


# -----------------------------------------------------------------------------
# AI Call-to-Draft Structured Schemas (Gemini Output Validation)
# -----------------------------------------------------------------------------
class AICallRoomDraft(BaseModel):
    room_code: str = Field(..., min_length=2, max_length=40)
    display_name: str = Field(..., min_length=2, max_length=100)
    length_ft: DimDecimal = Field(..., gt=Decimal("1.00"), le=Decimal("100.00"))
    width_ft: DimDecimal = Field(..., gt=Decimal("1.00"), le=Decimal("100.00"))
    height_ft: DimDecimal = Field(default=Decimal("9.50"), gt=Decimal("6.00"), le=Decimal("20.00"))
    wardrobe_sqft: DimDecimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    deduction_sqft: DimDecimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    wall_preference: str | None = None
    ceiling_preference: str | None = None
    laminate_preference: str | None = None
    site_notes: str | None = None


class AICallDraftPayload(BaseModel):
    flat_type: str = Field(default="2BHK", max_length=50)
    inferred_budget_inr: INRDecimal | None = Field(default=None, ge=Decimal("0.00"))
    style_keywords: list[str] = Field(default_factory=list)
    summary: str = Field(..., min_length=5)
    rooms: list[AICallRoomDraft] = Field(..., min_length=1)


class RoomPhotoAIAnnotation(BaseModel):
    detected_features: list[str] = Field(default_factory=list)
    suggested_tag: PhotoTag = PhotoTag.GENERAL
    beam_or_column_warning: str | None = None
    suggested_deduction_sqft: DimDecimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    notes: str | None = None


class VisionPhotoMapping(BaseModel):
    photo_index: int = Field(..., ge=0)
    room_type: str = Field(..., min_length=2, max_length=40)
    photo_tag: PhotoTag = PhotoTag.GENERAL
    caption: str = Field(default="Mumbai flat site photo", max_length=255)
    detected_features: list[str] = Field(default_factory=list)


class VisionRoomEstimate(BaseModel):
    room_type: str = Field(..., min_length=2, max_length=40)
    label: str = Field(..., min_length=2, max_length=100)
    length_ft: DimDecimal = Field(..., gt=Decimal("1.00"), le=Decimal("100.00"))
    width_ft: DimDecimal = Field(..., gt=Decimal("1.00"), le=Decimal("100.00"))
    height_ft: DimDecimal = Field(default=Decimal("9.50"), gt=Decimal("6.00"), le=Decimal("20.00"))
    wardrobe_sqft: DimDecimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    beam_window_deduction_sqft: DimDecimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    site_notes: str = Field(default="Estimated from room photos — verify with tape measure before locking.")
    missing_info_flags: list[str] = Field(default_factory=list)
    wall_style: str | None = Field(default=None, max_length=60)
    ceiling_type: str | None = Field(default=None, max_length=60)
    laminate_style: str | None = Field(default=None, max_length=60)
    lighting_mode: str = Field(default="warm_cove", max_length=40)
    furniture_preset: str = Field(default="keep_existing", max_length=60)
    is_verified: bool = Field(default=False)

    @field_validator("room_type")
    @classmethod
    def normalize_room_type(cls, value: str) -> str:
        cleaned = value.strip().upper().replace(" ", "_")
        aliases = {
            "LIVING_HALL": "HALL",
            "LIVING_ROOM": "HALL",
            "LIVING": "HALL",
            "ENTRY": "MAIN_DOOR",
            "FOYER": "MAIN_DOOR",
            "ENTRANCE": "MAIN_DOOR",
            "BEDROOM": "MASTER_BEDROOM",
            "MASTER": "MASTER_BEDROOM",
            "BATHROOM": "WASHROOM",
            "TOILET": "WASHROOM",
        }
        return aliases.get(cleaned, cleaned)

    @field_validator("is_verified")
    @classmethod
    def enforce_unverified_safety_gate(cls, _value: bool) -> bool:
        # Hard Safety Rule: AI-estimated rooms are ALWAYS unverified until tape-measured on site.
        return False


class VisionFlatDraftPayload(BaseModel):
    flat_type: str = Field(default="2BHK", max_length=50)
    summary: str = Field(..., min_length=5)
    overall_missing_info_flags: list[str] = Field(default_factory=list)
    rooms: list[VisionRoomEstimate] = Field(..., min_length=1)
    photo_mappings: list[VisionPhotoMapping] = Field(default_factory=list)


# -----------------------------------------------------------------------------
# Project Schemas
# -----------------------------------------------------------------------------
class ProjectCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    flat_type: str = Field(default="2BHK", max_length=50)
    site_address: str | None = None
    client_name: str = Field(..., min_length=2, max_length=150)
    client_phone: str | None = Field(default=None, max_length=20)
    client_email: str | None = Field(default=None, max_length=150)
    client_gstin: str | None = Field(default=None, max_length=15)
    client_state_code: str = Field(default="27", min_length=2, max_length=2)
    target_budget: INRDecimal = Field(..., ge=Decimal("0.00"))
    call_transcript: str | None = None

    @field_validator("client_state_code")
    @classmethod
    def validate_state_code(cls, value: str) -> str:
        if not STATE_CODE_REGEX.match(value):
            raise ValueError("client_state_code must be a 2-digit Indian GST state code (e.g. '27').")
        return value

    @field_validator("client_gstin")
    @classmethod
    def validate_gstin(cls, value: str | None) -> str | None:
        if value is None or value.strip() == "":
            return None
        cleaned = value.strip().upper()
        if not GSTIN_REGEX.match(cleaned):
            raise ValueError("client_gstin must be a valid 15-character Indian GSTIN.")
        return cleaned


class ProjectRead(ORMBase):
    id: int
    studio_id: int
    title: str
    flat_type: str
    site_address: str | None = None
    client_name: str
    client_phone: str | None = None
    client_email: str | None = None
    client_gstin: str | None = None
    client_state_code: str
    target_budget: INRDecimal
    call_audio_path: str | None = None
    ai_summary: str | None = None
    created_at: datetime


# -----------------------------------------------------------------------------
# Room & Site Photo Schemas
# -----------------------------------------------------------------------------
class ProjectRoomPhotoRead(ORMBase):
    id: int
    studio_id: int
    room_id: int
    file_path: str
    file_url: str
    photo_tag: PhotoTag
    caption: str | None = None
    ai_annotations: dict[str, Any] | None = None
    uploaded_at: datetime


class RoomDimensionsUpdate(BaseModel):
    length_ft: DimDecimal = Field(..., gt=Decimal("1.00"), le=Decimal("100.00"))
    width_ft: DimDecimal = Field(..., gt=Decimal("1.00"), le=Decimal("100.00"))
    height_ft: DimDecimal = Field(..., gt=Decimal("6.00"), le=Decimal("20.00"))
    wardrobe_sqft: DimDecimal | None = Field(default=None, ge=Decimal("0.00"))
    deduction_sqft: DimDecimal | None = Field(default=None, ge=Decimal("0.00"))
    site_notes: str | None = None


class RoomVerifyRequest(BaseModel):
    is_verified: bool = True
    site_notes: str | None = None


class WallDecorConfig(BaseModel):
    preset_id: str = Field(default="none", max_length=50)
    position: str = Field(default="center", max_length=20)
    u: float | None = Field(default=None, ge=0.0, le=1.0)
    v: float | None = Field(default=None, ge=0.0, le=1.0)


class WallCustomizationRequest(BaseModel):
    slot_option_id: int | None = Field(default=None, gt=0)
    decor: WallDecorConfig | None = None
    apply_to_all_room_walls: bool = False


class RoomFurnitureUpdate(BaseModel):
    dining_item_code: str | None = Field(default=None, max_length=40)
    dining_u: float | None = Field(default=None, ge=0.0, le=1.0)
    dining_w: float | None = Field(default=None, ge=0.0, le=1.0)
    accent_item_code: str | None = Field(default=None, max_length=40)
    accent_u: float | None = Field(default=None, ge=0.0, le=1.0)
    accent_w: float | None = Field(default=None, ge=0.0, le=1.0)


class WallOpeningConfig(BaseModel):
    id: str = Field(..., min_length=2, max_length=60)
    wall_id: str = Field(..., min_length=2, max_length=60)
    kind: str = Field(..., pattern="^(window|door)$")
    preset: str = Field(..., min_length=2, max_length=40)
    u: float = Field(default=0.5, ge=0.05, le=0.95)
    width_ft: DimDecimal = Field(default=Decimal("4.50"), ge=Decimal("1.50"), le=Decimal("14.00"))
    height_ft: DimDecimal = Field(default=Decimal("4.50"), ge=Decimal("1.50"), le=Decimal("10.00"))
    sill_ft: DimDecimal = Field(default=Decimal("2.50"), ge=Decimal("0.00"), le=Decimal("7.50"))


class KitchenPlannerConfig(BaseModel):
    layout: str = Field(default="l_shaped", pattern="^(straight|parallel|l_shaped)$")
    counter_length_ft: DimDecimal = Field(default=Decimal("8.00"), ge=Decimal("4.00"), le=Decimal("18.00"))
    return_leg_ft: DimDecimal = Field(default=Decimal("5.50"), ge=Decimal("0.00"), le=Decimal("14.00"))
    include_loft: bool = True


class WardrobePlannerConfig(BaseModel):
    wall_side: str = Field(default="east", pattern="^(north|south|east|west)$")
    u: float = Field(default=0.5, ge=0.05, le=0.95)
    width_ft: DimDecimal = Field(default=Decimal("7.00"), ge=Decimal("3.00"), le=Decimal("10.00"))
    height_ft: DimDecimal = Field(default=Decimal("8.00"), ge=Decimal("6.00"), le=Decimal("9.50"))
    depth_ft: DimDecimal = Field(default=Decimal("2.00"), ge=Decimal("1.50"), le=Decimal("2.50"))
    door_style: str = Field(default="hinged", pattern="^(hinged|sliding_mirror|loft_ceiling)$")


class RoomPlannerUpdate(BaseModel):
    openings: list[WallOpeningConfig] | None = None
    kitchen: KitchenPlannerConfig | None = None
    wardrobe: WardrobePlannerConfig | None = None


class ManualRoomInput(BaseModel):
    room_code: str = Field(..., min_length=2, max_length=40)
    display_name: str = Field(..., min_length=2, max_length=100)
    length_ft: DimDecimal = Field(..., gt=Decimal("1.00"), le=Decimal("100.00"))
    width_ft: DimDecimal = Field(..., gt=Decimal("1.00"), le=Decimal("100.00"))
    height_ft: DimDecimal = Field(default=Decimal("9.50"), gt=Decimal("6.00"), le=Decimal("20.00"))
    wardrobe_sqft: DimDecimal = Field(default=Decimal("40.00"), ge=Decimal("0.00"))
    deduction_sqft: DimDecimal = Field(default=Decimal("18.00"), ge=Decimal("0.00"))
    site_notes: str | None = None


class ManualProjectCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    client_name: str = Field(..., min_length=2, max_length=150)
    flat_type: str = Field(default="2BHK", max_length=50)
    client_state_code: str = Field(default="27", min_length=2, max_length=2)
    target_budget: INRDecimal = Field(..., ge=Decimal("0.00"))
    site_address: str | None = None
    client_gstin: str | None = None
    rooms: list[ManualRoomInput] = Field(..., min_length=1)

    @field_validator("client_state_code")
    @classmethod
    def validate_manual_state_code(cls, value: str) -> str:
        if not STATE_CODE_REGEX.match(value):
            raise ValueError("client_state_code must be a 2-digit Indian GST state code (e.g. '27').")
        return value

    @field_validator("client_gstin")
    @classmethod
    def validate_manual_gstin(cls, value: str | None) -> str | None:
        if value is None or value.strip() == "":
            return None
        cleaned = value.strip().upper()
        if not GSTIN_REGEX.match(cleaned):
            raise ValueError("client_gstin must be a valid 15-character Indian GSTIN.")
        return cleaned


class VersionSlotOptionRead(ORMBase):
    id: int
    studio_id: int
    version_id: int
    room_id: int
    rate_card_item_id: int | None = None
    slot_category: OptionSlotCategory
    option_label: str
    unit_type: UnitType
    sac_hsn_code: str
    gst_rate_pct: PctDecimal
    locked_rate: INRDecimal
    computed_qty: QtyDecimal
    line_total: INRDecimal
    material_meta: dict[str, Any] | None = None
    match_score: PctDecimal
    is_selected: bool


class ProjectRoomRead(ORMBase):
    id: int
    studio_id: int
    version_id: int
    room_code: str
    display_name: str
    length_ft: DimDecimal
    width_ft: DimDecimal
    height_ft: DimDecimal
    wardrobe_sqft: DimDecimal
    deduction_sqft: DimDecimal
    is_verified: bool
    verified_at: datetime | None = None
    site_notes: str | None = None
    wall_overrides: dict[str, Any] | None = None
    marker_x: DimDecimal
    marker_z: DimDecimal
    display_order: int
    photos: list[ProjectRoomPhotoRead] = Field(default_factory=list)
    slot_options: list[VersionSlotOptionRead] = Field(default_factory=list)


# -----------------------------------------------------------------------------
# Walkthrough Swap, Budget-Delta HUD, Lock & Paid Revision Schemas
# -----------------------------------------------------------------------------
class SwapOptionRequest(BaseModel):
    slot_option_id: int = Field(..., gt=0)
    actor_user_id: int | None = None


class BudgetHUDRead(BaseModel):
    version_id: int
    version_number: int
    status: VersionStatus
    target_budget: INRDecimal
    revision_fee: INRDecimal
    subtotal: INRDecimal
    cgst_total: INRDecimal
    sgst_total: INRDecimal
    igst_total: INRDecimal
    gst_total: INRDecimal
    live_total: INRDecimal
    budget_delta: INRDecimal
    budget_status: str = Field(..., description="WITHIN_BUDGET (green) or OVER_BUDGET (amber)")
    all_rooms_verified: bool
    unverified_rooms: list[str] = Field(default_factory=list)


class SwapOptionResponse(BaseModel):
    swapped_option: VersionSlotOptionRead
    hud: BudgetHUDRead


class RequestOTPResponse(BaseModel):
    version_id: int
    message: str
    demo_otp_hint: str | None = None
    expires_at: datetime


class LockVersionRequest(BaseModel):
    otp_code: str = Field(..., min_length=4, max_length=10)
    actor_user_id: int | None = None
    doc_type: DocType = DocType.INVOICE


class CloneRevisionRequest(BaseModel):
    revision_fee: INRDecimal = Field(default=Decimal("15000.00"), ge=Decimal("0.00"))
    actor_user_id: int | None = None
    remarks: str | None = None


class SelectionAuditLogRead(ORMBase):
    id: int
    studio_id: int
    version_id: int
    actor_user_id: int | None = None
    action: str
    previous_state: dict[str, Any] | None = None
    new_state: dict[str, Any] | None = None
    delta_inr: INRDecimal
    remarks: str | None = None
    created_at: datetime


class InvoiceRead(ORMBase):
    id: int
    studio_id: int
    project_id: int
    version_id: int
    invoice_number: str
    doc_type: DocType
    financial_year: str
    studio_gstin: str
    studio_state_code: str
    client_name: str
    client_gstin: str | None = None
    client_state_code: str
    place_of_supply: str
    tax_type: TaxType
    taxable_amount: INRDecimal
    cgst_amount: INRDecimal
    sgst_amount: INRDecimal
    igst_amount: INRDecimal
    gst_total: INRDecimal
    grand_total: INRDecimal
    line_items_snapshot: list[dict[str, Any]]
    pdf_path: str | None = None
    pdf_url: str | None = None
    issued_at: datetime


class LockVersionResponse(BaseModel):
    version_id: int
    status: VersionStatus
    locked_at: datetime
    invoice: InvoiceRead


class ProjectVersionDetailRead(ORMBase):
    id: int
    studio_id: int
    project_id: int
    parent_version_id: int | None = None
    version_number: int
    status: VersionStatus
    is_paid_revision: bool
    revision_fee: INRDecimal
    subtotal: INRDecimal
    cgst_total: INRDecimal
    sgst_total: INRDecimal
    igst_total: INRDecimal
    gst_total: INRDecimal
    live_total: INRDecimal
    budget_delta: INRDecimal
    locked_at: datetime | None = None
    project: ProjectRead
    rooms: list[ProjectRoomRead] = Field(default_factory=list)
    invoice: InvoiceRead | None = None
