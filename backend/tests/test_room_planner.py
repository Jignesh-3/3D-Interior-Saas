"""
Verification test for Real-Time 3D Room Planner persistence (`PATCH /api/rooms/{room_id}/planner`).

Checks:
- Custom wall openings (windows & doors) persisted inside `wall_overrides["_planner"]["openings"]`
- Modular kitchen layout/counter lengths update `wardrobe_sqft` and recalculate exact Decimal INR + GST
- Resizable bedroom wardrobe updates `wardrobe_sqft` (width * height * loft factor) and live INR quote
- Existing demo project `id=1` remains 100% untouched.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from database import SessionLocal
from main import app
from models import Project


def run() -> None:
    hdr = {"X-Studio-Id": "1"}
    pid: int | None = None
    with TestClient(app) as client:
        try:
            demo_before = client.get("/api/versions/1/hud", headers=hdr).json()["live_total"]

            r0 = client.post(
                "/api/projects/manual",
                headers=hdr,
                json={
                    "title": "Planner Unit Check",
                    "client_name": "Tester",
                    "flat_type": "2BHK",
                    "client_state_code": "27",
                    "target_budget": "500000.00",
                    "rooms": [
                        {
                            "room_code": "HALL",
                            "display_name": "Living Hall",
                            "length_ft": "16.00",
                            "width_ft": "11.00",
                            "height_ft": "9.50",
                            "wardrobe_sqft": "40.00",
                            "deduction_sqft": "20.00",
                        },
                        {
                            "room_code": "KITCHEN",
                            "display_name": "Modular Kitchen",
                            "length_ft": "10.00",
                            "width_ft": "8.00",
                            "height_ft": "9.50",
                            "wardrobe_sqft": "64.00",
                            "deduction_sqft": "16.00",
                        },
                        {
                            "room_code": "MASTER_BEDROOM",
                            "display_name": "Master Bedroom",
                            "length_ft": "13.00",
                            "width_ft": "11.00",
                            "height_ft": "9.50",
                            "wardrobe_sqft": "56.00",
                            "deduction_sqft": "16.00",
                        },
                    ],
                },
            )
            assert r0.status_code == 201, r0.text
            body = r0.json()
            pid = body["version"]["project"]["id"]
            rooms = {r["room_code"]: r for r in body["version"]["rooms"]}

            # 1. Custom Window + Door openings
            r1 = client.patch(
                f"/api/rooms/{rooms['HALL']['id']}/planner",
                headers=hdr,
                json={
                    "openings": [
                        {
                            "id": "op_win1",
                            "wall_id": "hall_tv_wall",
                            "kind": "window",
                            "preset": "sliding_3panel",
                            "u": 0.22,
                            "width_ft": "4.50",
                            "height_ft": "4.50",
                            "sill_ft": "2.50",
                        },
                        {
                            "id": "op_door1",
                            "wall_id": "hall_sofa_wall",
                            "kind": "door",
                            "preset": "sliding_glass",
                            "u": 0.80,
                            "width_ft": "4.00",
                            "height_ft": "7.00",
                            "sill_ft": "1.00",  # should be forced to 0.00 for door
                        },
                    ]
                },
            )
            assert r1.status_code == 200, r1.text
            ops = r1.json()["room"]["wall_overrides"]["_planner"]["openings"]
            assert len(ops) == 2 and ops[1]["sill_ft"] == "0.00"

            # 2. L-Shaped Modular Kitchen -> updates wardrobe_sqft & live total
            r2 = client.patch(
                f"/api/rooms/{rooms['KITCHEN']['id']}/planner",
                headers=hdr,
                json={
                    "kitchen": {
                        "layout": "l_shaped",
                        "counter_length_ft": "9.00",
                        "return_leg_ft": "6.00",
                        "include_loft": True,
                    }
                },
            )
            assert r2.status_code == 200, r2.text
            assert r2.json()["room"]["wardrobe_sqft"] == "97.50", r2.json()["room"]["wardrobe_sqft"]

            # 3. Resizable Bedroom Wardrobe (10ft x 9.5ft loft -> 104.50 sqft)
            before_ward_total = r2.json()["hud"]["live_total"]
            r3 = client.patch(
                f"/api/rooms/{rooms['MASTER_BEDROOM']['id']}/planner",
                headers=hdr,
                json={
                    "wardrobe": {
                        "wall_side": "west",
                        "u": 0.5,
                        "width_ft": "10.00",
                        "height_ft": "9.50",
                        "depth_ft": "2.20",
                        "door_style": "loft_ceiling",
                    }
                },
            )
            assert r3.status_code == 200, r3.text
            assert r3.json()["room"]["wardrobe_sqft"] == "104.50", r3.json()["room"]["wardrobe_sqft"]
            after_ward_total = r3.json()["hud"]["live_total"]
            assert after_ward_total != before_ward_total, "Wardrobe resize should recalculate INR live_total!"

            demo_after = client.get("/api/versions/1/hud", headers=hdr).json()["live_total"]
            assert demo_after == demo_before, f"Demo project id=1 changed: {demo_before} -> {demo_after}"

            print(
                f"[PASS] Room Planner API verified: openings (2), L-shaped kitchen (97.50 sqft), "
                f"loft wardrobe (104.50 sqft, total {before_ward_total} -> {after_ward_total}), id=1 untouched."
            )
        finally:
            if pid is not None:
                db = SessionLocal()
                try:
                    proj = db.get(Project, pid)
                    if proj is not None:
                        db.delete(proj)
                    db.commit()
                finally:
                    db.close()


if __name__ == "__main__":
    run()
