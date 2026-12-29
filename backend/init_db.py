"""
Database initializer and Mumbai demo data seeder for InteriorSaaS.

Usage:
    python init_db.py

What it does:
  1. Verifies local MySQL credentials from `.env`.
  2. Ensures the `interior_saas` database exists (utf8mb4_unicode_ci).
  3. Creates all 11 multi-tenant tables via SQLAlchemy metadata.
  4. Idempotently seeds:
     - 1 Mumbai demo studio (`Studio Kala Mumbai`, State Code `27`)
     - 3 demo users (`SUPER_ADMIN`, `DESIGNER`, `CLIENT`)
     - Indian Financial Year invoice/proforma sequences (`2026-27`)
     - 18 realistic Mumbai interior rate card items (6 Walls, 6 POP Ceilings, 6 Laminates)
     - 1 starter Mumbai 2BHK flat project (`v1` DRAFT) with 5 rooms & shortlisted swatches
"""

from __future__ import annotations

import hashlib
import math
import sys
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import OperationalError

from database import Base, SessionLocal, TenantRepository, engine, settings
from models import (
    DocType,
    OptionSlotCategory,
    Project,
    ProjectRoom,
    ProjectVersion,
    RateCardItem,
    SlotCategory,
    Studio,
    StudioSequence,
    UnitType,
    User,
    UserRole,
    VersionSlotOption,
    VersionStatus,
)

TWO_DP = Decimal("0.01")
SHEET_SQFT = Decimal("32.00")
FT_TO_METER = Decimal("0.3048")


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _demo_password_hash(raw: str) -> str:
    return hashlib.sha256(f"interior-saas-demo::{raw}".encode("utf-8")).hexdigest()


def current_indian_fy(now: datetime | None = None) -> str:
    """Return Indian Financial Year string (e.g., '2026-27' for Apr 2026 - Mar 2027)."""
    dt = now or datetime.now(timezone.utc)
    start_year = dt.year if dt.month >= 4 else dt.year - 1
    end_short = str((start_year + 1) % 100).zfill(2)
    return f"{start_year}-{end_short}"


def ensure_database_exists() -> None:
    """Create the MySQL database if it does not already exist."""
    if settings.DB_PASSWORD == "PASTE_YOUR_MYSQL_PASSWORD_HERE" and not settings.DATABASE_URL:
        print(
            "[ERROR] Please open `.env` and replace `PASTE_YOUR_MYSQL_PASSWORD_HERE` "
            "with your local MySQL root password before running `init_db.py`."
        )
        sys.exit(1)

    server_engine = create_engine(
        settings.get_sqlalchemy_url(include_database=False),
        pool_pre_ping=True,
        future=True,
    )
    try:
        with server_engine.connect() as conn:
            conn.execute(
                text(
                    f"CREATE DATABASE IF NOT EXISTS `{settings.DB_NAME}` "
                    "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
                )
            )
            conn.commit()
    except OperationalError as exc:
        print(f"[ERROR] Could not connect to local MySQL server: {exc}")
        print(
            "Check that MySQL 8+ is running on 127.0.0.1:3306 and that DB_USER / "
            "DB_PASSWORD in `.env` are correct."
        )
        sys.exit(1)
    finally:
        server_engine.dispose()


def compute_seed_qty_and_total(
    room: ProjectRoom,
    slot_category: OptionSlotCategory,
    unit_type: UnitType,
    rate: Decimal,
) -> tuple[Decimal, Decimal]:
    """Exact Decimal quantity and line-total computation matching Part 3 pricing engine."""
    wall_area = max(
        Decimal("0.00"),
        (Decimal("2") * (room.length_ft + room.width_ft) * room.height_ft)
        - room.deduction_sqft,
    )
    ceiling_area = room.length_ft * room.width_ft
    perimeter_ft = Decimal("2") * (room.length_ft + room.width_ft)

    if unit_type == UnitType.LUMPSUM:
        qty = Decimal("1.00")
    elif unit_type == UnitType.METER:
        qty = _q2(perimeter_ft * FT_TO_METER)
    elif unit_type == UnitType.SHEET:
        surface = room.wardrobe_sqft if room.wardrobe_sqft > Decimal("0.00") else Decimal("32.00")
        sheets = math.ceil(surface / SHEET_SQFT)
        qty = Decimal(str(max(1, sheets))).quantize(TWO_DP)
    else:  # SQFT
        if slot_category == OptionSlotCategory.POP_CEILING:
            qty = _q2(ceiling_area)
        elif slot_category == OptionSlotCategory.LAMINATE:
            qty = _q2(room.wardrobe_sqft if room.wardrobe_sqft > Decimal("0.00") else Decimal("32.00"))
        else:
            qty = _q2(wall_area)

    line_total = _q2(qty * rate)
    return qty, line_total


MUMBAI_RATE_CARD_SEED: list[dict] = [
    # --- 6 WALL DESIGNS ---
    {
        "item_code": "WALL-ROYALE-MATTE",
        "name": "Asian Paints Royale Luxury Matte",
        "description": "Washable silk-matte emulsion with 2 coats putty & primer (Mumbai humidity resistant).",
        "slot_category": SlotCategory.WALL,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("48.00"),
        "sac_hsn_code": "995473",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#F4EFE6",
            "accent": "#E6DEC8",
            "roughness": 0.85,
            "metalness": 0.0,
            "pattern": "matte",
            "finish_label": "Warm Ivory Matte",
        },
    },
    {
        "item_code": "WALL-SAGE-STUCCO",
        "name": "Limewash Sage Textured Stucco",
        "description": "Hand-troweled breathable mineral limewash finish with subtle mottled depth.",
        "slot_category": SlotCategory.WALL,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("95.00"),
        "sac_hsn_code": "995473",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#C8D3C5",
            "accent": "#9FAF9B",
            "roughness": 0.92,
            "metalness": 0.0,
            "pattern": "stucco",
            "finish_label": "Sage Limewash",
        },
    },
    {
        "item_code": "WALL-WPC-FLUTED",
        "name": "Teak Fluted WPC Louver Paneling",
        "description": "Termite-proof waterproof WPC fluted louvers ideal for Mumbai monsoon walls.",
        "slot_category": SlotCategory.WALL,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("240.00"),
        "sac_hsn_code": "995479",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#A9744F",
            "accent": "#73482B",
            "roughness": 0.62,
            "metalness": 0.05,
            "pattern": "fluted",
            "finish_label": "Warm Teak Fluted",
        },
    },
    {
        "item_code": "WALL-LINEN-WP",
        "name": "Imported Beige Linen Wallpaper",
        "description": "Non-woven textured fabric wallpaper with anti-fungal adhesive backing.",
        "slot_category": SlotCategory.WALL,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("125.00"),
        "sac_hsn_code": "4814",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#DDD3C2",
            "accent": "#C3B49B",
            "roughness": 0.88,
            "metalness": 0.0,
            "pattern": "linen",
            "finish_label": "Sand Linen Weave",
        },
    },
    {
        "item_code": "WALL-VENETIAN-PLASTER",
        "name": "Italian Venetian Marble Plaster",
        "description": "Multi-layer burnished lime plaster with soft travertine sheen.",
        "slot_category": SlotCategory.WALL,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("185.00"),
        "sac_hsn_code": "995473",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#E3DBD3",
            "accent": "#BDB2A6",
            "roughness": 0.35,
            "metalness": 0.08,
            "pattern": "venetian",
            "finish_label": "Travertine Polish",
        },
    },
    {
        "item_code": "WALL-CHARCOAL-MOULD",
        "name": "Charcoal Slate PU Moulding Wall",
        "description": "Neo-classical wall trims finished in matte charcoal polyurethane paint.",
        "slot_category": SlotCategory.WALL,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("210.00"),
        "sac_hsn_code": "995479",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#434A54",
            "accent": "#2E343D",
            "roughness": 0.58,
            "metalness": 0.08,
            "pattern": "panel_moulding",
            "finish_label": "Charcoal Moulding",
        },
    },
    # --- 6 POP CEILINGS ---
    {
        "item_code": "POP-PLAIN-GYPSUM",
        "name": "Saint-Gobain Plain Gypsum False Ceiling",
        "description": "12.5mm Gyproc board on GI framing, clean flush drop concealing beam wiring.",
        "slot_category": SlotCategory.POP_CEILING,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("115.00"),
        "sac_hsn_code": "995479",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#FAF9F6",
            "accent": "#EAE7E1",
            "roughness": 0.90,
            "metalness": 0.0,
            "pattern": "plain_pop",
            "cove_glow": False,
            "finish_label": "Flush Gypsum White",
        },
    },
    {
        "item_code": "POP-WARM-COVE",
        "name": "Perimeter Warm-LED Cove POP Ceiling",
        "description": "Double-step gypsum perimeter cove with recessed 3000K warm strip channel.",
        "slot_category": SlotCategory.POP_CEILING,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("155.00"),
        "sac_hsn_code": "995479",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#FFFDF7",
            "accent": "#FFE4A3",
            "roughness": 0.80,
            "metalness": 0.0,
            "pattern": "cove_pop",
            "cove_glow": True,
            "finish_label": "Warm Cove LED",
        },
    },
    {
        "item_code": "POP-PROFILE-LINEAR",
        "name": "Architectural Recessed Profile Light POP",
        "description": "Gypsum false ceiling with flush aluminium LED profile channels (meter-priced).",
        "slot_category": SlotCategory.POP_CEILING,
        "unit_type": UnitType.METER,
        "unit_rate": Decimal("1450.00"),
        "sac_hsn_code": "995479",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#F5F7FA",
            "accent": "#DCEEFF",
            "roughness": 0.72,
            "metalness": 0.05,
            "pattern": "profile_pop",
            "cove_glow": True,
            "finish_label": "Linear LED Profile",
        },
    },
    {
        "item_code": "POP-COFFERED-TRAY",
        "name": "Luxury Coffered Tray POP Ceiling",
        "description": "Recessed central tray with stepped gypsum border and shadow-gap detailing.",
        "slot_category": SlotCategory.POP_CEILING,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("195.00"),
        "sac_hsn_code": "995479",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#F7F3EC",
            "accent": "#D8CBB8",
            "roughness": 0.82,
            "metalness": 0.0,
            "pattern": "coffered_pop",
            "cove_glow": True,
            "finish_label": "Coffered Tray",
        },
    },
    {
        "item_code": "POP-WOOD-RAFTER",
        "name": "POP Ceiling with Oak Wooden Rafters",
        "description": "Gypsum ceiling paired with acoustic-style laminated oak ceiling battens.",
        "slot_category": SlotCategory.POP_CEILING,
        "unit_type": UnitType.SQFT,
        "unit_rate": Decimal("265.00"),
        "sac_hsn_code": "995479",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#EFEAE2",
            "accent": "#9C6B43",
            "roughness": 0.68,
            "metalness": 0.02,
            "pattern": "wood_rafter",
            "cove_glow": True,
            "finish_label": "Oak Rafter POP",
        },
    },
    {
        "item_code": "POP-MINIMAL-CORNICE",
        "name": "Minimalist POP Cornice & Fan Medallion Pack",
        "description": "Lumpsum perimeter cornice mouldings for low-height Mumbai flats (preserves height).",
        "slot_category": SlotCategory.POP_CEILING,
        "unit_type": UnitType.LUMPSUM,
        "unit_rate": Decimal("14500.00"),
        "sac_hsn_code": "995479",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#FDFCF9",
            "accent": "#E2DDD3",
            "roughness": 0.88,
            "metalness": 0.0,
            "pattern": "cornice",
            "cove_glow": False,
            "finish_label": "Low-Drop Cornice",
        },
    },
    # --- 6 LAMINATES (8x4 ft = 32 sq ft SHEET pricing + Acrylic) ---
    {
        "item_code": "LAM-FROSTY-SUEDE",
        "name": "Merino 1mm Frosty White Suede Laminate",
        "description": "Anti-fingerprint 1mm matte laminate (8x4 ft = 32 sq ft sheet, ceil count).",
        "slot_category": SlotCategory.LAMINATE,
        "unit_type": UnitType.SHEET,
        "unit_rate": Decimal("2450.00"),
        "sac_hsn_code": "4823",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#F1EFEA",
            "accent": "#D8D4CC",
            "roughness": 0.65,
            "metalness": 0.02,
            "pattern": "suede",
            "finish_label": "Frosty White Suede",
        },
    },
    {
        "item_code": "LAM-NATURAL-OAK",
        "name": "Greenlam Natural Nordic Oak Laminate",
        "description": "Synchronized vertical woodgrain 1mm HPL sheet (8x4 ft = 32 sq ft).",
        "slot_category": SlotCategory.LAMINATE,
        "unit_type": UnitType.SHEET,
        "unit_rate": Decimal("2950.00"),
        "sac_hsn_code": "4823",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#C79F73",
            "accent": "#9E744B",
            "roughness": 0.55,
            "metalness": 0.02,
            "pattern": "woodgrain",
            "finish_label": "Nordic Oak Grain",
        },
    },
    {
        "item_code": "LAM-WALNUT-FLUTE",
        "name": "Royal Walnut Textured Wood Laminate",
        "description": "Deep espresso walnut grain laminate for wardrobes & TV units (8x4 ft sheet).",
        "slot_category": SlotCategory.LAMINATE,
        "unit_type": UnitType.SHEET,
        "unit_rate": Decimal("3350.00"),
        "sac_hsn_code": "4823",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#6E4B35",
            "accent": "#4A3020",
            "roughness": 0.50,
            "metalness": 0.04,
            "pattern": "woodgrain",
            "finish_label": "Royal Walnut",
        },
    },
    {
        "item_code": "LAM-CHAMPAGNE-ACRYLIC",
        "name": "1.5mm Champagne High-Gloss Acrylic Sheet",
        "description": "Mirror-gloss scratch-resistant acrylic sheet for modular kitchens & wardrobes.",
        "slot_category": SlotCategory.LAMINATE,
        "unit_type": UnitType.SHEET,
        "unit_rate": Decimal("5400.00"),
        "sac_hsn_code": "3920",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#E7DAC6",
            "accent": "#FFFFFF",
            "roughness": 0.12,
            "metalness": 0.18,
            "pattern": "gloss_acrylic",
            "finish_label": "Champagne Acrylic",
        },
    },
    {
        "item_code": "LAM-SAGE-MATTE",
        "name": "Olive Sage Anti-Scratch Matte Laminate",
        "description": "Soft-touch European matte laminate ideal for modern Mumbai kitchens (8x4 sheet).",
        "slot_category": SlotCategory.LAMINATE,
        "unit_type": UnitType.SHEET,
        "unit_rate": Decimal("3600.00"),
        "sac_hsn_code": "4823",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#8B9B87",
            "accent": "#667562",
            "roughness": 0.70,
            "metalness": 0.02,
            "pattern": "suede",
            "finish_label": "Olive Sage Matte",
        },
    },
    {
        "item_code": "LAM-CONCRETE-GREY",
        "name": "Urban Concrete Grey Matte Laminate",
        "description": "Architectural stone-feel matte laminate for minimal contemporary cabinetry.",
        "slot_category": SlotCategory.LAMINATE,
        "unit_type": UnitType.SHEET,
        "unit_rate": Decimal("3150.00"),
        "sac_hsn_code": "4823",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "hex": "#8E9399",
            "accent": "#6B7076",
            "roughness": 0.74,
            "metalness": 0.05,
            "pattern": "concrete",
            "finish_label": "Concrete Grey",
        },
    },
    # --- 6 FURNITURE ITEMS (4 Dining Sets + 2 Accent Chair Options, DECIMAL(12,2)) ---
    {
        "item_code": "FURN-DINING-4SEATER",
        "name": "4-Seater Compact Rectangular Dining",
        "description": "Warm walnut top, tapered wooden legs & 4 upholstered chairs — ideal for Mumbai 1BHK/2BHK.",
        "slot_category": SlotCategory.FURNITURE,
        "unit_type": UnitType.LUMPSUM,
        "unit_rate": Decimal("38500.00"),
        "sac_hsn_code": "9403",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "kind": "dining",
            "preset_id": "dining_4_rect",
            "hex": "#7D5636",
            "accent": "#D8CFC0",
            "subtitle": "Walnut Top · 4 Upholstered Chairs",
        },
    },
    {
        "item_code": "FURN-DINING-6MARBLE",
        "name": "6-Seater Marble / Sintered Stone Dining",
        "description": "Cream veined sintered stone top, matte-black/bronze pedestal base & 6 cushioned chairs.",
        "slot_category": SlotCategory.FURNITURE,
        "unit_type": UnitType.LUMPSUM,
        "unit_rate": Decimal("74000.00"),
        "sac_hsn_code": "9403",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "kind": "dining",
            "preset_id": "dining_6_marble",
            "hex": "#EFECE5",
            "accent": "#9E7B4F",
            "subtitle": "Cream Veined Stone · 6 Chairs",
        },
    },
    {
        "item_code": "FURN-DINING-ROUND",
        "name": "Round Pedestal Bistro Table",
        "description": "4-seater round oak bistro table on fluted pedestal with curved sculptural chairs.",
        "slot_category": SlotCategory.FURNITURE,
        "unit_type": UnitType.LUMPSUM,
        "unit_rate": Decimal("44000.00"),
        "sac_hsn_code": "9403",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "kind": "dining",
            "preset_id": "dining_round_bistro",
            "hex": "#B88A5B",
            "accent": "#EAE3D7",
            "subtitle": "Round Oak · 4 Sculptural Chairs",
        },
    },
    {
        "item_code": "FURN-DINING-NONE",
        "name": "None / Keep Existing Dining",
        "description": "Hides dining set for flats where the homeowner already owns a dining table.",
        "slot_category": SlotCategory.FURNITURE,
        "unit_type": UnitType.LUMPSUM,
        "unit_rate": Decimal("0.00"),
        "sac_hsn_code": "9403",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "kind": "dining",
            "preset_id": "dining_none",
            "hex": "#EDE8DF",
            "accent": "#CFC7B8",
            "subtitle": "Keep Existing / Open Floor",
        },
    },
    {
        "item_code": "FURN-ACCENT-CHAIR",
        "name": "Sculptural Lounge Accent Chair",
        "description": "Solid walnut lounge frame with cream bouclé upholstery and brass ferrules.",
        "slot_category": SlotCategory.FURNITURE,
        "unit_type": UnitType.LUMPSUM,
        "unit_rate": Decimal("18500.00"),
        "sac_hsn_code": "9401",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "kind": "accent_chair",
            "preset_id": "accent_chair",
            "hex": "#E8E1D5",
            "accent": "#6E4A2E",
            "subtitle": "Walnut Frame · Bouclé Cushion",
        },
    },
    {
        "item_code": "FURN-ACCENT-NONE",
        "name": "No Extra Accent Chair",
        "description": "Keep floor open without an additional lounge accent chair.",
        "slot_category": SlotCategory.FURNITURE,
        "unit_type": UnitType.LUMPSUM,
        "unit_rate": Decimal("0.00"),
        "sac_hsn_code": "9401",
        "gst_rate_pct": Decimal("18.00"),
        "material_meta": {
            "kind": "accent_chair",
            "preset_id": "accent_none",
            "hex": "#EDE8DF",
            "accent": "#CFC7B8",
            "subtitle": "Omit Extra Accent Chair",
        },
    },
]


MUMBAI_2BHK_ROOMS_SEED: list[dict] = [
    {
        "room_code": "MAIN_DOOR",
        "display_name": "Main Door Foyer",
        "length_ft": Decimal("6.00"),
        "width_ft": Decimal("5.00"),
        "height_ft": Decimal("9.50"),
        "wardrobe_sqft": Decimal("28.00"),
        "deduction_sqft": Decimal("24.00"),
        "is_verified": True,
        "site_notes": "Safety door clearance verified; shoe-rack niche 4ft x 3ft beside DB box.",
        "marker_x": Decimal("0.00"),
        "marker_z": Decimal("11.00"),
        "display_order": 1,
        "defaults": {
            OptionSlotCategory.WALL: "WALL-WPC-FLUTED",
            OptionSlotCategory.POP_CEILING: "POP-MINIMAL-CORNICE",
            OptionSlotCategory.LAMINATE: "LAM-WALNUT-FLUTE",
        },
    },
    {
        "room_code": "HALL",
        "display_name": "Living Hall",
        "length_ft": Decimal("16.00"),
        "width_ft": Decimal("11.00"),
        "height_ft": Decimal("9.50"),
        "wardrobe_sqft": Decimal("55.00"),
        "deduction_sqft": Decimal("48.00"),
        "is_verified": True,
        "site_notes": "14-inch RCC beam across center ceiling; TV unit wall has 2 switchboard cutouts.",
        "marker_x": Decimal("0.00"),
        "marker_z": Decimal("0.00"),
        "display_order": 2,
        "defaults": {
            OptionSlotCategory.WALL: "WALL-ROYALE-MATTE",
            OptionSlotCategory.POP_CEILING: "POP-WARM-COVE",
            OptionSlotCategory.LAMINATE: "LAM-NATURAL-OAK",
        },
    },
    {
        "room_code": "KITCHEN",
        "display_name": "Modular Kitchen",
        "length_ft": Decimal("10.00"),
        "width_ft": Decimal("8.00"),
        "height_ft": Decimal("9.50"),
        "wardrobe_sqft": Decimal("88.00"),
        "deduction_sqft": Decimal("36.00"),
        "is_verified": True,
        "site_notes": "Parallel granite platform; gas pipeline offset on left wall; loft cabinetry above.",
        "marker_x": Decimal("-13.00"),
        "marker_z": Decimal("-2.00"),
        "display_order": 3,
        "defaults": {
            OptionSlotCategory.WALL: "WALL-ROYALE-MATTE",
            OptionSlotCategory.POP_CEILING: "POP-PLAIN-GYPSUM",
            OptionSlotCategory.LAMINATE: "LAM-CHAMPAGNE-ACRYLIC",
        },
    },
    {
        "room_code": "MASTER_BEDROOM",
        "display_name": "Master Bedroom",
        "length_ft": Decimal("13.00"),
        "width_ft": Decimal("11.00"),
        "height_ft": Decimal("9.50"),
        "wardrobe_sqft": Decimal("96.00"),
        "deduction_sqft": Decimal("32.00"),
        "is_verified": True,
        "site_notes": "Corner column 12x12in behind wardrobe left side; sliding wardrobe 7ft x 8ft + loft.",
        "marker_x": Decimal("14.00"),
        "marker_z": Decimal("-4.00"),
        "display_order": 4,
        "defaults": {
            OptionSlotCategory.WALL: "WALL-SAGE-STUCCO",
            OptionSlotCategory.POP_CEILING: "POP-COFFERED-TRAY",
            OptionSlotCategory.LAMINATE: "LAM-FROSTY-SUEDE",
        },
    },
    {
        "room_code": "WASHROOM",
        "display_name": "Master Washroom",
        "length_ft": Decimal("7.50"),
        "width_ft": Decimal("5.00"),
        "height_ft": Decimal("8.50"),
        "wardrobe_sqft": Decimal("18.00"),
        "deduction_sqft": Decimal("18.00"),
        "is_verified": False,
        "site_notes": "Pending plumbing shaft verification & mirror vanity offset check.",
        "marker_x": Decimal("14.00"),
        "marker_z": Decimal("-14.00"),
        "display_order": 5,
        "defaults": {
            OptionSlotCategory.WALL: "WALL-VENETIAN-PLASTER",
            OptionSlotCategory.POP_CEILING: "POP-PLAIN-GYPSUM",
            OptionSlotCategory.LAMINATE: "LAM-CONCRETE-GREY",
        },
    },
]


def seed_demo_data() -> None:
    """Idempotently seed 1 Mumbai demo studio, users, rate card, sequences, and starter 2BHK."""
    db = SessionLocal()
    try:
        # 1. Studio
        studio = db.execute(
            select(Studio).where(Studio.gstin == "27AABCK1234F1Z5")
        ).scalar_one_or_none()
        if studio is None:
            studio = Studio(
                name="Studio Kala Mumbai",
                legal_name="Studio Kala Interior Solutions Pvt. Ltd.",
                gstin="27AABCK1234F1Z5",
                state_code="27",
                address="402, Lotus Business Park, Link Road, Andheri West, Mumbai - 400053, Maharashtra",
                phone="+91-9820012345",
                email="hello@studiokala.in",
                invoice_prefix="SKM",
                default_gst_rate=Decimal("18.00"),
            )
            db.add(studio)
            db.flush()
            print(f"[SEED] Created studio: {studio.name} (id={studio.id}, state_code={studio.state_code})")
        else:
            print(f"[SKIP] Studio already exists: {studio.name} (id={studio.id})")

        # 2. Users (via TenantRepository)
        user_repo = TenantRepository(db, studio.id, User)
        demo_users = [
            ("Aarav Mehta", "admin@studiokala.in", UserRole.SUPER_ADMIN, "+91-9820011111"),
            ("Priya Deshmukh", "designer@studiokala.in", UserRole.DESIGNER, "+91-9820022222"),
            ("Rohan Kulkarni", "client@studiokala.in", UserRole.CLIENT, "+91-9820033333"),
        ]
        user_map: dict[UserRole, User] = {}
        for full_name, email, role, phone in demo_users:
            existing_user = user_repo.get_one(User.email == email)
            if existing_user is None:
                existing_user = user_repo.create(
                    full_name=full_name,
                    email=email,
                    password_hash=_demo_password_hash("demo1234"),
                    role=role,
                    phone=phone,
                    is_active=True,
                )
                db.flush()
                print(f"[SEED] Created user: {email} ({role.value})")
            user_map[role] = existing_user

        # 3. Studio Sequences for Current Indian FY
        fy = current_indian_fy()
        seq_repo = TenantRepository(db, studio.id, StudioSequence)
        for doc_type, prefix in [
            (DocType.INVOICE, f"{studio.invoice_prefix}/INV"),
            (DocType.PROFORMA, f"{studio.invoice_prefix}/PRO"),
        ]:
            existing_seq = seq_repo.get_one(
                StudioSequence.financial_year == fy,
                StudioSequence.doc_type == doc_type,
            )
            if existing_seq is None:
                seq_repo.create(
                    financial_year=fy,
                    doc_type=doc_type,
                    prefix=prefix,
                    last_number=0,
                )
                print(f"[SEED] Created sequence: {prefix}/{fy} (last_number=0)")

        # 4. Realistic Mumbai Rate Card (18 items: 6 Walls, 6 POP, 6 Laminates)
        rc_repo = TenantRepository(db, studio.id, RateCardItem)
        rate_card_by_code: dict[str, RateCardItem] = {}
        created_rc = 0
        for item_data in MUMBAI_RATE_CARD_SEED:
            existing_item = rc_repo.get_one(RateCardItem.item_code == item_data["item_code"])
            if existing_item is None:
                existing_item = rc_repo.create(**item_data)
                db.flush()
                created_rc += 1
            rate_card_by_code[existing_item.item_code] = existing_item
        print(f"[SEED] Rate card ready: {len(rate_card_by_code)} total items ({created_rc} newly inserted).")

        # 5. Starter Demo Project + v1 DRAFT + 5 Rooms + 6 Swatches per Slot
        proj_repo = TenantRepository(db, studio.id, Project)
        project = proj_repo.get_one(Project.title == "Kulkarni 2BHK — Oberoi Springs, Andheri West")
        if project is None:
            project = proj_repo.create(
                created_by_user_id=user_map[UserRole.DESIGNER].id,
                client_user_id=user_map[UserRole.CLIENT].id,
                title="Kulkarni 2BHK — Oberoi Springs, Andheri West",
                flat_type="2BHK",
                site_address="B-1204, Oberoi Springs, Andheri West, Mumbai - 400053, Maharashtra",
                client_name="Rohan Kulkarni",
                client_phone="+91-9820033333",
                client_email="client@studiokala.in",
                client_gstin=None,
                client_state_code="27",
                target_budget=Decimal("450000.00"),
                ai_summary=(
                    "Client wants a bright, warm contemporary Mumbai 2BHK within ₹4.50L: "
                    "fluted teak foyer accent, warm cove POP in living hall, champagne glossy "
                    "modular kitchen, sage limewash master bedroom with frosty suede wardrobe."
                ),
            )
            db.flush()

            ver_repo = TenantRepository(db, studio.id, ProjectVersion)
            version = ver_repo.create(
                project_id=project.id,
                version_number=1,
                status=VersionStatus.DRAFT,
                is_paid_revision=False,
                revision_fee=Decimal("0.00"),
            )
            db.flush()

            room_repo = TenantRepository(db, studio.id, ProjectRoom)
            opt_repo = TenantRepository(db, studio.id, VersionSlotOption)

            items_by_slot = {
                OptionSlotCategory.WALL: [
                    i for i in rate_card_by_code.values() if i.slot_category == SlotCategory.WALL
                ],
                OptionSlotCategory.POP_CEILING: [
                    i for i in rate_card_by_code.values() if i.slot_category == SlotCategory.POP_CEILING
                ],
                OptionSlotCategory.LAMINATE: [
                    i for i in rate_card_by_code.values() if i.slot_category == SlotCategory.LAMINATE
                ],
            }

            subtotal = Decimal("0.00")
            gst_total = Decimal("0.00")

            for room_cfg in MUMBAI_2BHK_ROOMS_SEED:
                defaults = room_cfg["defaults"]
                room = room_repo.create(
                    version_id=version.id,
                    room_code=room_cfg["room_code"],
                    display_name=room_cfg["display_name"],
                    length_ft=room_cfg["length_ft"],
                    width_ft=room_cfg["width_ft"],
                    height_ft=room_cfg["height_ft"],
                    wardrobe_sqft=room_cfg["wardrobe_sqft"],
                    deduction_sqft=room_cfg["deduction_sqft"],
                    is_verified=room_cfg["is_verified"],
                    verified_at=datetime.now(timezone.utc) if room_cfg["is_verified"] else None,
                    verified_by_user_id=(
                        user_map[UserRole.DESIGNER].id if room_cfg["is_verified"] else None
                    ),
                    site_notes=room_cfg["site_notes"],
                    marker_x=room_cfg["marker_x"],
                    marker_z=room_cfg["marker_z"],
                    display_order=room_cfg["display_order"],
                )
                db.flush()

                for slot_cat, candidates in items_by_slot.items():
                    default_code = defaults[slot_cat]
                    for rank_idx, rc_item in enumerate(candidates):
                        qty, line_total = compute_seed_qty_and_total(
                            room, slot_cat, rc_item.unit_type, rc_item.unit_rate
                        )
                        is_sel = rc_item.item_code == default_code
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
                            computed_qty=qty,
                            line_total=line_total,
                            material_meta=rc_item.material_meta,
                            match_score=_q2(Decimal("96.00") - Decimal(str(rank_idx * 4))),
                            is_selected=is_sel,
                        )
                        if is_sel:
                            subtotal += line_total
                            item_gst = _q2(line_total * (rc_item.gst_rate_pct / Decimal("100")))
                            gst_total += item_gst

            # Intra-state Mumbai (27 == 27): split GST into equal CGST + SGST
            cgst_total = _q2(gst_total / Decimal("2"))
            sgst_total = _q2(gst_total - cgst_total)
            live_total = _q2(subtotal + gst_total)
            budget_delta = _q2(live_total - project.target_budget)

            version.subtotal = _q2(subtotal)
            version.cgst_total = cgst_total
            version.sgst_total = sgst_total
            version.igst_total = Decimal("0.00")
            version.gst_total = _q2(gst_total)
            version.live_total = live_total
            version.budget_delta = budget_delta

            print(
                f"[SEED] Created demo project id={project.id}, version id={version.id} (v1 DRAFT) | "
                f"Subtotal: ₹{version.subtotal} | GST: ₹{version.gst_total} | "
                f"Live Total: ₹{version.live_total} | Delta vs ₹{project.target_budget}: ₹{version.budget_delta}"
            )
            print(
                "[NOTE] Master Washroom is intentionally left `is_verified = FALSE` so you can "
                "test the pre-lock verification gate (HTTP 422) before locking."
            )
        else:
            print(f"[SKIP] Demo project already exists: {project.title} (id={project.id})")

        db.commit()
        print("\n[SUCCESS] Database schema initialized and Mumbai demo data seeded cleanly.")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def main() -> None:
    print("=== InteriorSaaS Local MySQL Initialization ===")
    ensure_database_exists()
    print(f"[OK] Database `{settings.DB_NAME}` verified on {settings.DB_HOST}:{settings.DB_PORT}.")
    Base.metadata.create_all(bind=engine)
    # Safe additive migration for existing DBs so FURNITURE rate-card items seed cleanly
    with engine.connect() as conn:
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
    print("[OK] All 11 multi-tenant tables verified/created.")
    seed_demo_data()


if __name__ == "__main__":
    main()
