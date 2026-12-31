"""
Exact Decimal measurement, pricing, template matching, and Indian GST engine.

STRICT RULE: Zero `float` usage anywhere in this module.
All quantities, rates, line totals, GST splits, live totals, and budget deltas
use `decimal.Decimal` with `ROUND_HALF_UP` to 2 decimal places (`0.01`).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Sequence

from sqlalchemy.orm import Session

from database import TenantRepository
from models import (
    OptionSlotCategory,
    Project,
    ProjectRoom,
    ProjectVersion,
    RateCardItem,
    SlotCategory,
    Studio,
    TaxType,
    UnitType,
    VersionSlotOption,
)
from schemas import BudgetHUDRead

ZERO = Decimal("0.00")
ONE = Decimal("1.00")
TWO = Decimal("2")
HUNDRED = Decimal("100")
TWO_DP = Decimal("0.01")
SHEET_SQFT = Decimal("32.00")  # Standard Indian 8 ft x 4 ft laminate/ply sheet
FT_TO_METER = Decimal("0.3048")

INDIAN_STATE_CODES: dict[str, str] = {
    "01": "Jammu & Kashmir (01)",
    "02": "Himachal Pradesh (02)",
    "03": "Punjab (03)",
    "04": "Chandigarh (04)",
    "05": "Uttarakhand (05)",
    "06": "Haryana (06)",
    "07": "Delhi (07)",
    "08": "Rajasthan (08)",
    "09": "Uttar Pradesh (09)",
    "10": "Bihar (10)",
    "11": "Sikkim (11)",
    "12": "Arunachal Pradesh (12)",
    "13": "Nagaland (13)",
    "14": "Manipur (14)",
    "15": "Mizoram (15)",
    "16": "Tripura (16)",
    "17": "Meghalaya (17)",
    "18": "Assam (18)",
    "19": "West Bengal (19)",
    "20": "Jharkhand (20)",
    "21": "Odisha (21)",
    "22": "Chhattisgarh (22)",
    "23": "Madhya Pradesh (23)",
    "24": "Gujarat (24)",
    "26": "Dadra & Nagar Haveli and Daman & Diu (26)",
    "27": "Maharashtra (27)",
    "29": "Karnataka (29)",
    "30": "Goa (30)",
    "31": "Lakshadweep (31)",
    "32": "Kerala (32)",
    "33": "Tamil Nadu (33)",
    "34": "Puducherry (34)",
    "35": "Andaman & Nicobar Islands (35)",
    "36": "Telangana (36)",
    "37": "Andhra Pradesh (37)",
    "38": "Ladakh (38)",
}


def q2(value: Decimal) -> Decimal:
    """Round a Decimal half-up to 2 decimal places (paise precision)."""
    return value.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def current_indian_fy(now: datetime | None = None) -> str:
    """Return Indian Financial Year string (Apr–Mar), e.g., '2026-27'."""
    dt = now or datetime.now(timezone.utc)
    start_year = dt.year if dt.month >= 4 else dt.year - 1
    return f"{start_year}-{str((start_year + 1) % 100).zfill(2)}"


def get_place_of_supply(state_code: str) -> str:
    """Human-readable GST Place of Supply label for a 2-digit state code."""
    return INDIAN_STATE_CODES.get(state_code, f"State Code ({state_code})")


@dataclass(frozen=True)
class RoomGeometryMetrics:
    wall_area_sqft: Decimal
    ceiling_area_sqft: Decimal
    perimeter_ft: Decimal
    wardrobe_sqft: Decimal


@dataclass(frozen=True)
class WallAreaSpec:
    wall_id: str
    label: str
    side: str
    width_ft: Decimal
    height_ft: Decimal
    opening_deduction_sqft: Decimal
    net_area_sqft: Decimal


# Canonical 4-wall architectural definitions per room code (matches 3D layout 1-to-1)
ROOM_WALL_DEFINITIONS: dict[str, list[tuple[str, str, str, str, Decimal]]] = {
    # (wall_id, label, side, dim_axis ['length'|'width'], opening_sqft)
    "HALL": [
        ("hall_tv_wall", "TV Wall", "north", "length", Decimal("0.00")),
        ("hall_sofa_wall", "Sofa Wall", "south", "length", Decimal("22.00")),
        ("hall_window_wall", "Window Wall", "west", "width", Decimal("22.00")),
        ("hall_entry_wall", "Corridor Wall", "east", "width", Decimal("22.00")),
    ],
    "MAIN_DOOR": [
        ("main_door_entry_wall", "Entry Door Wall", "north", "length", Decimal("22.00")),
        ("main_door_outer_wall", "Outer Wall", "south", "length", Decimal("0.00")),
        ("main_door_left_wall", "Left Wall", "west", "width", Decimal("0.00")),
        ("main_door_console_wall", "Shoe Console Wall", "east", "width", Decimal("0.00")),
    ],
    "KITCHEN": [
        ("kitchen_back_wall", "Cabinet Wall", "north", "length", Decimal("0.00")),
        ("kitchen_south_wall", "Back Wall", "south", "length", Decimal("0.00")),
        ("kitchen_utility_wall", "Utility Wall", "west", "width", Decimal("14.00")),
        ("kitchen_entry_wall", "Entry Wall", "east", "width", Decimal("22.00")),
    ],
    "MASTER_BEDROOM": [
        ("bedroom_washroom_wall", "Washroom Wall", "north", "length", Decimal("20.00")),
        ("bedroom_headboard_wall", "Headboard Wall", "south", "length", Decimal("0.00")),
        ("bedroom_mirror_wall", "Mirror Wall", "west", "width", Decimal("22.00")),
        ("bedroom_wardrobe_wall", "Wardrobe Wall", "east", "width", Decimal("0.00")),
    ],
    "WASHROOM": [
        ("washroom_vanity_wall", "Vanity Wall", "north", "length", Decimal("0.00")),
        ("washroom_entry_wall", "Entry Wall", "south", "length", Decimal("18.00")),
        ("washroom_towel_wall", "Towel Wall", "west", "width", Decimal("0.00")),
        ("washroom_shower_wall", "Shower Wall", "east", "width", Decimal("0.00")),
    ],
}


def get_room_wall_specs(room: ProjectRoom) -> list[WallAreaSpec]:
    """Return exact Decimal area specs for each of the 4 walls in a room."""
    code = (room.room_code or "ROOM").upper()
    defs = ROOM_WALL_DEFINITIONS.get(code)
    if defs is None:
        prefix = code.lower()
        defs = [
            (f"{prefix}_north_wall", "North Wall", "north", "length", Decimal("0.00")),
            (f"{prefix}_south_wall", "South Wall", "south", "length", Decimal("20.00")),
            (f"{prefix}_west_wall", "West Wall", "west", "width", Decimal("0.00")),
            (f"{prefix}_east_wall", "East Wall", "east", "width", Decimal("0.00")),
        ]

    specs: list[WallAreaSpec] = []
    for wall_id, label, side, axis, opening in defs:
        span_ft = room.length_ft if axis == "length" else room.width_ft
        gross = q2(span_ft * room.height_ft)
        net = gross - opening
        if net < ZERO:
            net = ZERO
        specs.append(
            WallAreaSpec(
                wall_id=wall_id,
                label=label,
                side=side,
                width_ft=q2(span_ft),
                height_ft=q2(room.height_ft),
                opening_deduction_sqft=q2(opening),
                net_area_sqft=q2(net),
            )
        )
    return specs


@dataclass(frozen=True)
class GSTBreakdown:
    tax_type: TaxType
    taxable_amount: Decimal
    cgst_amount: Decimal
    sgst_amount: Decimal
    igst_amount: Decimal
    gst_total: Decimal
    grand_total: Decimal


def compute_room_metrics(room: ProjectRoom) -> RoomGeometryMetrics:
    """Compute exact Decimal wall, ceiling, perimeter, and wardrobe metrics."""
    gross_wall = TWO * (room.length_ft + room.width_ft) * room.height_ft
    net_wall = gross_wall - room.deduction_sqft
    if net_wall < ZERO:
        net_wall = ZERO

    ceiling = room.length_ft * room.width_ft
    perimeter = TWO * (room.length_ft + room.width_ft)
    wardrobe = room.wardrobe_sqft if room.wardrobe_sqft > ZERO else SHEET_SQFT

    return RoomGeometryMetrics(
        wall_area_sqft=q2(net_wall),
        ceiling_area_sqft=q2(ceiling),
        perimeter_ft=q2(perimeter),
        wardrobe_sqft=q2(wardrobe),
    )


def compute_option_qty_and_total(
    room: ProjectRoom,
    slot_category: OptionSlotCategory,
    unit_type: UnitType,
    locked_rate: Decimal,
) -> tuple[Decimal, Decimal]:
    """
    Calculate exact Decimal quantity and INR line_total for a slot option.

    - SQFT: net wall area (WALL), ceiling area (POP_CEILING), or wardrobe area (LAMINATE)
    - SHEET: ceil(surface_area / 32.00) for standard 8x4 ft sheets (exact Decimal ceil)
    - METER: room perimeter in ft * 0.3048
    - LUMPSUM: fixed quantity 1.00
    """
    metrics = compute_room_metrics(room)

    if unit_type == UnitType.LUMPSUM:
        qty = ONE
    elif unit_type == UnitType.METER:
        qty = q2(metrics.perimeter_ft * FT_TO_METER)
    elif unit_type == UnitType.SHEET:
        surface = (
            metrics.wardrobe_sqft
            if slot_category == OptionSlotCategory.LAMINATE
            else (
                metrics.ceiling_area_sqft
                if slot_category == OptionSlotCategory.POP_CEILING
                else metrics.wall_area_sqft
            )
        )
        sheets = max(1, math.ceil(surface / SHEET_SQFT))
        qty = Decimal(str(sheets)).quantize(TWO_DP)
    else:  # UnitType.SQFT
        if slot_category == OptionSlotCategory.POP_CEILING:
            qty = metrics.ceiling_area_sqft
        elif slot_category == OptionSlotCategory.LAMINATE:
            qty = metrics.wardrobe_sqft
        else:
            qty = metrics.wall_area_sqft

    line_total = q2(qty * locked_rate)
    return qty, line_total


def calculate_gst_breakdown(
    taxable_amount: Decimal,
    gst_amount: Decimal,
    studio_state_code: str,
    client_state_code: str,
) -> GSTBreakdown:
    """
    Split Indian GST into CGST + SGST (intra-state) or IGST (inter-state).
    Guarantees cgst + sgst == gst_total with zero rounding discrepancy.
    """
    taxable = q2(taxable_amount)
    gst_total = q2(gst_amount)

    if studio_state_code.strip() == client_state_code.strip():
        cgst = q2(gst_total / TWO)
        sgst = q2(gst_total - cgst)
        igst = ZERO
        tax_type = TaxType.CGST_SGST
    else:
        cgst = ZERO
        sgst = ZERO
        igst = gst_total
        tax_type = TaxType.IGST

    grand_total = q2(taxable + gst_total)
    return GSTBreakdown(
        tax_type=tax_type,
        taxable_amount=taxable,
        cgst_amount=cgst,
        sgst_amount=sgst,
        igst_amount=igst,
        gst_total=gst_total,
        grand_total=grand_total,
    )


def recalculate_version_totals(
    db: Session,
    studio: Studio,
    project: Project,
    version: ProjectVersion,
) -> BudgetHUDRead:
    """
    Recompute every slot option's `computed_qty` & `line_total` from current room
    dimensions, recalculate exact INR subtotal + GST + live_total + budget_delta,
    persist onto `project_versions`, and return a synced BudgetHUDRead payload.
    """
    # Ensure any newly added rooms/options in this session are visible to SQL queries
    db.flush()

    room_repo = TenantRepository(db, studio.id, ProjectRoom)
    opt_repo = TenantRepository(db, studio.id, VersionSlotOption)

    rooms = room_repo.list_all(
        ProjectRoom.version_id == version.id,
        order_by=ProjectRoom.display_order.asc(),
    )
    rooms_by_id = {r.id: r for r in rooms}

    options = opt_repo.list_all(VersionSlotOption.version_id == version.id)
    options_by_id = {o.id: o for o in options}
    wall_selected_by_room: dict[int, VersionSlotOption] = {}

    subtotal = ZERO
    gst_accumulator = ZERO

    # First pass: recompute standard room-level quantities and track base selected WALL per room
    for opt in options:
        room = rooms_by_id.get(opt.room_id)
        if room is None:
            continue
        qty, line_total = compute_option_qty_and_total(
            room=room,
            slot_category=opt.slot_category,
            unit_type=opt.unit_type,
            locked_rate=opt.locked_rate,
        )
        opt.computed_qty = qty
        opt.line_total = line_total

        if opt.is_selected and opt.slot_category == OptionSlotCategory.WALL:
            wall_selected_by_room[room.id] = opt

    # Second pass: accumulate totals, using exact per-wall SQFT pricing whenever a room
    # has per-wall material overrides in `room.wall_overrides`, plus any persisted FURNITURE items
    rc_repo = TenantRepository(db, studio.id, RateCardItem)
    furniture_rate_by_code = {
        item.item_code: item
        for item in rc_repo.list_all(
            RateCardItem.slot_category == SlotCategory.FURNITURE,
            RateCardItem.is_active == True,  # noqa: E712
        )
    }

    rooms_with_wall_overrides: set[int] = set()
    for room in rooms:
        overrides = room.wall_overrides or {}

        # Exact DECIMAL(12,2) pricing for room floor furniture (Dining Set & Accent Chair)
        furn_cfg = overrides.get("_furniture")
        if isinstance(furn_cfg, dict):
            for code_key in ("dining_item_code", "accent_item_code"):
                code = furn_cfg.get(code_key)
                rc_item = furniture_rate_by_code.get(code) if code else None
                if rc_item is not None and rc_item.unit_rate > ZERO:
                    subtotal += rc_item.unit_rate
                    gst_accumulator += q2(rc_item.unit_rate * (rc_item.gst_rate_pct / HUNDRED))

        has_material_override = any(
            not str(k).startswith("_")
            and isinstance(cfg, dict)
            and cfg.get("slot_option_id") is not None
            for k, cfg in overrides.items()
        )
        if not has_material_override:
            continue

        rooms_with_wall_overrides.add(room.id)
        base_wall_opt = wall_selected_by_room.get(room.id)
        for wall_spec in get_room_wall_specs(room):
            cfg = overrides.get(wall_spec.wall_id) or {}
            opt_id = cfg.get("slot_option_id")
            chosen_opt = options_by_id.get(int(opt_id)) if opt_id else base_wall_opt
            if chosen_opt is None:
                continue
            wall_line_total = q2(wall_spec.net_area_sqft * chosen_opt.locked_rate)
            subtotal += wall_line_total
            gst_accumulator += q2(wall_line_total * (chosen_opt.gst_rate_pct / HUNDRED))

    for opt in options:
        if not opt.is_selected:
            continue
        if (
            opt.slot_category == OptionSlotCategory.WALL
            and opt.room_id in rooms_with_wall_overrides
        ):
            # Already summed wall-by-wall above with exact per-wall SQFT
            continue
        subtotal += opt.line_total
        item_gst = q2(opt.line_total * (opt.gst_rate_pct / HUNDRED))
        gst_accumulator += item_gst

    # Add paid revision fee (taxed at studio default GST rate, SAC 998391)
    if version.revision_fee > ZERO:
        subtotal += version.revision_fee
        rev_gst = q2(version.revision_fee * (studio.default_gst_rate / HUNDRED))
        gst_accumulator += rev_gst

    gst_split = calculate_gst_breakdown(
        taxable_amount=subtotal,
        gst_amount=gst_accumulator,
        studio_state_code=studio.state_code,
        client_state_code=project.client_state_code,
    )

    budget_delta = q2(gst_split.grand_total - project.target_budget)

    version.subtotal = gst_split.taxable_amount
    version.cgst_total = gst_split.cgst_amount
    version.sgst_total = gst_split.sgst_amount
    version.igst_total = gst_split.igst_amount
    version.gst_total = gst_split.gst_total
    version.live_total = gst_split.grand_total
    version.budget_delta = budget_delta

    unverified = [r.display_name for r in rooms if not r.is_verified]
    budget_status = "OVER_BUDGET" if budget_delta > ZERO else "WITHIN_BUDGET"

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


def match_top_template_options(
    rate_card_items: Sequence[RateCardItem],
    slot_category: OptionSlotCategory,
    preference_hint: str | None = None,
    style_keywords: Sequence[str] | None = None,
    limit: int = 6,
) -> list[tuple[RateCardItem, Decimal]]:
    """
    Score studio rate_card_items for Top 5–6 Template Matching per slot.
    Returns list of `(RateCardItem, match_score_decimal)` ordered highest first.
    """
    target_cat = SlotCategory(slot_category.value)
    candidates = [
        item
        for item in rate_card_items
        if item.is_active and item.slot_category == target_cat
    ]
    if not candidates:
        return []

    tokens: set[str] = set()
    if preference_hint:
        tokens.update(w.lower() for w in preference_hint.replace(",", " ").split() if len(w) > 2)
    if style_keywords:
        for kw in style_keywords:
            tokens.update(w.lower() for w in kw.replace(",", " ").split() if len(w) > 2)

    exact_hint = (preference_hint or "").strip().upper()
    scored: list[tuple[RateCardItem, Decimal]] = []
    for idx, item in enumerate(candidates):
        if exact_hint and item.item_code.upper() == exact_hint:
            scored.append((item, Decimal("99.50")))
            continue
        haystack = " ".join(
            filter(
                None,
                [
                    item.item_code.lower(),
                    item.name.lower(),
                    (item.description or "").lower(),
                    str((item.material_meta or {}).get("finish_label", "")).lower(),
                    str((item.material_meta or {}).get("pattern", "")).lower(),
                ],
            )
        )
        score = Decimal("78.00") - Decimal(str(idx * 2))
        for tok in tokens:
            if tok in haystack:
                score += Decimal("8.50")
        score = min(Decimal("99.00"), max(Decimal("55.00"), q2(score)))
        scored.append((item, score))

    scored.sort(key=lambda pair: (-pair[1], pair[0].unit_rate))
    return scored[:limit]
