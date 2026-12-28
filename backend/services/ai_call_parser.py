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
import logging
import re
from decimal import Decimal
from typing import Any

from database import settings
from models import PhotoTag
from schemas import AICallDraftPayload, AICallRoomDraft, RoomPhotoAIAnnotation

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
    return genai.Client(api_key=settings.GEMINI_API_KEY.strip())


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
            store=False,
        )
        raw_text = interaction.output_text
        if not raw_text:
            raise ValueError("Gemini returned empty output_text.")
        payload = AICallDraftPayload.model_validate_json(raw_text)
        return payload, f"gemini:{settings.GEMINI_MODEL}"
    except Exception as exc:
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

    img_b64 = base64.b64encode(image_bytes).decode("ascii")
    prompt = (
        f"Room: {room_name}\n"
        f"Designer tag: {user_tag.value}\n"
        f"Designer caption: {caption or 'None'}\n"
        "Inspect this Mumbai flat site photo and report beams, columns, wall offsets, "
        "switchboards, windows, or plumbing constraints affecting interior execution."
    )

    try:
        interaction = client.interactions.create(
            model=settings.GEMINI_MODEL,
            system_instruction=PHOTO_SYSTEM_INSTRUCTION,
            input=[
                {
                    "type": "image",
                    "data": img_b64,
                    "mime_type": mime_type or "image/jpeg",
                },
                {"type": "text", "text": prompt},
            ],
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": RoomPhotoAIAnnotation.model_json_schema(),
            },
            store=False,
        )
        raw_text = interaction.output_text
        if not raw_text:
            raise ValueError("Gemini returned empty output_text for photo analysis.")
        result = RoomPhotoAIAnnotation.model_validate_json(raw_text)
        return result, f"gemini:{settings.GEMINI_MODEL}"
    except Exception as exc:
        logger.warning("Gemini photo analysis failed (%s); falling back to tag heuristics.", exc)
        return (
            _fallback_photo_annotation(room_name, user_tag, caption),
            "fallback_after_error",
        )
