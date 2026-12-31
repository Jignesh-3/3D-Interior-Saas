"""
Gemini Hinglish/English Call-to-Draft & Mumbai Site Photo Analyzer.

Uses the current `google-genai` Interactions API (`client.interactions.create`)
with `gemini-4-hydrogen` and strict Pydantic JSON schema structured output.

Graceful Local Fallback:
When `GEMINI_API_KEY` is not yet set in `.env` (or `google-genai` is not
installed), automatically uses a deterministic Hinglish/English heuristic parser
so all API endpoints remain 100% testable until you paste your Gemini API key.
"""

from __future__ import annotations

import base64
import io
import logging
import re
import time
from decimal import Decimal
from typing import Any

from database import settings
from models import PhotoTag
from schemas import (
    AICallDraftPayload,
    AICallRoomDraft,
    RoomPhotoAIAnnotation,
    VisionFlatDraftPayload,
    VisionPhotoMapping,
    VisionRoomEstimate,
)

logger = logging.getLogger(__name__)

CALL_SYSTEM_INSTRUCTION = (
    "You are a senior Mumbai residential interior design estimator. "
    "Analyze client discovery calls in English, Hindi, or Hinglish and extract "
    "structured room requirements for a parametric 3D walkthrough. "
    "Use standard room_code values from: MAIN_DOOR, HALL, KITCHEN, MASTER_BEDROOM, "
    "WASHROOM, BEDROOM_2, BALCONY. Always provide realistic Mumbai flat dimensions "
    "in feet (Decimal values) and capture any mentioned wall, POP ceiling, or "
    "laminate/wardrobe preferences plus site constraints (beams, columns, offsets)."
)

PHOTO_SYSTEM_INSTRUCTION = (
    "You are a Mumbai interior site-inspection specialist analyzing a flat room photo. "
    "Identify structural beams, protruding columns, wall offsets, switchboards, windows, "
    "or plumbing shafts that affect POP false ceiling drop, wall area deductions, or "
    "wardrobe/laminate placement. Return strict JSON conforming to the schema."
)

VISION_ROOM_DRAFT_SYSTEM_INSTRUCTION = (
    "You are a senior Mumbai residential interior architect and site estimator. "
    "Analyze multiple real flat photographs (and any optional client/site notes) to draft "
    "a parametric 3D flat layout and starter material specification. "
    "For each detected room using room_type from [MAIN_DOOR, HALL, KITCHEN, MASTER_BEDROOM, WASHROOM]:\n"
    "1. Estimate realistic Mumbai apartment length_ft, width_ft, height_ft, wardrobe_sqft, and "
    "beam_window_deduction_sqft (as numeric decimals in feet / sq ft), clearly marking them as estimates.\n"
    "2. Write plain-English site_notes listing visible RCC beams, protruding columns, switchboards, "
    "AC piping, window sills, plumbing shafts, and any existing furniture (sofa, dining table, bed) "
    "that appears worth keeping.\n"
    "3. Populate missing_info_flags with concrete tape-measure verification warnings (e.g. beam drop height, "
    "obscured counter length, hidden corners).\n"
    "4. Select starter material item_codes strictly from the provided studio rate_card_items catalog for "
    "wall_style, ceiling_type, laminate_style, plus lighting_mode from [warm_cove, spotlights, pendant, evening] "
    "and furniture_preset (use 'keep_existing' if the room already shows a usable sofa/dining/bed, or a matching "
    "FURN-DINING-* item_code when bare/unfurnished).\n"
    "5. Map every input photo (by 0-based photo_index) in photo_mappings with its room_type and best PhotoTag "
    "from [BEAM, COLUMN, WINDOW, PLUMBING, OFFSET, SWITCHBOARD, GENERAL].\n"
    "6. HARD SAFETY RULE: Always set is_verified to false for every room."
)


GEMINI_TIMEOUT_SECONDS = 40.0
MAX_VISION_IMAGE_WIDTH = 1280


def _has_live_gemini_key() -> bool:
    key = (settings.GEMINI_API_KEY or "").strip()
    return bool(key) and key != "PASTE_YOUR_GEMINI_API_KEY_HERE"


def _get_genai_client() -> Any | None:
    if not _has_live_gemini_key():
        return None
    try:
        from google import genai
    except ImportError:
        logger.warning("google-genai package not installed; using local fallback parser.")
        return None
    return genai.Client(
        api_key=settings.GEMINI_API_KEY.strip(),
        http_options={"timeout": int(GEMINI_TIMEOUT_SECONDS * 1000)},
    )


def _resize_image_for_vision(
    image_bytes: bytes,
    mime_type: str = "image/jpeg",
    max_width: int = MAX_VISION_IMAGE_WIDTH,
) -> tuple[bytes, str]:
    """
    Downscale large phone/camera photos to max width ~1280px (JPEG q=82) before
    base64-encoding for Gemini Vision so requests stay small and fast.
    Gracefully returns original bytes if Pillow is unavailable or image is tiny.
    """
    try:
        from PIL import Image, ImageOps
    except ImportError:
        return image_bytes, mime_type or "image/jpeg"

    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            w, h = img.size
            needs_resize = w > max_width
            needs_compress = len(image_bytes) > 350_000
            if not needs_resize and not needs_compress:
                return image_bytes, mime_type or "image/jpeg"

            if needs_resize:
                new_h = max(1, int(round(h * (max_width / float(w)))))
                img = img.resize((max_width, new_h), Image.Resampling.LANCZOS)

            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            elif img.mode == "L":
                img = img.convert("RGB")

            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=82, optimize=True)
            resized = buf.getvalue()
            return resized, "image/jpeg"
    except Exception:
        return image_bytes, mime_type or "image/jpeg"


def _fallback_parse_call(
    transcript: str | None,
    flat_type_hint: str,
    target_budget: Decimal | None,
) -> AICallDraftPayload:
    """Deterministic Hinglish/English fallback parser for offline/pre-API-key testing."""
    text = (transcript or "").lower()

    # Detect flat type
    flat_type = flat_type_hint or "2BHK"
    if "3bhk" in text or "3 bhk" in text:
        flat_type = "3BHK"
    elif "1bhk" in text or "1 bhk" in text:
        flat_type = "1BHK"
    elif "2bhk" in text or "2 bhk" in text:
        flat_type = "2BHK"

    # Extract budget in lakhs if present (e.g. "5 lakh", "4.5 lac")
    inferred_budget = target_budget
    lakh_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|lac|lacs|l\b)", text)
    if lakh_match:
        inferred_budget = (Decimal(lakh_match.group(1)) * Decimal("100000.00")).quantize(
            Decimal("0.01")
        )

    # Extract style keywords
    keyword_bank = [
        "warm", "matte", "glossy", "acrylic", "cove", "fluted", "teak",
        "walnut", "oak", "sage", "stucco", "venetian", "charcoal", "minimal",
        "profile", "coffered", "suede", "linen", "concrete", "rafter",
    ]
    found_keywords = [kw for kw in keyword_bank if kw in text]

    def _find_dims(room_keywords: list[str], default_l: str, default_w: str) -> tuple[Decimal, Decimal]:
        for kw in room_keywords:
            pattern = rf"{kw}[^.\n]{{0,45}}?(\d{{1,2}}(?:\.\d)?)\s*(?:x|by|\*)\s*(\d{{1,2}}(?:\.\d)?)"
            match = re.search(pattern, text)
            if match:
                return (
                    Decimal(match.group(1)).quantize(Decimal("0.01")),
                    Decimal(match.group(2)).quantize(Decimal("0.01")),
                )
        return Decimal(default_l), Decimal(default_w)

    hall_l, hall_w = _find_dims(["hall", "living"], "16.00", "11.00")
    kit_l, kit_w = _find_dims(["kitchen", "rasoi"], "10.00", "8.00")
    bed_l, bed_w = _find_dims(["master", "bedroom"], "13.00", "11.00")
    bath_l, bath_w = _find_dims(["washroom", "bathroom", "toilet"], "7.50", "5.00")

    wall_pref = "fluted teak" if "fluted" in text else ("sage stucco" if "sage" in text else "matte ivory")
    pop_pref = "warm cove" if "cove" in text else ("profile linear" if "profile" in text else "plain gypsum")
    lam_pref = "champagne acrylic" if ("acrylic" in text or "glossy" in text) else ("walnut" if "walnut" in text else "nordic oak")

    rooms = [
        AICallRoomDraft(
            room_code="MAIN_DOOR",
            display_name="Main Door Foyer",
            length_ft=Decimal("6.00"),
            width_ft=Decimal("5.00"),
            height_ft=Decimal("9.50"),
            wardrobe_sqft=Decimal("28.00"),
            deduction_sqft=Decimal("24.00"),
            wall_preference="fluted teak" if "fluted" in text else wall_pref,
            ceiling_preference="minimal cornice",
            laminate_preference="walnut",
            site_notes="AI draft — verify safety door swing & DB box clearance on site.",
        ),
        AICallRoomDraft(
            room_code="HALL",
            display_name="Living Hall",
            length_ft=hall_l,
            width_ft=hall_w,
            height_ft=Decimal("9.50"),
            wardrobe_sqft=Decimal("55.00"),
            deduction_sqft=Decimal("48.00"),
            wall_preference=wall_pref,
            ceiling_preference=pop_pref,
            laminate_preference=lam_pref,
            site_notes="AI draft — verify RCC ceiling beam drop & TV switchboard layout.",
        ),
        AICallRoomDraft(
            room_code="KITCHEN",
            display_name="Modular Kitchen",
            length_ft=kit_l,
            width_ft=kit_w,
            height_ft=Decimal("9.50"),
            wardrobe_sqft=Decimal("88.00"),
            deduction_sqft=Decimal("36.00"),
            wall_preference="matte washable",
            ceiling_preference="plain gypsum",
            laminate_preference="champagne acrylic" if ("acrylic" in text or "glossy" in text) else "olive sage matte",
            site_notes="AI draft — verify granite counter length, loft height & gas line offset.",
        ),
        AICallRoomDraft(
            room_code="MASTER_BEDROOM",
            display_name="Master Bedroom",
            length_ft=bed_l,
            width_ft=bed_w,
            height_ft=Decimal("9.50"),
            wardrobe_sqft=Decimal("96.00"),
            deduction_sqft=Decimal("32.00"),
            wall_preference="sage stucco" if "sage" in text else wall_pref,
            ceiling_preference="coffered tray" if "coffered" in text else pop_pref,
            laminate_preference="frosty white suede",
            site_notes="AI draft — verify corner column protrusion behind wardrobe wall.",
        ),
        AICallRoomDraft(
            room_code="WASHROOM",
            display_name="Master Washroom",
            length_ft=bath_l,
            width_ft=bath_w,
            height_ft=Decimal("8.50"),
            wardrobe_sqft=Decimal("18.00"),
            deduction_sqft=Decimal("18.00"),
            wall_preference="venetian plaster",
            ceiling_preference="plain gypsum",
            laminate_preference="concrete grey",
            site_notes="AI draft — verify plumbing shaft offset & vanity width.",
        ),
    ]

    summary_excerpt = (transcript or "Standard Mumbai residential flat discovery call.").strip()
    if len(summary_excerpt) > 220:
        summary_excerpt = summary_excerpt[:217] + "..."

    return AICallDraftPayload(
        flat_type=flat_type,
        inferred_budget_inr=inferred_budget,
        style_keywords=found_keywords or ["contemporary", "warm", "matte"],
        summary=f"[{flat_type} Draft] {summary_excerpt}",
        rooms=rooms,
    )


def analyze_discovery_call(
    *,
    transcript: str | None = None,
    audio_bytes: bytes | None = None,
    audio_mime_type: str | None = None,
    flat_type_hint: str = "2BHK",
    target_budget: Decimal | None = None,
) -> tuple[AICallDraftPayload, str]:
    """
    Parse Hinglish/English call audio and/or transcript into a strictly validated
    `AICallDraftPayload`. Returns `(payload, provider_mode)`.
    """
    client = _get_genai_client()
    if client is None:
        return (
            _fallback_parse_call(transcript, flat_type_hint, target_budget),
            "fallback_local_parser",
        )

    input_blocks: list[dict[str, Any]] = []
    if audio_bytes:
        audio_b64 = base64.b64encode(audio_bytes).decode("ascii")
        input_blocks.append(
            {
                "type": "audio",
                "data": audio_b64,
                "mime_type": audio_mime_type or "audio/mp3",
            }
        )

    prompt_lines = [
        f"Flat type hint: {flat_type_hint}",
        f"Client stated budget (INR): {target_budget if target_budget is not None else 'Not provided'}",
    ]
    if transcript:
        prompt_lines.append(f"Discovery call transcript:\n{transcript}")
    else:
        prompt_lines.append(
            "Transcribe and analyze the attached Hinglish/English discovery call audio."
        )
    prompt_lines.append(
        "Extract rooms (MAIN_DOOR, HALL, KITCHEN, MASTER_BEDROOM, WASHROOM), "
        "estimated dimensions in feet, finish preferences, and a concise summary."
    )
    input_blocks.append({"type": "text", "text": "\n\n".join(prompt_lines)})

    t0 = time.perf_counter()
    print(f"[Gemini Call] Calling Gemini ({settings.GEMINI_MODEL}) for discovery call analysis...", flush=True)
    try:
        interaction = client.interactions.create(
            model=settings.GEMINI_MODEL,
            system_instruction=CALL_SYSTEM_INSTRUCTION,
            input=input_blocks,
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": AICallDraftPayload.model_json_schema(),
            },
            timeout=GEMINI_TIMEOUT_SECONDS,
            store=False,
        )
        raw_text = interaction.output_text
        if not raw_text:
            raise ValueError("Gemini returned empty output_text.")
        payload = AICallDraftPayload.model_validate_json(raw_text)
        print(f"[Gemini Call] Done in {time.perf_counter() - t0:.2f}s", flush=True)
        return payload, f"gemini:{settings.GEMINI_MODEL}"
    except Exception as exc:
        elapsed = time.perf_counter() - t0
        print(f"[Gemini Call] Failed after {elapsed:.2f}s ({type(exc).__name__}: {exc}) — using fallback.", flush=True)
        logger.warning("Gemini call analysis failed (%s); falling back to local parser.", exc)
        return (
            _fallback_parse_call(transcript, flat_type_hint, target_budget),
            "fallback_after_error",
        )


def _fallback_photo_annotation(
    room_name: str,
    user_tag: PhotoTag,
    caption: str | None,
) -> RoomPhotoAIAnnotation:
    tag_guidance = {
        PhotoTag.BEAM: (
            ["Exposed RCC ceiling beam"],
            "Measure beam drop depth carefully before finalizing POP false ceiling level.",
            Decimal("6.00"),
        ),
        PhotoTag.COLUMN: (
            ["Protruding structural RCC column"],
            "Account for column notch when planning wardrobe carcass depth and laminate sheets.",
            Decimal("8.00"),
        ),
        PhotoTag.OFFSET: (
            ["Irregular wall offset / niche"],
            "Verify offset width on both ends; wall paneling/laminate may require scribing.",
            Decimal("4.50"),
        ),
        PhotoTag.SWITCHBOARD: (
            ["Existing electrical switchboard / DB box"],
            "Mark switchboard cutout coordinates before WPC louver or laminate installation.",
            Decimal("2.00"),
        ),
        PhotoTag.WINDOW: (
            ["Window opening & sill ledge"],
            "Deduct window aperture area from gross wall painting/paneling sqft.",
            Decimal("16.00"),
        ),
        PhotoTag.PLUMBING: (
            ["Plumbing shaft / water outlet point"],
            "Ensure waterproof BWP plywood near plumbing line and leave trap-door access.",
            Decimal("4.00"),
        ),
        PhotoTag.GENERAL: (
            ["General room elevation captured"],
            None,
            Decimal("0.00"),
        ),
    }
    features, warning, deduction = tag_guidance.get(
        user_tag, tag_guidance[PhotoTag.GENERAL]
    )
    return RoomPhotoAIAnnotation(
        detected_features=features,
        suggested_tag=user_tag,
        beam_or_column_warning=warning,
        suggested_deduction_sqft=deduction,
        notes=caption or f"Site photo logged for {room_name} ({user_tag.value}).",
    )


def analyze_room_site_photo(
    *,
    image_bytes: bytes,
    mime_type: str,
    room_name: str,
    user_tag: PhotoTag = PhotoTag.GENERAL,
    caption: str | None = None,
) -> tuple[RoomPhotoAIAnnotation, str]:
    """Analyze a Mumbai flat site photo for beams, columns, offsets, and switchboards."""
    client = _get_genai_client()
    if client is None:
        return (
            _fallback_photo_annotation(room_name, user_tag, caption),
            "fallback_local_analyzer",
        )

    resized_bytes, resized_mime = _resize_image_for_vision(
        image_bytes, mime_type or "image/jpeg"
    )
    img_b64 = base64.b64encode(resized_bytes).decode("ascii")
    prompt = (
        f"Room: {room_name}\n"
        f"Designer tag: {user_tag.value}\n"
        f"Designer caption: {caption or 'None'}\n"
        "Inspect this Mumbai flat site photo and report beams, columns, wall offsets, "
        "switchboards, windows, or plumbing constraints affecting interior execution."
    )

    t0 = time.perf_counter()
    print(
        f"[Gemini Vision] Calling Gemini Vision ({settings.GEMINI_MODEL}) for single photo "
        f"({len(resized_bytes) / 1024:.1f} KB)...",
        flush=True,
    )
    try:
        interaction = client.interactions.create(
            model=settings.GEMINI_MODEL,
            system_instruction=PHOTO_SYSTEM_INSTRUCTION,
            input=[
                {
                    "type": "image",
                    "data": img_b64,
                    "mime_type": resized_mime,
                },
                {"type": "text", "text": prompt},
            ],
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": RoomPhotoAIAnnotation.model_json_schema(),
            },
            timeout=GEMINI_TIMEOUT_SECONDS,
            store=False,
        )
        raw_text = interaction.output_text
        if not raw_text:
            raise ValueError("Gemini returned empty output_text for photo analysis.")
        result = RoomPhotoAIAnnotation.model_validate_json(raw_text)
        print(f"[Gemini Vision] Done in {time.perf_counter() - t0:.2f}s", flush=True)
        return result, f"gemini:{settings.GEMINI_MODEL}"
    except Exception as exc:
        elapsed = time.perf_counter() - t0
        print(f"[Gemini Vision] Failed after {elapsed:.2f}s ({type(exc).__name__}: {exc}) — using fallback.", flush=True)
        logger.warning("Gemini photo analysis failed (%s); falling back to tag heuristics.", exc)
        return (
            _fallback_photo_annotation(room_name, user_tag, caption),
            "fallback_after_error",
        )


# -----------------------------------------------------------------------------
# Multimodal Vision Room-Draft Analyzer (Photos -> Parametric 3D Flat Draft)
# -----------------------------------------------------------------------------
ROOM_DEFAULTS_MUMBAI: dict[str, dict[str, Any]] = {
    "MAIN_DOOR": {
        "label": "Main Door Foyer",
        "length_ft": Decimal("6.00"),
        "width_ft": Decimal("5.00"),
        "height_ft": Decimal("9.50"),
        "wardrobe_sqft": Decimal("24.00"),
        "deduction_sqft": Decimal("22.00"),
        "wall_style": "WALL-WPC-FLUTED",
        "ceiling_type": "POP-MINIMAL-CORNICE",
        "laminate_style": "LAM-WALNUT-FLUTE",
        "lighting_mode": "spotlights",
        "furniture_preset": "keep_existing",
        "default_notes": "Estimated from entry photos — verify main door frame clearance, safety grill swing, and DB box cutout.",
        "default_flags": [
            "Tape-measure verification needed for main door frame width & safety door swing",
            "Verify electrical DB box & intercom switchboard coordinates",
        ],
    },
    "HALL": {
        "label": "Living Hall",
        "length_ft": Decimal("16.50"),
        "width_ft": Decimal("11.00"),
        "height_ft": Decimal("9.50"),
        "wardrobe_sqft": Decimal("48.00"),
        "deduction_sqft": Decimal("42.00"),
        "wall_style": "WALL-ROYALE-MATTE",
        "ceiling_type": "POP-WARM-COVE",
        "laminate_style": "LAM-NATURAL-OAK",
        "lighting_mode": "warm_cove",
        "furniture_preset": "FURN-DINING-4SEATER",
        "default_notes": "Estimated from living hall photos — check overhead RCC beam drop height, balcony/window sill width, AC copper drain routing, and TV wall switchboards.",
        "default_flags": [
            "Tape-measure verification needed for overhead RCC beam drop height",
            "Verify exact window/balcony opening deduction and AC piping chase",
        ],
    },
    "KITCHEN": {
        "label": "Modular Kitchen",
        "length_ft": Decimal("10.00"),
        "width_ft": Decimal("8.00"),
        "height_ft": Decimal("9.50"),
        "wardrobe_sqft": Decimal("86.00"),
        "deduction_sqft": Decimal("34.00"),
        "wall_style": "WALL-ROYALE-MATTE",
        "ceiling_type": "POP-PLAIN-GYPSUM",
        "laminate_style": "LAM-CHAMPAGNE-ACRYLIC",
        "lighting_mode": "spotlights",
        "furniture_preset": "keep_existing",
        "default_notes": "Estimated from kitchen photos — verify existing granite counter run, sink/plumbing trap points, PNG gas pipeline routing, and loft clearance.",
        "default_flags": [
            "Exact kitchen counter run & sink plumbing offset obscured — verify on site",
            "Confirm chimney duct exit diameter and overhead loft beam clearance",
        ],
    },
    "MASTER_BEDROOM": {
        "label": "Master Bedroom",
        "length_ft": Decimal("13.00"),
        "width_ft": Decimal("11.00"),
        "height_ft": Decimal("9.50"),
        "wardrobe_sqft": Decimal("92.00"),
        "deduction_sqft": Decimal("30.00"),
        "wall_style": "WALL-SAGE-STUCCO",
        "ceiling_type": "POP-COFFERED-TRAY",
        "laminate_style": "LAM-FROSTY-SUEDE",
        "lighting_mode": "warm_cove",
        "furniture_preset": "keep_existing",
        "default_notes": "Estimated from bedroom photos — verify corner RCC column protrusion along wardrobe wall, split-AC drain pipe, and bedside switchboards.",
        "default_flags": [
            "Tape-measure verification needed for wardrobe niche depth & corner column",
            "Confirm bed headboard wall clearance and AC indoor unit mount height",
        ],
    },
    "WASHROOM": {
        "label": "Master Washroom",
        "length_ft": Decimal("7.50"),
        "width_ft": Decimal("5.00"),
        "height_ft": Decimal("8.50"),
        "wardrobe_sqft": Decimal("18.00"),
        "deduction_sqft": Decimal("18.00"),
        "wall_style": "WALL-VENETIAN-PLASTER",
        "ceiling_type": "POP-PLAIN-GYPSUM",
        "laminate_style": "LAM-CONCRETE-GREY",
        "lighting_mode": "spotlights",
        "furniture_preset": "keep_existing",
        "default_notes": "Estimated from washroom photos — verify plumbing shaft enclosure, wet/dry partition glass width, geyser points, and vanity basin outlet.",
        "default_flags": [
            "Verify plumbing shaft offset & wet-area floor trap slope before ordering glass partition",
        ],
    },
}


def _infer_room_type_from_text(text: str) -> str | None:
    lower = (text or "").lower()
    if any(k in lower for k in ("kitchen", "rasoi", "counter", "chimney", "hob", "pantry")):
        return "KITCHEN"
    if any(k in lower for k in ("washroom", "bathroom", "toilet", "vanity", "shower", "bath")):
        return "WASHROOM"
    if any(k in lower for k in ("master", "bedroom", "bed", "wardrobe", "cupboard")):
        return "MASTER_BEDROOM"
    if any(k in lower for k in ("main_door", "main door", "foyer", "entry", "entrance", "shoe")):
        return "MAIN_DOOR"
    if any(k in lower for k in ("hall", "living", "sofa", "dining", "lounge", "tv")):
        return "HALL"
    return None


def _infer_photo_tag_from_text(text: str) -> tuple[PhotoTag, list[str]]:
    lower = (text or "").lower()
    if any(k in lower for k in ("beam", "ceiling", "lintel", "drop")):
        return PhotoTag.BEAM, ["Visible RCC ceiling beam / soffit drop"]
    if any(k in lower for k in ("column", "pillar", "corner_col")):
        return PhotoTag.COLUMN, ["Protruding structural RCC column"]
    if any(k in lower for k in ("window", "balcony", "sill", "french")):
        return PhotoTag.WINDOW, ["Window aperture & sill projection"]
    if any(k in lower for k in ("plumb", "pipe", "sink", "shaft", "drain", "geyser", "washroom", "kitchen")):
        return PhotoTag.PLUMBING, ["Plumbing line / water outlet / shaft"]
    if any(k in lower for k in ("switch", "db", "electric", "socket", "ac")):
        return PhotoTag.SWITCHBOARD, ["Existing electrical switchboard / AC point"]
    if any(k in lower for k in ("offset", "niche", "duct", "ledge")):
        return PhotoTag.OFFSET, ["Wall offset / recess niche"]
    return PhotoTag.GENERAL, ["Room elevation & spatial proportions captured"]


def _fallback_analyze_room_photos(
    *,
    images: list[dict[str, Any]],
    notes: str | None = None,
    room_type_override: str | None = None,
    flat_type_hint: str = "2BHK",
    include_full_flat_defaults: bool = False,
) -> VisionFlatDraftPayload:
    """
    Deterministic Mumbai flat Vision analyzer fallback when `GEMINI_API_KEY` is blank.
    Always forces `is_verified = False` and emits realistic Mumbai room estimates,
    beam/window deductions, starter rate-card IDs, and photo-to-room tags.
    """
    notes_lower = (notes or "").lower()
    override_norm = (
        room_type_override.strip().upper().replace(" ", "_")
        if room_type_override and room_type_override.strip()
        else None
    )
    if override_norm in ("AUTO", "ALL", "NONE"):
        override_norm = None

    # Style hints from optional notes
    wall_override = (
        "WALL-WPC-FLUTED"
        if "fluted" in notes_lower or "teak" in notes_lower
        else ("WALL-SAGE-STUCCO" if "sage" in notes_lower or "limewash" in notes_lower else None)
    )
    pop_override = (
        "POP-WOOD-RAFTER"
        if "rafter" in notes_lower
        else ("POP-WARM-COVE" if "cove" in notes_lower else ("POP-COFFERED-TRAY" if "coffer" in notes_lower else None))
    )
    lam_override = (
        "LAM-CHAMPAGNE-ACRYLIC"
        if "acrylic" in notes_lower or "gloss" in notes_lower
        else ("LAM-WALNUT-FLUTE" if "walnut" in notes_lower else None)
    )
    keep_existing_furniture = any(
        k in notes_lower
        for k in ("keep existing", "already own", "existing sofa", "existing dining", "furnished", "keep sofa", "keep dining")
    )

    # Distribute generic filenames cleanly across common flat zones
    auto_cycle = ["HALL", "KITCHEN", "MASTER_BEDROOM", "WASHROOM", "MAIN_DOOR"]
    photo_mappings: list[VisionPhotoMapping] = []
    detected_room_order: list[str] = []
    room_photo_tags: dict[str, set[PhotoTag]] = {}

    for idx, img in enumerate(images):
        fname = str(img.get("filename") or f"photo_{idx + 1}.jpg")
        combined_hint = f"{fname} {notes or ''}"

        if override_norm:
            rt = override_norm
        else:
            inferred_from_name = _infer_room_type_from_text(fname)
            if inferred_from_name:
                rt = inferred_from_name
            elif len(images) == 1 and _infer_room_type_from_text(notes or ""):
                rt = _infer_room_type_from_text(notes or "") or "HALL"
            else:
                rt = auto_cycle[idx % len(auto_cycle)]

        tag, features = _infer_photo_tag_from_text(fname if _infer_photo_tag_from_text(fname)[0] != PhotoTag.GENERAL else combined_hint)
        if tag == PhotoTag.GENERAL and idx == 0 and rt == "HALL":
            tag = PhotoTag.BEAM
            features = ["Overhead ceiling soffit / potential RCC beam line", "Natural window daylight edge"]
        elif tag == PhotoTag.GENERAL and rt == "KITCHEN":
            tag = PhotoTag.PLUMBING
            features = ["Countertop & under-sink plumbing zone"]
        elif tag == PhotoTag.GENERAL and rt == "MASTER_BEDROOM":
            tag = PhotoTag.COLUMN
            features = ["Corner structural column / wardrobe wall recess"]
        elif tag == PhotoTag.GENERAL and rt == "WASHROOM":
            tag = PhotoTag.PLUMBING
            features = ["Sanitary & plumbing shaft alignment"]

        if rt not in detected_room_order:
            detected_room_order.append(rt)
        room_photo_tags.setdefault(rt, set()).add(tag)

        photo_mappings.append(
            VisionPhotoMapping(
                photo_index=idx,
                room_type=rt,
                photo_tag=tag,
                caption=f"Auto-tagged from {fname} ({tag.value})",
                detected_features=features,
            )
        )

    if not detected_room_order:
        detected_room_order = ["HALL"]

    # When creating a brand-new flat from photos, ensure a navigable core flat if multiple photos uploaded
    if include_full_flat_defaults and override_norm is None and len(detected_room_order) < 2:
        for extra in ("HALL", "KITCHEN", "MASTER_BEDROOM"):
            if extra not in detected_room_order:
                detected_room_order.append(extra)

    rooms: list[VisionRoomEstimate] = []
    overall_flags: list[str] = [
        "All dimensions are Vision estimates — confirm every room with a laser/tape measure before OTP Hard Lock.",
    ]

    for rt in detected_room_order:
        base = ROOM_DEFAULTS_MUMBAI.get(rt, ROOM_DEFAULTS_MUMBAI["HALL"])
        tags = room_photo_tags.get(rt, set())

        deduction = Decimal(str(base["deduction_sqft"]))
        extra_obs: list[str] = []
        flags = list(base["default_flags"])

        if PhotoTag.BEAM in tags:
            deduction += Decimal("6.00")
            extra_obs.append("RCC ceiling beam visible — check POP drop clearance")
        if PhotoTag.COLUMN in tags:
            deduction += Decimal("8.00")
            extra_obs.append("Corner RCC column protrusion noted")
        if PhotoTag.WINDOW in tags:
            deduction += Decimal("14.00")
            extra_obs.append("Large window/balcony opening deducted")
        if PhotoTag.PLUMBING in tags:
            extra_obs.append("Plumbing/drain outlet lines flagged for waterproof BWP ply")
        if PhotoTag.SWITCHBOARD in tags:
            extra_obs.append("Existing switchboards & AC wiring need flush cutouts")

        note_parts = [base["default_notes"]]
        if extra_obs:
            note_parts.append("Observed: " + "; ".join(extra_obs) + ".")
        if notes and notes.strip():
            note_parts.append(f"Client/site note: {notes.strip()[:180]}")

        furn_preset = (
            "keep_existing"
            if (keep_existing_furniture or rt != "HALL")
            else base["furniture_preset"]
        )
        if rt == "HALL" and keep_existing_furniture:
            note_parts.append("Existing living/dining furniture detected — dining set defaulted to Keep Existing (₹0).")

        rooms.append(
            VisionRoomEstimate(
                room_type=rt,
                label=base["label"],
                length_ft=base["length_ft"],
                width_ft=base["width_ft"],
                height_ft=base["height_ft"],
                wardrobe_sqft=base["wardrobe_sqft"],
                beam_window_deduction_sqft=deduction.quantize(Decimal("0.01")),
                site_notes=" ".join(note_parts),
                missing_info_flags=flags,
                wall_style=wall_override if rt == "HALL" and wall_override else base["wall_style"],
                ceiling_type=pop_override if rt in ("HALL", "MASTER_BEDROOM") and pop_override else base["ceiling_type"],
                laminate_style=lam_override if rt in ("KITCHEN", "MASTER_BEDROOM") and lam_override else base["laminate_style"],
                lighting_mode=base["lighting_mode"],
                furniture_preset=furn_preset,
                is_verified=False,
            )
        )

    if any(r.room_type == "KITCHEN" for r in rooms):
        overall_flags.append("Kitchen platform length & concealed plumbing points require physical tape check.")

    summary = (
        f"[Vision Photo Draft · {flat_type_hint}] Inspected {len(images)} site photo(s) across "
        f"{len(rooms)} room(s): {', '.join(r.label for r in rooms)}. "
        f"Estimated dimensions, beam/window deductions, and starter finishes generated; "
        f"all rooms flagged unverified for mandatory tape-measure check."
    )

    return VisionFlatDraftPayload(
        flat_type=flat_type_hint,
        summary=summary,
        overall_missing_info_flags=overall_flags,
        rooms=rooms,
        photo_mappings=photo_mappings,
    )


def analyze_room_photos(
    *,
    images: list[dict[str, Any]],
    notes: str | None = None,
    room_type_override: str | None = None,
    available_rate_cards: list[dict[str, Any]] | None = None,
    flat_type_hint: str = "2BHK",
    include_full_flat_defaults: bool = False,
) -> tuple[VisionFlatDraftPayload, str]:
    """
    Multimodal Gemini Vision Room-Draft Analyzer.

    Accepts 1..N uploaded room photos + optional notes/transcript + studio rate-card catalog,
    calls `gemini-4-hydrogen` via the `google-genai` Interactions API with strict Pydantic JSON
    schema output, and falls back gracefully to a deterministic local analyzer when
    `GEMINI_API_KEY` is blank or unavailable.
    """
    if not images:
        raise ValueError("At least one room photo is required for Vision analysis.")

    client = _get_genai_client()
    if client is None:
        return (
            _fallback_analyze_room_photos(
                images=images,
                notes=notes,
                room_type_override=room_type_override,
                flat_type_hint=flat_type_hint,
                include_full_flat_defaults=include_full_flat_defaults,
            ),
            "fallback_local_vision",
        )

    input_blocks: list[dict[str, Any]] = []
    total_resized_bytes = 0
    for idx, img in enumerate(images):
        raw_bytes = img["bytes"]
        mime = img.get("mime_type") or "image/jpeg"
        fname = img.get("filename") or f"photo_{idx + 1}.jpg"
        resized_bytes, resized_mime = _resize_image_for_vision(raw_bytes, mime)
        total_resized_bytes += len(resized_bytes)
        input_blocks.append(
            {"type": "text", "text": f"Photo index {idx} (filename: {fname}):"}
        )
        input_blocks.append(
            {
                "type": "image",
                "data": base64.b64encode(resized_bytes).decode("ascii"),
                "mime_type": resized_mime,
            }
        )

    catalog_lines: list[str] = []
    if available_rate_cards:
        for rc in available_rate_cards:
            catalog_lines.append(
                f"- {rc.get('slot_category')}: {rc.get('item_code')} ({rc.get('name')})"
            )

    prompt_parts = [
        f"Flat type hint: {flat_type_hint}",
        f"Total photos provided: {len(images)} (indices 0..{len(images) - 1})",
    ]
    if room_type_override and room_type_override.strip().upper() not in ("", "AUTO", "ALL"):
        prompt_parts.append(
            f"Room type override: All photos belong to room_type='{room_type_override.strip().upper()}'."
        )
    if notes and notes.strip():
        prompt_parts.append(f"Client / site notes:\n{notes.strip()}")
    if catalog_lines:
        prompt_parts.append(
            "Studio rate_card_items catalog (pick exact item_code values for wall_style, ceiling_type, laminate_style, furniture_preset; use 'keep_existing' for furniture_preset if furniture already exists in the photo):\n"
            + "\n".join(catalog_lines)
        )
    prompt_parts.append(
        "Return strict JSON matching the schema. Force is_verified=false on every room."
    )
    input_blocks.append({"type": "text", "text": "\n\n".join(prompt_parts)})

    t0 = time.perf_counter()
    print(
        f"[Gemini Vision] Calling Gemini Vision ({settings.GEMINI_MODEL}) with "
        f"{len(images)} photo(s) ({total_resized_bytes / 1024:.1f} KB resized, "
        f"timeout={int(GEMINI_TIMEOUT_SECONDS)}s)...",
        flush=True,
    )
    try:
        interaction = client.interactions.create(
            model=settings.GEMINI_MODEL,
            system_instruction=VISION_ROOM_DRAFT_SYSTEM_INSTRUCTION,
            input=input_blocks,
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": VisionFlatDraftPayload.model_json_schema(),
            },
            timeout=GEMINI_TIMEOUT_SECONDS,
            store=False,
        )
        raw_text = interaction.output_text
        if not raw_text:
            raise ValueError("Gemini Vision returned empty output_text.")
        payload = VisionFlatDraftPayload.model_validate_json(raw_text)

        # Guarantee hard safety rule & complete photo_mappings coverage
        for rm in payload.rooms:
            rm.is_verified = False
        mapped_indices = {pm.photo_index for pm in payload.photo_mappings}
        fallback_room_type = payload.rooms[0].room_type
        for idx in range(len(images)):
            if idx not in mapped_indices:
                payload.photo_mappings.append(
                    VisionPhotoMapping(
                        photo_index=idx,
                        room_type=fallback_room_type,
                        photo_tag=PhotoTag.GENERAL,
                        caption=f"Uploaded photo #{idx + 1}",
                        detected_features=["Room reference view"],
                    )
                )
        print(
            f"[Gemini Vision] Done in {time.perf_counter() - t0:.2f}s "
            f"({len(payload.rooms)} room(s) drafted).",
            flush=True,
        )
        return payload, f"gemini:{settings.GEMINI_MODEL}"
    except Exception as exc:
        elapsed = time.perf_counter() - t0
        print(
            f"[Gemini Vision] Failed after {elapsed:.2f}s "
            f"({type(exc).__name__}: {exc}) — falling back to local vision heuristic.",
            flush=True,
        )
        logger.warning("Gemini Vision room-draft failed (%s); falling back to local vision heuristic.", exc)
        return (
            _fallback_analyze_room_photos(
                images=images,
                notes=notes,
                room_type_override=room_type_override,
                flat_type_hint=flat_type_hint,
                include_full_flat_defaults=include_full_flat_defaults,
            ),
            "fallback_after_error",
        )
