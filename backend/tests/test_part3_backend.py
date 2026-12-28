"""
End-to-end verification suite for Part 3 Backend Services & FastAPI APIs.

Run with:
    python tests/test_part3_backend.py
"""

from __future__ import annotations

import os
import sys
from decimal import Decimal
from pathlib import Path

# Ensure project root is on sys.path when invoked as `python tests/test_part3_backend.py`
ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from database import SessionLocal
from main import app
from models import (
    Invoice,
    OptionSlotCategory,
    Project,
    ProjectRoom,
    TaxType,
    UnitType,
)
from services.pricing import calculate_gst_breakdown, compute_option_qty_and_total


def test_decimal_pricing_engine() -> None:
    """Verify exact Decimal math for SQFT, SHEET (8x4=32 ceil), METER, LUMPSUM, and GST."""
    dummy_room = ProjectRoom(
        studio_id=1,
        version_id=1,
        room_code="MASTER_BEDROOM",
        display_name="Master Bedroom",
        length_ft=Decimal("12.00"),
        width_ft=Decimal("10.00"),
        height_ft=Decimal("9.50"),
        wardrobe_sqft=Decimal("70.00"),
        deduction_sqft=Decimal("18.00"),
    )

    # SQFT ceiling: 12 * 10 = 120.00 * 145.00 = 17400.00
    qty_ceil, total_ceil = compute_option_qty_and_total(
        dummy_room, OptionSlotCategory.POP_CEILING, UnitType.SQFT, Decimal("145.00")
    )
    assert qty_ceil == Decimal("120.00"), f"Expected 120.00, got {qty_ceil}"
    assert total_ceil == Decimal("17400.00"), f"Expected 17400.00, got {total_ceil}"

    # SHEET laminate: ceil(70 / 32) = 3 sheets * 2850.00 = 8550.00
    qty_sheet, total_sheet = compute_option_qty_and_total(
        dummy_room, OptionSlotCategory.LAMINATE, UnitType.SHEET, Decimal("2850.00")
    )
    assert qty_sheet == Decimal("3.00"), f"Expected 3.00 sheets, got {qty_sheet}"
    assert total_sheet == Decimal("8550.00"), f"Expected 8550.00, got {total_sheet}"

    # Exact multiple SHEET boundary: 64 / 32 = 2 sheets
    dummy_room.wardrobe_sqft = Decimal("64.00")
    qty_sheet2, _ = compute_option_qty_and_total(
        dummy_room, OptionSlotCategory.LAMINATE, UnitType.SHEET, Decimal("2850.00")
    )
    assert qty_sheet2 == Decimal("2.00"), f"Expected 2.00 sheets, got {qty_sheet2}"

    # METER perimeter: 2*(12+10) = 44 ft * 0.3048 = 13.41 m * 650.00 = 8716.50
    qty_m, total_m = compute_option_qty_and_total(
        dummy_room, OptionSlotCategory.POP_CEILING, UnitType.METER, Decimal("650.00")
    )
    assert qty_m == Decimal("13.41"), f"Expected 13.41m, got {qty_m}"
    assert total_m == Decimal("8716.50"), f"Expected 8716.50, got {total_m}"

    # LUMPSUM
    qty_ls, total_ls = compute_option_qty_and_total(
        dummy_room, OptionSlotCategory.WALL, UnitType.LUMPSUM, Decimal("18500.00")
    )
    assert qty_ls == Decimal("1.00")
    assert total_ls == Decimal("18500.00")

    # GST Intra-State (Maharashtra 27 -> 27)
    intra = calculate_gst_breakdown(Decimal("100000.00"), Decimal("18000.01"), "27", "27")
    assert intra.tax_type == TaxType.CGST_SGST
    assert intra.igst_amount == Decimal("0.00")
    assert intra.cgst_amount + intra.sgst_amount == intra.gst_total
    assert intra.grand_total == Decimal("118000.01")

    # GST Inter-State (Maharashtra 27 -> Karnataka 29)
    inter = calculate_gst_breakdown(Decimal("100000.00"), Decimal("18000.00"), "27", "29")
    assert inter.tax_type == TaxType.IGST
    assert inter.cgst_amount == Decimal("0.00")
    assert inter.sgst_amount == Decimal("0.00")
    assert inter.igst_amount == Decimal("18000.00")
    print("[PASS] Exact Decimal pricing & Indian GST unit tests passed.")


def test_full_api_lifecycle() -> None:
    """Verify live FastAPI + MySQL workflow end-to-end and clean up test records."""
    with TestClient(app) as client:
        _run_api_lifecycle(client)


def _run_api_lifecycle(client: TestClient) -> None:
    headers = {"X-Studio-Id": "1"}

    # 1. Health check & frontend mount check (../frontend served at /)
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok", r.text

    for asset in ("/", "/css/styles.css", "/js/api.js", "/js/scene3d.js", "/js/app.js"):
        r_asset = client.get(asset)
        assert r_asset.status_code == 200, f"Expected 200 for {asset}, got {r_asset.status_code}"

    # 2. Multi-tenant isolation check (invalid studio returns 404)
    r_iso = client.get("/api/versions/1", headers={"X-Studio-Id": "999"})
    assert r_iso.status_code == 404, f"Expected 404 for unknown studio, got {r_iso.status_code}"

    # 3. AI Call-to-Draft intake (Hinglish transcript)
    transcript = (
        "Namaste, mera 2BHK flat Bandra mein hai. Budget 4.8 lakh hai. "
        "Hall 15x11 hai, warm cove false ceiling chahiye aur fluted wall accent. "
        "Kitchen 10 by 8 champagne glossy acrylic laminate chahiye."
    )
    r_create = client.post(
        "/api/projects/from-call",
        headers=headers,
        data={
            "title": "__TEST_Part3_Bandra_2BHK__",
            "client_name": "Test Client Sharma",
            "target_budget": "480000.00",
            "flat_type": "2BHK",
            "client_state_code": "27",
            "call_transcript": transcript,
        },
    )
    assert r_create.status_code == 201, r_create.text
    created = r_create.json()
    v1_id = created["version"]["id"]
    proj_id = created["version"]["project"]["id"]
    rooms = created["version"]["rooms"]
    assert len(rooms) >= 5
    assert all(not rm["is_verified"] for rm in rooms), "AI draft rooms must start is_verified=False"

    try:
        # 4. Upload per-room Mumbai site photo (BEAM) & verify /files serve
        hall = next(rm for rm in rooms if rm["room_code"] == "HALL")
        fake_jpg = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"
        r_photo = client.post(
            f"/api/rooms/{hall['id']}/photos",
            headers=headers,
            data={"photo_tag": "BEAM", "caption": "14-inch RCC beam across hall ceiling"},
            files={"photo_file": ("hall_beam.jpg", fake_jpg, "image/jpeg")},
        )
        assert r_photo.status_code == 201, r_photo.text
        photo_url = r_photo.json()["file_url"]
        r_file = client.get(photo_url)
        assert r_file.status_code == 200 and r_file.content == fake_jpg

        # 5. Live editable dimensions ("Rebuild Flat")
        r_dims = client.patch(
            f"/api/rooms/{hall['id']}/dimensions",
            headers=headers,
            json={
                "length_ft": "17.00",
                "width_ft": "12.00",
                "height_ft": "9.50",
                "wardrobe_sqft": "60.00",
                "deduction_sqft": "40.00",
            },
        )
        assert r_dims.status_code == 200, r_dims.text

        # 6. Live 3D swatch swap
        alt_opt = next(opt for opt in hall["slot_options"] if not opt["is_selected"])
        r_swap = client.post(
            f"/api/versions/{v1_id}/swap",
            headers=headers,
            json={"slot_option_id": alt_opt["id"]},
        )
        assert r_swap.status_code == 200, r_swap.text
        assert r_swap.json()["swapped_option"]["is_selected"] is True

        # 6b. Per-wall independent customization & mounted wall decor (only TV Wall changes)
        wall_opts = [opt for opt in hall["slot_options"] if opt["slot_category"] == "WALL"]
        alt_wall_opt = next(opt for opt in wall_opts if not opt["is_selected"])
        r_wall_one = client.patch(
            f"/api/rooms/{hall['id']}/walls/hall_tv_wall",
            headers=headers,
            json={
                "slot_option_id": alt_wall_opt["id"],
                "decor": {"preset_id": "guitar_mount", "position": "left"},
            },
        )
        assert r_wall_one.status_code == 200, r_wall_one.text
        w_ov = r_wall_one.json()["room"]["wall_overrides"]
        assert w_ov["hall_tv_wall"]["slot_option_id"] == alt_wall_opt["id"]
        assert w_ov["hall_tv_wall"]["decor"]["preset_id"] == "guitar_mount"
        assert "hall_sofa_wall" not in w_ov, "Sofa wall must remain untouched when editing TV wall"

        # 7. Pre-lock `is_verified` gate MUST reject with HTTP 422
        r_lock_fail = client.post(
            f"/api/versions/{v1_id}/lock",
            headers=headers,
            json={"otp_code": "123456"},
        )
        assert r_lock_fail.status_code == 422, f"Expected 422 gate, got {r_lock_fail.status_code}"

        # 8. Verify all rooms
        for rm in rooms:
            r_ver = client.patch(
                f"/api/rooms/{rm['id']}/verify",
                headers=headers,
                json={"is_verified": True},
            )
            assert r_ver.status_code == 200, r_ver.text

        # 9. Request OTP + Atomic FINAL_LOCKED + Gapless GST PDF
        r_otp = client.post(f"/api/versions/{v1_id}/request-otp", headers=headers)
        assert r_otp.status_code == 200, r_otp.text
        otp_code = r_otp.json()["demo_otp_hint"]

        r_lock_ok = client.post(
            f"/api/versions/{v1_id}/lock",
            headers=headers,
            json={"otp_code": otp_code, "doc_type": "INVOICE"},
        )
        assert r_lock_ok.status_code == 200, r_lock_ok.text
        lock_data = r_lock_ok.json()
        assert lock_data["status"] == "FINAL_LOCKED"
        inv = lock_data["invoice"]
        assert inv["tax_type"] == "CGST_SGST"
        assert Decimal(inv["igst_amount"]) == Decimal("0.00")
        assert Decimal(inv["cgst_amount"]) + Decimal(inv["sgst_amount"]) == Decimal(inv["gst_total"])

        # Verify generated PDF exists and starts with %PDF
        r_pdf = client.get(inv["pdf_url"])
        assert r_pdf.status_code == 200 and r_pdf.content.startswith(b"%PDF"), "Invalid GST PDF"

        # 10. Post-lock immutability: swap & dimension edits MUST return 409 Conflict
        r_swap_locked = client.post(
            f"/api/versions/{v1_id}/swap",
            headers=headers,
            json={"slot_option_id": alt_opt["id"]},
        )
        assert r_swap_locked.status_code == 409, f"Expected 409 on locked swap, got {r_swap_locked.status_code}"

        r_dims_locked = client.patch(
            f"/api/rooms/{hall['id']}/dimensions",
            headers=headers,
            json={"length_ft": "18.00", "width_ft": "12.00", "height_ft": "9.50"},
        )
        assert r_dims_locked.status_code == 409, f"Expected 409 on locked dims, got {r_dims_locked.status_code}"

        # 11. Paid Revision Clone (v2)
        r_v2 = client.post(
            f"/api/versions/{v1_id}/clone-revision",
            headers=headers,
            json={"revision_fee": "15000.00", "remarks": "Client requested kitchen acrylic upgrade"},
        )
        assert r_v2.status_code == 201, r_v2.text
        v2_data = r_v2.json()
        assert v2_data["version_number"] == 2
        assert v2_data["status"] == "DRAFT"
        assert v2_data["is_paid_revision"] is True
        assert Decimal(v2_data["revision_fee"]) == Decimal("15000.00")
        assert len(v2_data["rooms"]) == len(rooms)
        print(
            f"[PASS] Full API lifecycle verified: v1 locked ({inv['invoice_number']}), "
            f"PDF served ({len(r_pdf.content)} bytes), 409 enforced, v2 cloned."
        )
    finally:
        # Clean up temporary test project & invoice so seeded demo data stays clean
        db = SessionLocal()
        try:
            from models import StudioSequence

            deleted_inv = db.query(Invoice).filter(Invoice.project_id == proj_id).delete()
            if deleted_inv:
                seq = (
                    db.query(StudioSequence)
                    .filter(StudioSequence.studio_id == 1, StudioSequence.last_number > 0)
                    .first()
                )
                if seq is not None:
                    seq.last_number -= 1
            proj = db.get(Project, proj_id)
            if proj is not None:
                db.delete(proj)
            db.commit()
        finally:
            db.close()


if __name__ == "__main__":
    test_decimal_pricing_engine()
    test_full_api_lifecycle()
    print("\nALL PART 3 VERIFICATION CHECKS PASSED.")
