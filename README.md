# Multi-Studio Interior Approval, AI Call-to-Draft & 3D Walkthrough SaaS

A local-first multi-tenant SaaS built for Indian interior design studios (tailored for Mumbai residential flats). Converts Hinglish/English client discovery calls and per-room site photos into verified room specifications, interactive zero-Blender Three.js 3D walkthroughs with a live INR budget-delta bar, atomic OTP hard locks (`FINAL_LOCKED`), gapless Indian GST invoices, and paid revision clones (`v2+`).

---

## Core Engineering Guarantees

- **Exact INR Financial Math:** `DECIMAL(12, 2)` in MySQL and `decimal.Decimal` in Python everywhere—zero `float` usage.
- **Strict Multi-Tenancy:** Every tenant table is scoped and indexed by `studio_id`, enforced through `TenantRepository` in `backend/database.py`.
- **Concurrency & Immutability:** Option swaps, `FINAL_LOCKED` transitions, and invoice sequence increments execute inside MySQL transactions using `SELECT ... FOR UPDATE`. Any edit after `FINAL_LOCKED` returns `HTTP 409 Conflict`.
- **Indian GST Compliance:** Gapless sequential invoice numbers per Financial Year (`studio_sequences`), automatic `CGST + SGST` vs. `IGST` determination via state codes, and SAC/HSN support.
- **Local-First MVP:** Runs natively on Windows 11 with local MySQL 8+ and `backend/local_storage` mounted at `/files`—no Docker, VPS, or cloud storage buckets required.

---

## Project Folder Structure

```text
Interior_Saas/
├── PRD.md                          # Product Requirements Document
├── ARCHITECTURE_FLOW.md            # Mermaid lifecycles, sequences, ER & pricing flows
├── README.md                       # Local Windows 11 setup & run guide
├── backend/
│   ├── .env                        # Local MySQL & Gemini credentials (not committed)
│   ├── .env.example                # Safe environment template
│   ├── requirements.txt            # Python dependencies
│   ├── schema.sql                  # Raw MySQL 8+ DDL schema (11 tables)
│   ├── database.py                 # SQLAlchemy engine, settings & TenantRepository
│   ├── models.py                   # SQLAlchemy 2.0 ORM models (DECIMAL(12,2), studio_id)
│   ├── schemas.py                  # Pydantic v2 request/response schemas (zero floats)
│   ├── init_db.py                  # Table creator + Mumbai demo studio & rate card seeder
│   ├── main.py                     # FastAPI entrypoint (mounts ../frontend at / & local_storage at /files)
│   ├── routers/
│   │   ├── deps.py                 # Multi-tenant X-Studio-Id dependency
│   │   ├── projects.py             # AI call intake, rate card, versions & paid v2 clone
│   │   ├── rooms.py                # Live dimensions rebuild, is_verified & Mumbai site photos
│   │   └── walkthrough.py          # Live 3D swaps, HUD, atomic OTP FINAL_LOCKED & GST PDF
│   ├── services/
│   │   ├── storage.py              # Local disk storage adapter (backend/local_storage)
│   │   ├── pricing.py              # Exact Decimal unit math (SQFT/SHEET/METER/LUMPSUM) & GST
│   │   ├── ai_call_parser.py       # Gemini 4 Hydrogen Hinglish call + site photo analyzer
│   │   └── invoice_pdf.py          # Indian GST Proforma / Tax Invoice PDF generator
│   ├── tests/
│   │   └── test_part3_backend.py   # End-to-end Decimal math, MySQL & API verification suite
│   └── local_storage/              # Auto-created runtime storage mounted at /files
└── frontend/
    ├── index.html                  # Editorial Architectural 3D Walkthrough & Approval Studio
    ├── css/
    │   └── styles.css              # Warm Limestone / Unbleached Linen / Pine-Slate / Aged Bronze theme
    └── js/
        ├── api.js                  # Backend REST client (/api/...)
        ├── scene3d.js              # Parametric Three.js 3D flat builder & Street-View markers
        └── app.js                  # Live swaps, Rebuild Flat, Photo Drawer, Budget HUD & OTP Lock
```

---

## Prerequisites (Windows 11)

1. **Python 3.11+** — verify in PowerShell:
   ```powershell
   python --version
   ```
2. **Local MySQL 8+ Server** — running on `127.0.0.1:3306`.
3. **Google Gemini API Key** *(optional until you test live AI parsing)* — paste into `backend/.env` as `GEMINI_API_KEY`.

---

## Step 1: Create the Local MySQL Database

Open **MySQL Command Line Client** (or MySQL Workbench) and run:

```sql
CREATE DATABASE IF NOT EXISTS interior_saas
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

*(Note: `backend/init_db.py` also runs `CREATE DATABASE IF NOT EXISTS interior_saas` automatically.)*

---

## Step 2: Configure Environment Variables (`backend/.env`)

Edit `backend/.env` (or copy from `backend/.env.example`):

```env
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=PASTE_YOUR_MYSQL_PASSWORD_HERE
DB_NAME=interior_saas

# Optional full override (auto-built safely from DB_* if left empty)
DATABASE_URL=

LOCAL_STORAGE_DIR=./local_storage
FILES_URL_PREFIX=/files

GEMINI_API_KEY=PASTE_YOUR_GEMINI_API_KEY_HERE
GEMINI_MODEL=gemini-4-hydrogen

APP_ENV=development
APP_HOST=127.0.0.1
APP_PORT=8000
DEFAULT_GST_RATE=18.00
DEMO_OTP_CODE=123456
```

---

## Step 3: Install Dependencies

From `c:\Users\ASUS\Desktop\Interior_Saas` in Windows PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
```

> **Why `cryptography`?** MySQL 8+ on Windows uses `caching_sha2_password`, which `pymysql` requires `cryptography` to authenticate against.

---

## Step 4: Initialize Schema & Seed Mumbai Demo Data

```powershell
cd backend
python init_db.py
```

This creates all 11 multi-tenant tables in `interior_saas` and seeds `Studio Kala Mumbai` (`state_code=27`), 3 demo users, FY `2026-27` invoice sequences, 18 Mumbai interior rate card items (6 Walls, 6 POP Ceilings, 6 Laminates), and a starter 2BHK flat (`v1` DRAFT, with `Master Washroom` intentionally left unverified to test the pre-lock `HTTP 422` gate).

---

## Step 5: Run FastAPI & Open the 3D Walkthrough

From `backend/` in Windows PowerShell:

```powershell
cd backend
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Then open in your browser:
- **Interactive Three.js 3D Walkthrough:** `http://127.0.0.1:8000/`
- **Interactive API Docs (Swagger UI):** `http://127.0.0.1:8000/docs`
- **Local Uploaded Files Mount:** `http://127.0.0.1:8000/files/...`
- **Health Check:** `http://127.0.0.1:8000/health`

---

## Step 6: Run Automated Backend Verification

From the project root (or from inside `backend/`):

```powershell
python backend/tests/test_part3_backend.py
```

---

## Walkthrough Test Flow

1. **Navigate Rooms:** Click the glowing Street-View floor markers inside the 3D viewport (or the bottom bar: `Main Door Foyer` → `Living Hall` → `Modular Kitchen` → `Master Bedroom` → `Master Washroom`) and drag anywhere to look 360°.
2. **Test Your Real Flat Dimensions:** Edit `Length × Width × Height`, `Wardrobe Sqft`, or `Beam/Window Deduction` in the left panel and click **Rebuild Flat & Recalculate INR** to regenerate the 3D room geometry and exact server-computed INR + GST totals.
3. **Upload Mumbai Site Photos:** Click **Mumbai Site Photos** to slide open the side-by-side drawer, tag a photo (`BEAM`, `COLUMN`, `OFFSET`, `SWITCHBOARD`, `WINDOW`, `PLUMBING`), and inspect it next to the 3D view.
4. **Live Swaps & Budget-Delta Bar:** Switch between **Wall Designs**, **POP Ceilings**, and **Laminates** (6 swatches each) and watch the top Budget-Delta Bar transition between **Muted Forest Green** (within budget) and **Terracotta Ochre** (over budget).
5. **Test Verification Gate, Hard Lock & Paid Revision `v2`:**
   - Click **OTP Hard Lock** before verifying `Master Washroom` to confirm the **`HTTP 422`** verification gate.
   - Verify `Master Washroom`, click **Request Approval OTP** (`123456`), and confirm **FINAL_LOCKED** to generate your gapless GST Invoice PDF (`SKM/INV/2026-27/0001`).
   - Try swapping a swatch on the locked version to confirm **`HTTP 409 Conflict`** in Deep Oxblood, then click **Clone Paid Revision (v2)** to create an editable `v2`.

---

## Build Status

| Part | Deliverable | Status |
| :--- | :--- | :--- |
| **Part 1** | Documentation Foundation (`PRD.md`, `ARCHITECTURE_FLOW.md`, `README.md`) | **Completed** |
| **Part 2** | Database Schema & Local MySQL Setup (`backend/schema.sql`, `database.py`, `models.py`, `schemas.py`, `init_db.py`) | **Completed** |
| **Part 3** | Core Backend Services & FastAPI APIs (`backend/services/`, `backend/routers/`, `backend/main.py`) | **Completed** |
| **Part 4** | Interactive Three.js 3D Walkthrough & Editorial Architectural UI (`frontend/`) | **Completed** |
