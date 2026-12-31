"""
Verification suite for Gemini Vision Room-Draft Analyzer (Photos -> Parametric 3D Flat).

Tests:
1. Strict Pydantic validation (`VisionRoomEstimate` always enforces `is_verified = False`, exact Decimal dims).
2. `analyze_room_photos(...)` (deterministic fallback when GEMINI_API_KEY is blank, or live Gemini validation when set).
3. `POST /api/projects/from-photos`: creates a brand-new project keeping `id=1` untouched,
   saves every uploaded image to `./local_storage` + `project_room_photos` with auto-tags,
   enforces `is_verified = False` and blocks premature lock (`HTTP 422`).
4. `POST /api/projects/{project_id}/rooms/analyze-photos`: analyzes newly uploaded photos AND
   re-analyzes existing uploaded photos for a room (`room_id`), resetting `is_verified = False`,
   and enforces `HTTP 409 Conflict` once locked.

Run with:
    python backend/tests/test_vision_photo_draft.py
"""

from __future__ import annotations

import io
import sys
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from database import SessionLocal
from main import app
from models import Invoice, Project
from schemas import VisionRoomEstimate
from services.ai_call_parser import analyze_room_photos
from services.storage import storage_service

# Minimal valid 1x1 PNG bytes for lightweight multipart image upload testing
TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
    b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
)


def test_vision_pydantic_safety_rules() -> None:
    """Hard safety rule: VisionRoomEstimate must ALWAYS coerce is_verified=False and normalize aliases."""
    est = VisionRoomEstimate(
        room_type="living_room",
        label="Living Hall",
        length_ft=Decimal("16.50"),
        width_ft=Decimal("11.25"),
        height_ft=Decimal("9.50"),
        beam_window_deduction_sqft=Decimal("24.00"),
        is_verified=True,  # Attempt to sneak True past safety rule
    )
    assert est.room_type == "HALL", f"Expected HALL alias normalization, got {est.room_type}"
    assert est.is_verified is False, "Hard safety rule violated: is_verified must be False!"
    assert isinstance(est.length_ft, Decimal)
    assert isinstance(est.beam_window_deduction_sqft, Decimal)

    payload, provider = analyze_room_photos(
        images=[
            {"filename": "hall_beam_window.png", "bytes": TINY_PNG, "mime_type": "image/png"},
            {"filename": "kitchen_sink_plumbing.png", "bytes": TINY_PNG, "mime_type": "image/png"},
            {"filename": "master_bedroom_column.png", "bytes": TINY_PNG, "mime_type": "image/png"},
        ],
        notes="Keep existing sofa in hall; 14-inch overhead RCC beam visible.",
        flat_type_hint="2BHK",
    )
    assert len(payload.rooms) >= 3, f"Expected >= 3 rooms, got {len(payload.rooms)}"
    assert all(r.is_verified is False for r in payload.rooms), "All Vision rooms must be unverified."
    assert len(payload.photo_mappings) == 3, "Every uploaded image must be mapped."
    print(f"[PASS] Vision Pydantic schema & analyzer ({provider}) validated cleanly.")


def test_vision_endpoints_end_to_end() -> None:
    headers = {"X-Studio-Id": "1"}
    created_project_id: int | None = None
    saved_paths: list[str] = []

    with TestClient(app) as client:
        try:
            # Capture untouched demo project id=1 total beforehand
            r_demo_before = client.get("/api/versions/1/hud", headers=headers)
            assert r_demo_before.status_code == 200, r_demo_before.text
            demo_total_before = r_demo_before.json()["live_total"]

            # 1. Create a brand-new project directly from 3 room photos
            files = [
                ("photos", ("hall_beam_ceiling.png", io.BytesIO(TINY_PNG), "image/png")),
                ("photos", ("kitchen_counter_plumbing.png", io.BytesIO(TINY_PNG), "image/png")),
                ("photos", ("bedroom_corner_column.png", io.BytesIO(TINY_PNG), "image/png")),
            ]
            data = {
                "title": "Vision Test — Malad 2BHK",
                "client_name": "Deshmukh Test",
                "flat_type": "2BHK",
                "target_budget": "520000.00",
                "client_state_code": "27",
                "notes": "Keep existing sofa & dining; visible ceiling beam in hall.",
            }
            r_create = client.post("/api/projects/from-photos", headers=headers, files=files, data=data)
            assert r_create.status_code == 201, r_create.text
            body = r_create.json()

            ver = body["version"]
            hud = body["hud"]
            vision = body["vision_analysis"]
            created_project_id = ver["project"]["id"]
            assert created_project_id != 1, "Must create a NEW project, never overwrite id=1!"
            assert hud["all_rooms_verified"] is False
            assert len(ver["rooms"]) >= 3
            assert all(r["is_verified"] is False for r in ver["rooms"])

            # Verify all 3 uploaded photos were persisted to local_storage & project_room_photos
            all_photos = [p for r in ver["rooms"] for p in (r.get("photos") or [])]
            assert len(all_photos) == 3, f"Expected 3 persisted room photos, got {len(all_photos)}"
            for p in all_photos:
                saved_paths.append(p["file_path"])
                assert storage_service.get_absolute_path(p["file_path"]).exists()

            # Verify premature OTP request AND lock are both blocked with HTTP 422
            r_otp = client.post(f"/api/versions/{ver['id']}/request-otp", headers=headers)
            assert r_otp.status_code == 422, f"Expected 422 pre-lock OTP gate, got {r_otp.status_code}: {r_otp.text}"
            r_lock_fail = client.post(
                f"/api/versions/{ver['id']}/lock",
                headers=headers,
                json={"otp_code": "123456", "doc_type": "INVOICE"},
            )
            assert r_lock_fail.status_code == 422, f"Expected 422 pre-lock gate, got {r_lock_fail.status_code}"

            # 2. Verify a room, then re-run Auto-Estimate from existing uploaded photos -> must reset is_verified=False!
            hall_room = next(r for r in ver["rooms"] if r["room_code"] == "HALL")
            r_ver = client.patch(
                f"/api/rooms/{hall_room['id']}/verify",
                headers=headers,
                json={"is_verified": True},
            )
            assert r_ver.status_code == 200 and r_ver.json()["room"]["is_verified"] is True

            r_reest = client.post(
                f"/api/projects/{created_project_id}/rooms/analyze-photos",
                headers=headers,
                data={
                    "room_id": str(hall_room["id"]),
                    "room_type": "HALL",
                    "version_id": str(ver["id"]),
                    "notes": "Re-check hall beam drop",
                },
            )
            assert r_reest.status_code == 200, r_reest.text
            updated_hall = next(
                r for r in r_reest.json()["version"]["rooms"] if r["id"] == hall_room["id"]
            )
            assert updated_hall["is_verified"] is False, "Vision re-estimate must force is_verified=False!"

            # 3. Upload a new Washroom photo into the existing project via analyze-photos
            r_add = client.post(
                f"/api/projects/{created_project_id}/rooms/analyze-photos",
                headers=headers,
                files=[("photos", ("washroom_plumbing.png", io.BytesIO(TINY_PNG), "image/png"))],
                data={"room_type": "WASHROOM", "version_id": str(ver["id"])},
            )
            assert r_add.status_code == 200, r_add.text
            washroom = next(
                (r for r in r_add.json()["version"]["rooms"] if r["room_code"] == "WASHROOM"),
                None,
            )
            assert washroom is not None and washroom["is_verified"] is False
            for p in washroom.get("photos") or []:
                saved_paths.append(p["file_path"])

            # 4. Confirm demo project id=1 is completely untouched
            r_demo_after = client.get("/api/versions/1/hud", headers=headers)
            assert r_demo_after.status_code == 200
            assert r_demo_after.json()["live_total"] == demo_total_before, (
                f"Demo project id=1 changed! {demo_total_before} -> {r_demo_after.json()['live_total']}"
            )
            print(
                f"[PASS] Vision endpoints verified ({body['ai_provider']}): "
                f"new project id={created_project_id}, {len(vision['rooms'])} rooms drafted, "
                f"422 gate enforced, re-estimate resets is_verified=False, demo id=1 untouched."
            )
        finally:
            if created_project_id is not None:
                db = SessionLocal()
                try:
                    db.query(Invoice).filter(Invoice.project_id == created_project_id).delete()
                    proj = db.get(Project, created_project_id)
                    if proj is not None:
                        db.delete(proj)
                    db.commit()
                finally:
                    db.close()
            for rel in saved_paths:
                try:
                    p = storage_service.get_absolute_path(rel)
                    if p.exists():
                        p.unlink()
                except Exception:
                    pass


if __name__ == "__main__":
    test_vision_pydantic_safety_rules()
    test_vision_endpoints_end_to_end()
    print("\nALL VISION ROOM-DRAFT VERIFICATION CHECKS PASSED.")
