"""
SQLAlchemy 2.0 ORM models for InteriorSaaS.

Strict Guarantees:
- Every monetary column uses MySQL DECIMAL(12, 2) with Python `Decimal` (`asdecimal=True`).
- Zero `Float` columns anywhere.
- Every tenant-owned table has an indexed `studio_id` foreign key.
"""

from __future__ import annotations

import enum
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CHAR,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base

# Reusable exact-decimal column helpers (never float)
INR_DECIMAL = Numeric(12, 2, asdecimal=True)
DIM_DECIMAL = Numeric(8, 2, asdecimal=True)
QTY_DECIMAL = Numeric(10, 2, asdecimal=True)
PCT_DECIMAL = Numeric(5, 2, asdecimal=True)


# -----------------------------------------------------------------------------
# Domain Enums
# -----------------------------------------------------------------------------
class UserRole(str, enum.Enum):
    SUPER_ADMIN = "SUPER_ADMIN"
    DESIGNER = "DESIGNER"
    CLIENT = "CLIENT"


class SlotCategory(str, enum.Enum):
    WALL = "WALL"
    POP_CEILING = "POP_CEILING"
    LAMINATE = "LAMINATE"
    FURNITURE = "FURNITURE"
    GENERAL = "GENERAL"


class OptionSlotCategory(str, enum.Enum):
    WALL = "WALL"
    POP_CEILING = "POP_CEILING"
    LAMINATE = "LAMINATE"


class UnitType(str, enum.Enum):
    SQFT = "SQFT"
    SHEET = "SHEET"
    METER = "METER"
    LUMPSUM = "LUMPSUM"


class VersionStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    FINAL_LOCKED = "FINAL_LOCKED"


class PhotoTag(str, enum.Enum):
    BEAM = "BEAM"
    COLUMN = "COLUMN"
    OFFSET = "OFFSET"
    SWITCHBOARD = "SWITCHBOARD"
    WINDOW = "WINDOW"
    PLUMBING = "PLUMBING"
    GENERAL = "GENERAL"


class DocType(str, enum.Enum):
    INVOICE = "INVOICE"
    PROFORMA = "PROFORMA"


class TaxType(str, enum.Enum):
    CGST_SGST = "CGST_SGST"
    IGST = "IGST"


# -----------------------------------------------------------------------------
# 1. Studio (Tenant Root)
# -----------------------------------------------------------------------------
class Studio(Base):
    __tablename__ = "studios"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    legal_name: Mapped[str] = mapped_column(String(200), nullable=False)
    gstin: Mapped[str] = mapped_column(String(15), nullable=False, unique=True)
    state_code: Mapped[str] = mapped_column(CHAR(2), nullable=False)
    address: Mapped[str] = mapped_column(Text, nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    email: Mapped[str | None] = mapped_column(String(150), nullable=True)
    invoice_prefix: Mapped[str] = mapped_column(String(20), nullable=False, default="INV")
    default_gst_rate: Mapped[Decimal] = mapped_column(
        PCT_DECIMAL, nullable=False, default=Decimal("18.00")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    users: Mapped[list["User"]] = relationship(back_populates="studio")
    rate_card_items: Mapped[list["RateCardItem"]] = relationship(back_populates="studio")
    projects: Mapped[list["Project"]] = relationship(back_populates="studio")
    sequences: Mapped[list["StudioSequence"]] = relationship(back_populates="studio")
    invoices: Mapped[list["Invoice"]] = relationship(back_populates="studio")


# -----------------------------------------------------------------------------
# 2. User
# -----------------------------------------------------------------------------
class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        Index("idx_users_studio_id", "studio_id"),
        UniqueConstraint("studio_id", "email", name="uq_users_studio_email"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    email: Mapped[str] = mapped_column(String(150), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[UserRole] = mapped_column(Enum(UserRole, native_enum=True), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    studio: Mapped["Studio"] = relationship(back_populates="users")


# -----------------------------------------------------------------------------
# 3. RateCardItem
# -----------------------------------------------------------------------------
class RateCardItem(Base):
    __tablename__ = "rate_card_items"
    __table_args__ = (
        Index("idx_rate_card_studio_id", "studio_id"),
        Index("idx_rate_card_studio_cat", "studio_id", "slot_category"),
        UniqueConstraint("studio_id", "item_code", name="uq_rate_card_studio_code"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    item_code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    slot_category: Mapped[SlotCategory] = mapped_column(
        Enum(SlotCategory, native_enum=True), nullable=False
    )
    unit_type: Mapped[UnitType] = mapped_column(
        Enum(UnitType, native_enum=True), nullable=False
    )
    unit_rate: Mapped[Decimal] = mapped_column(INR_DECIMAL, nullable=False)
    sac_hsn_code: Mapped[str] = mapped_column(String(20), nullable=False)
    gst_rate_pct: Mapped[Decimal] = mapped_column(
        PCT_DECIMAL, nullable=False, default=Decimal("18.00")
    )
    material_meta: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    studio: Mapped["Studio"] = relationship(back_populates="rate_card_items")


# -----------------------------------------------------------------------------
# 4. Project
# -----------------------------------------------------------------------------
class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (Index("idx_projects_studio_id", "studio_id"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    created_by_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    client_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    flat_type: Mapped[str] = mapped_column(String(50), nullable=False, default="2BHK")
    site_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    client_name: Mapped[str] = mapped_column(String(150), nullable=False)
    client_phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    client_email: Mapped[str | None] = mapped_column(String(150), nullable=True)
    client_gstin: Mapped[str | None] = mapped_column(String(15), nullable=True)
    client_state_code: Mapped[str] = mapped_column(CHAR(2), nullable=False, default="27")
    target_budget: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    call_audio_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    call_transcript: Mapped[str | None] = mapped_column(LONGTEXT, nullable=True)
    ai_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    ai_raw_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    studio: Mapped["Studio"] = relationship(back_populates="projects")
    versions: Mapped[list["ProjectVersion"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )


# -----------------------------------------------------------------------------
# 5. ProjectVersion
# -----------------------------------------------------------------------------
class ProjectVersion(Base):
    __tablename__ = "project_versions"
    __table_args__ = (
        Index("idx_versions_studio_id", "studio_id"),
        Index("idx_versions_project_id", "project_id"),
        UniqueConstraint(
            "studio_id", "project_id", "version_number", name="uq_project_version_num"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    project_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    parent_version_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("project_versions.id", ondelete="SET NULL"), nullable=True
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    status: Mapped[VersionStatus] = mapped_column(
        Enum(VersionStatus, native_enum=True),
        nullable=False,
        default=VersionStatus.DRAFT,
    )
    is_paid_revision: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    revision_fee: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    subtotal: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    cgst_total: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    sgst_total: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    igst_total: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    gst_total: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    live_total: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    budget_delta: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    otp_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    otp_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    locked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    locked_by_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    project: Mapped["Project"] = relationship(back_populates="versions")
    rooms: Mapped[list["ProjectRoom"]] = relationship(
        back_populates="version",
        cascade="all, delete-orphan",
        order_by="ProjectRoom.display_order",
    )
    slot_options: Mapped[list["VersionSlotOption"]] = relationship(
        back_populates="version", cascade="all, delete-orphan"
    )
    audit_logs: Mapped[list["SelectionAuditLog"]] = relationship(
        back_populates="version", cascade="all, delete-orphan"
    )
    invoice: Mapped["Invoice | None"] = relationship(
        back_populates="version", uselist=False
    )


# -----------------------------------------------------------------------------
# 6. ProjectRoom
# -----------------------------------------------------------------------------
class ProjectRoom(Base):
    __tablename__ = "project_rooms"
    __table_args__ = (
        Index("idx_rooms_studio_id", "studio_id"),
        Index("idx_rooms_version_id", "version_id"),
        UniqueConstraint("version_id", "room_code", name="uq_version_room_code"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("project_versions.id", ondelete="CASCADE"), nullable=False
    )
    room_code: Mapped[str] = mapped_column(String(40), nullable=False)
    display_name: Mapped[str] = mapped_column(String(100), nullable=False)
    length_ft: Mapped[Decimal] = mapped_column(DIM_DECIMAL, nullable=False)
    width_ft: Mapped[Decimal] = mapped_column(DIM_DECIMAL, nullable=False)
    height_ft: Mapped[Decimal] = mapped_column(
        DIM_DECIMAL, nullable=False, default=Decimal("9.50")
    )
    wardrobe_sqft: Mapped[Decimal] = mapped_column(
        DIM_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    deduction_sqft: Mapped[Decimal] = mapped_column(
        DIM_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    verified_by_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    site_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    wall_overrides: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    marker_x: Mapped[Decimal] = mapped_column(
        DIM_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    marker_z: Mapped[Decimal] = mapped_column(
        DIM_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    version: Mapped["ProjectVersion"] = relationship(back_populates="rooms")
    photos: Mapped[list["ProjectRoomPhoto"]] = relationship(
        back_populates="room", cascade="all, delete-orphan"
    )
    slot_options: Mapped[list["VersionSlotOption"]] = relationship(
        back_populates="room", cascade="all, delete-orphan"
    )


# -----------------------------------------------------------------------------
# 7. ProjectRoomPhoto
# -----------------------------------------------------------------------------
class ProjectRoomPhoto(Base):
    __tablename__ = "project_room_photos"
    __table_args__ = (
        Index("idx_room_photos_studio_id", "studio_id"),
        Index("idx_room_photos_room_id", "room_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    room_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("project_rooms.id", ondelete="CASCADE"), nullable=False
    )
    file_path: Mapped[str] = mapped_column(String(500), nullable=False)
    file_url: Mapped[str] = mapped_column(String(500), nullable=False)
    photo_tag: Mapped[PhotoTag] = mapped_column(
        Enum(PhotoTag, native_enum=True), nullable=False, default=PhotoTag.GENERAL
    )
    caption: Mapped[str | None] = mapped_column(Text, nullable=True)
    ai_annotations: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    uploaded_by_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )

    room: Mapped["ProjectRoom"] = relationship(back_populates="photos")


# -----------------------------------------------------------------------------
# 8. VersionSlotOption
# -----------------------------------------------------------------------------
class VersionSlotOption(Base):
    __tablename__ = "version_slot_options"
    __table_args__ = (
        Index("idx_slot_opts_studio_id", "studio_id"),
        Index(
            "idx_slot_opts_version_room_cat", "version_id", "room_id", "slot_category"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("project_versions.id", ondelete="CASCADE"), nullable=False
    )
    room_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("project_rooms.id", ondelete="CASCADE"), nullable=False
    )
    rate_card_item_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("rate_card_items.id", ondelete="SET NULL"), nullable=True
    )
    slot_category: Mapped[OptionSlotCategory] = mapped_column(
        Enum(OptionSlotCategory, native_enum=True), nullable=False
    )
    option_label: Mapped[str] = mapped_column(String(150), nullable=False)
    unit_type: Mapped[UnitType] = mapped_column(
        Enum(UnitType, native_enum=True), nullable=False
    )
    sac_hsn_code: Mapped[str] = mapped_column(String(20), nullable=False)
    gst_rate_pct: Mapped[Decimal] = mapped_column(
        PCT_DECIMAL, nullable=False, default=Decimal("18.00")
    )
    locked_rate: Mapped[Decimal] = mapped_column(INR_DECIMAL, nullable=False)
    computed_qty: Mapped[Decimal] = mapped_column(
        QTY_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    line_total: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    material_meta: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    match_score: Mapped[Decimal] = mapped_column(
        PCT_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    is_selected: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    version: Mapped["ProjectVersion"] = relationship(back_populates="slot_options")
    room: Mapped["ProjectRoom"] = relationship(back_populates="slot_options")


# -----------------------------------------------------------------------------
# 9. SelectionAuditLog
# -----------------------------------------------------------------------------
class SelectionAuditLog(Base):
    __tablename__ = "selection_audit_logs"
    __table_args__ = (
        Index("idx_audit_studio_id", "studio_id"),
        Index("idx_audit_version_id", "version_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("project_versions.id", ondelete="CASCADE"), nullable=False
    )
    actor_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    action: Mapped[str] = mapped_column(String(50), nullable=False)
    previous_state: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    new_state: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    delta_inr: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )

    version: Mapped["ProjectVersion"] = relationship(back_populates="audit_logs")


# -----------------------------------------------------------------------------
# 10. StudioSequence
# -----------------------------------------------------------------------------
class StudioSequence(Base):
    __tablename__ = "studio_sequences"
    __table_args__ = (
        Index("idx_sequences_studio_id", "studio_id"),
        UniqueConstraint(
            "studio_id", "financial_year", "doc_type", name="uq_studio_fy_doc"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    financial_year: Mapped[str] = mapped_column(String(10), nullable=False)
    doc_type: Mapped[DocType] = mapped_column(
        Enum(DocType, native_enum=True), nullable=False, default=DocType.INVOICE
    )
    prefix: Mapped[str] = mapped_column(String(30), nullable=False, default="INV")
    last_number: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    studio: Mapped["Studio"] = relationship(back_populates="sequences")


# -----------------------------------------------------------------------------
# 11. Invoice
# -----------------------------------------------------------------------------
class Invoice(Base):
    __tablename__ = "invoices"
    __table_args__ = (
        Index("idx_invoices_studio_id", "studio_id"),
        Index("idx_invoices_project_id", "project_id"),
        UniqueConstraint("version_id", name="uq_invoices_version"),
        UniqueConstraint("studio_id", "invoice_number", name="uq_invoices_studio_number"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    studio_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("studios.id", ondelete="RESTRICT"), nullable=False
    )
    project_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False
    )
    version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("project_versions.id", ondelete="RESTRICT"), nullable=False
    )
    invoice_number: Mapped[str] = mapped_column(String(64), nullable=False)
    doc_type: Mapped[DocType] = mapped_column(
        Enum(DocType, native_enum=True), nullable=False, default=DocType.INVOICE
    )
    financial_year: Mapped[str] = mapped_column(String(10), nullable=False)
    studio_gstin: Mapped[str] = mapped_column(String(15), nullable=False)
    studio_state_code: Mapped[str] = mapped_column(CHAR(2), nullable=False)
    client_name: Mapped[str] = mapped_column(String(150), nullable=False)
    client_gstin: Mapped[str | None] = mapped_column(String(15), nullable=True)
    client_state_code: Mapped[str] = mapped_column(CHAR(2), nullable=False)
    place_of_supply: Mapped[str] = mapped_column(String(100), nullable=False)
    tax_type: Mapped[TaxType] = mapped_column(
        Enum(TaxType, native_enum=True), nullable=False
    )
    taxable_amount: Mapped[Decimal] = mapped_column(INR_DECIMAL, nullable=False)
    cgst_amount: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    sgst_amount: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    igst_amount: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    gst_total: Mapped[Decimal] = mapped_column(
        INR_DECIMAL, nullable=False, default=Decimal("0.00")
    )
    grand_total: Mapped[Decimal] = mapped_column(INR_DECIMAL, nullable=False)
    line_items_snapshot: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, nullable=False
    )
    pdf_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    pdf_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    issued_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )

    studio: Mapped["Studio"] = relationship(back_populates="invoices")
    version: Mapped["ProjectVersion"] = relationship(back_populates="invoice")
