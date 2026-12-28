# Product Requirements Document (PRD)
## Multi-Studio Interior Approval, AI Call-to-Draft & 3D Walkthrough SaaS

| Metadata | Details |
| :--- | :--- |
| **Product Name** | InteriorSaaS (Multi-Studio Interior Approval & 3D Walkthrough Platform) |
| **Target Market** | Indian Interior Design Studios (MVP tailored for Mumbai residential flats: 1BHK, 2BHK, 3BHK) |
| **Deployment Stage** | Local MVP — Windows 11, Python 3.11+, FastAPI, SQLAlchemy, Local MySQL 8+, Local Disk Storage (`./local_storage`) |
| **Document Version** | 1.0 (Part 1 — Documentation Foundation) |

---

## 1. Problem Statement

Residential interior design studios in India—particularly in high-density cities like Mumbai—face severe operational friction between client discovery and final execution sign-off:

1. **Unstructured Discovery Calls:** Client requirements are discussed in mixed Hinglish/English phone or WhatsApp calls. Translating those calls into structured room lists, finish preferences, and rough budgets takes hours of manual work and frequently misses details.
2. **Site Realities vs. Ideal Floorplans:** Mumbai flats rarely have clean rectangular rooms. Structural beams, protruding columns, wall offsets, window ledges, and existing switchboards directly affect POP ceiling drops, wardrobe depths, and laminate sheet counts. Without room-linked site photos, estimates drift during execution.
3. **Slow & Expensive 3D Visualization:** Waiting days for Blender or 3ds Max renders just to test a laminate shade, wall texture, or POP ceiling profile stalls client decisions.
4. **Opaque Budget Creep:** Clients request finish upgrades ("make the wardrobe glossy acrylic instead of matte laminate") without seeing immediate INR + GST cost impact, leading to sticker shock when the revised Excel sheet arrives days later.
5. **Verbal Approvals & Billing Disputes:** Approvals scattered across WhatsApp chats lack legal immutability, sequential GST invoicing, and structured change-order tracking, causing margin erosion on unpaid revisions.

**Solution:** A multi-tenant SaaS platform that converts Hinglish/English discovery calls + per-room site photos into a verified room draft, matches top studio templates, renders an instant zero-Blender parametric Three.js 3D walkthrough with a live INR budget-delta bar, enforces OTP-backed atomic hard locks (`FINAL_LOCKED`), generates compliant Indian GST proforma/tax invoices, and handles post-lock changes exclusively via paid revision clones (`v2+`).

---

## 2. User Roles & Permissions

All users belong to a single tenant (`studio_id`), enforced at the database and repository layer.

| Role | Description | Key Capabilities |
| :--- | :--- | :--- |
| **`SUPER_ADMIN`** | Studio Owner / Principal | Manage studio profile (legal name, GSTIN, state code, address, logo); configure studio rate cards (`rate_card_items`) with SAC/HSN codes; manage invoice sequence prefixes; invite/manage `DESIGNER` accounts; view all studio projects, audit logs, and GST invoices. |
| **`DESIGNER`** | Interior Designer / Project Manager | Upload discovery call audio/transcripts; trigger AI Call-to-Draft extraction; edit and site-verify room measurements (`is_verified = TRUE`); upload and tag per-room site photos; run Top 5–6 Template Matching; curate option swatches per design slot; share 3D walkthrough links; initiate Paid Revision Clones (`v2+`). |
| **`CLIENT`** | Flat Owner / Decision Maker | Access assigned project's interactive 3D walkthrough; inspect site photos alongside rooms; swap **Wall Designs**, **POP Ceilings**, and **Laminates** in real time; monitor the Live INR Budget-Delta Bar; execute OTP-verified Hard Lock (`FINAL_LOCKED`); download immutable GST Proforma/Tax Invoice PDFs. |

---

## 3. Core MVP Scope

### In Scope (Local MVP)
- Multi-tenant database schema on local MySQL 8+ with strict `studio_id` isolation.
- Local filesystem storage adapter (`./local_storage` served at `/files` via FastAPI `StaticFiles`).
- AI Call-to-Draft pipeline using Gemini API for Hinglish/English call audio or transcripts + room photo constraint annotations.
- Site verification workflow (`is_verified` boolean per room) and per-room site photo management.
- Top 5–6 studio template matcher mapped to studio rate cards.
- Zero-Blender parametric Three.js 3D walkthrough with Street-View floor markers, 360° drag-look, live editable room dimensions ("Rebuild Flat"), room photo drawer, and real-time swaps for Walls, POP Ceilings, and Laminates.
- Server-authoritative exact `Decimal` pricing engine (`SQFT`, `SHEET`, `METER`, `LUMPSUM`) + Indian GST calculator (`CGST + SGST` vs. `IGST`).
- Atomic `FINAL_LOCKED` flow with row-level DB locking (`SELECT ... FOR UPDATE`), OTP verification, immutable audit logs, gapless sequential GST invoice numbering, PDF generation, and `409 Conflict` enforcement.
- Paid Revision Clone (`v2`) workflow preserving immutable `v1` history.

### Explicitly Out of Scope (Deferred Post-MVP)
- Dockerization, VPS/cloud deployment, AWS S3 / Cloudflare R2 object storage.
- Blender/glTF custom furniture pipeline or photorealistic raytraced cloud rendering.
- Live SMS/WhatsApp gateway integration for OTP (local MVP uses logged/simulated OTP verification with full backend validation flow).
- Online payment gateway checkout (Razorpay/UPI links) — invoices record payment status manually in MVP.

---

## 4. Functional Requirements

### FR-1: AI Call-to-Draft Analyzer
- **Input:** Designer uploads a discovery call recording (`.mp3`, `.wav`, `.m4a`) or pasted transcript (English, Hindi, or Hinglish) along with basic client details (name, flat address, state code, optional GSTIN, target budget in INR).
- **Processing:**
  - Media file is persisted to `./local_storage/studios/{studio_id}/projects/{project_id}/calls/`.
  - Backend sends audio/transcript to Gemini API with a strict structured-output prompt calibrated for Indian interior terminology (e.g., *"hall mein false ceiling chahiye"*, *"master bedroom 8x4 glossy laminate wardrobe"*, *"kitchen tandem box"*).
  - Response is validated through Pydantic v2 schemas before DB persistence.
- **Output:**
  - Creates a `project` and `project_versions` (`v1`, status `DRAFT`).
  - Populates draft `project_rooms` with inferred room types (`MAIN_DOOR`, `HALL`, `KITCHEN`, `MASTER_BEDROOM`, `WASHROOM`, etc.), estimated dimensions (length, width, height in feet), requested finish hints, and AI confidence notes.
  - **Mandatory Safety Flag:** Every AI-generated room is strictly initialized with `is_verified = FALSE`. AI estimates can never bypass physical site verification.

### FR-2: Per-Room Site Photos & Irregularity Capture (`project_room_photos`)
- **Purpose:** Mumbai flats frequently feature structural beams, corner columns, recessed offsets, loft niches, and fixed electrical switchboards that invalidate naive rectangular area estimates.
- **Capabilities:**
  - Designers upload multiple site photos per `project_room` (stored in `./local_storage/studios/{studio_id}/projects/{project_id}/rooms/{room_id}/`).
  - Each photo stores structured metadata: `photo_tag` (e.g., `BEAM`, `COLUMN`, `OFFSET`, `SWITCHBOARD`, `WINDOW`, `GENERAL`), designer caption/notes, and optional AI vision annotations (e.g., detected beam drop depth or wall obstruction warnings).
  - Site photos are accessible side-by-side in both the verification screen and the interactive 3D walkthrough's **Room Photo Drawer**.
  - Designers update actual measured room dimensions (length, width, height, deduction/allowance notes) and explicitly mark each room `is_verified = TRUE` after site inspection.

### FR-3: Top 5–6 Template Matching
- **Purpose:** Rapidly shortlist relevant, studio-priced design packages and finish options for each room slot without manual catalog hunting.
- **Capabilities:**
  - Given verified room dimensions, flat configuration, style keywords from the AI call summary, and target budget, the matcher scores studio `rate_card_items` and curated material presets.
  - Returns the **Top 5–6 options** per customizable slot category per room:
    1. **Wall Designs** (e.g., Royale Matte Paint, Textured Stucco, Fluted WPC Louvers, Wallpaper, Venetian Plaster, Charcoal Paneling)
    2. **POP Ceilings** (e.g., Plain Gypsum Drop, Cove Lighting Perimeter POP, Coffered Tray Ceiling, Wooden Rafter Accent POP, Minimalist Profile Light POP)
    3. **Laminates** (e.g., 1mm Matte Suede Laminate, High-Gloss Acrylic Finish, Fluted Oak Veneer-Look Laminate, Frosty White Satin, Concrete Grey Industrial, Walnut Woodgrain)
  - Persists shortlisted options in `version_slot_options` with locked unit rates copied from `rate_card_items` at version creation time (preventing future rate-card changes from mutating historical quotes).

### FR-4: Parametric Three.js 3D Walkthrough (Zero Blender)
- **Rendering Engine:** Pure browser-based Three.js parametric room builder driven directly by JSON room dimensions (`length_ft`, `width_ft`, `height_ft`) and active slot material descriptors (color, procedural/image texture, roughness, metalness, geometry profile).
- **Navigation:**
  - **Street-View Floor Markers:** Interactive clickable circular beacons on the floor for seamless room-to-room transitions: `Main Door` → `Hall` → `Kitchen` → `Master Bedroom` → `Washroom`.
  - **360° Drag-Look Camera:** Smooth pointer/touch pan & look inside each room with constrained pitch to prevent disorientation.
- **Live Editable Measurements Panel:**
  - Allows the designer (or user testing their real flat) to enter exact room `Length × Width × Height` (ft) and click **Rebuild Flat**, immediately regenerating the 3D geometry and recalculating server-side INR totals.
- **Live Material Swapping:**
  - Clicking any of the 5–6 swatches for **Wall Designs**, **POP Ceilings**, or **Laminates** sends a swap request to FastAPI, atomically updates the DB selection, recalculates INR + GST totals, and updates the 3D mesh materials immediately upon confirmation.
- **Side-by-Side Room Photo Drawer:**
  - Toggleable drawer displaying uploaded site photos for the currently occupied room, plus direct photo upload for real-time site documentation.

### FR-5: Live INR Budget-Delta Bar
- Persistent top/bottom HUD in the walkthrough displaying:
  - **Target Budget (INR):** Baseline client budget set during intake.
  - **Live Total (INR):** Exact server-computed sum of all active slot selections + applicable GST.
  - **Budget Delta (`live_total - target_budget`):**
    - **Green state:** `live_total <= target_budget` (shows savings or "Within Budget").
    - **Amber/Warning state:** `live_total > target_budget` (shows exact INR overrun, e.g., `+ ₹42,500 over budget`).
  - **Expandable Cost Breakdown:** Room-wise line items, calculation unit (`SQFT`, `SHEET` with `ceil(area / 32)` sheet count, `METER`, `LUMPSUM`), base subtotal, CGST+SGST or IGST split, and grand total.
- All values come from the backend `Decimal` engine; the frontend never computes authoritative totals using JS floating-point arithmetic.

### FR-6: Hard Lock (`FINAL_LOCKED`) & Indian GST Proforma / Tax Invoice
- **Pre-Lock Validation Gate (`is_verified`):**
  - Before locking, the backend checks every room in the active `project_version`.
  - If **any** room has `is_verified = FALSE`, the lock request is rejected (`HTTP 422 Unprocessable Entity`) listing the unverified rooms.
- **OTP & Atomic Concurrency Lock:**
  - Client requests a lock OTP and submits it to `POST /api/versions/{version_id}/lock`.
  - Inside a single MySQL transaction, the backend executes `SELECT ... FOR UPDATE` on `project_versions`.
  - Re-verifies status is `DRAFT` (not already `FINAL_LOCKED`), validates OTP, re-computes final `Decimal` totals, transitions status to `FINAL_LOCKED`, stamps `locked_at` and `locked_by_user_id`, and writes an immutable record to `selection_audit_logs`.
- **Post-Lock Immutability (`409 Conflict`):**
  - Any subsequent attempt to swap swatches, edit room dimensions, or add/delete selections on a `FINAL_LOCKED` version MUST fail with `HTTP 409 Conflict`.
- **Indian GST Invoice Generation:**
  - Within the same atomic transaction (or tightly coupled locked sequence step), acquires `SELECT ... FOR UPDATE` on `studio_sequences` for the studio's current Indian Financial Year (e.g., `2026-27`) to issue a **gapless sequential invoice number** (e.g., `INV/2026-27/0001`).
  - Compares `studio.state_code` (e.g., `27` for Maharashtra) with `project.client_state_code`:
    - **Same State (Intra-State):** Splits GST equally into `CGST` (e.g., 9%) + `SGST` (e.g., 9%).
    - **Different State (Inter-State):** Applies `IGST` (e.g., 18%).
  - Includes Studio GSTIN, Client GSTIN (if provided, B2B) or Unregistered B2C state supply code, Place of Supply, SAC/HSN codes per line item, itemized quantities/units, taxable value, tax breakdown, and grand total in INR.
  - Renders an archival PDF saved under `./local_storage/studios/{studio_id}/invoices/` and persists the snapshot in the `invoices` table.

### FR-7: Paid Revision Clone (`v2`)
- **Trigger:** After `v1` is `FINAL_LOCKED`, the client requests a design or material change.
- **Behavior:**
  - Designer invokes `POST /api/versions/{version_id}/clone-revision`.
  - Validates source version is `FINAL_LOCKED`.
  - Creates a new `project_versions` record (`version_number = source.version_number + 1`, `parent_version_id = source.id`, `status = 'DRAFT'`, `is_paid_revision = TRUE`, optional `revision_fee` in `DECIMAL(12, 2)`).
  - Deep-clones all `project_rooms` (preserving `is_verified` status and site photo references) and `version_slot_options` (preserving active selections as the new baseline).
  - `v1` and its issued GST invoice remain 100% immutable and read-only.

---

## 5. Non-Functional Requirements (NFRs)

| Category | Requirement | Implementation Mandate |
| :--- | :--- | :--- |
| **Financial Precision** | Zero floating-point rounding drift across all currency, rate, quantity, delta, and GST calculations. | MySQL `DECIMAL(12, 2)` for all monetary fields (`rate`, `line_total`, `live_total`, `budget_delta`, `cgst`, `sgst`, `igst`, `grand_total`). Python `decimal.Decimal` with `ROUND_HALF_UP`. **No `float` anywhere in financial logic or schemas.** |
| **Multi-Tenant Isolation** | Zero cross-studio data leakage. | Every core table includes an indexed `studio_id` column. All DB queries route through a base `TenantRepository` / CRUD helper requiring `studio_id`. |
| **Concurrency Safety** | Prevent double-locking, lost swap updates, and duplicate/gapped invoice numbers under simultaneous clicks or concurrent tabs. | Explicit DB transactions using `SELECT ... FOR UPDATE` on `project_versions` (for swaps & locks) and `studio_sequences` (for invoice numbering). |
| **Immutability & Auditability** | Complete legal traceability of every material swap and approval lock. | Append-only `selection_audit_logs` recording `studio_id`, `version_id`, `actor_user_id`, `action`, `previous_value`, `new_value`, `delta_inr`, and timestamp. Strict `409 Conflict` on writes to locked versions. |
| **Indian Tax Compliance** | Accurate GST classification & gapless numbering per Financial Year. | Support 2-digit Indian GST State Codes (`27` = Maharashtra, etc.), optional 15-char GSTIN validation, SAC/HSN codes on every `rate_card_item`, and gapless FY sequences. |
| **Local-First Architecture** | Zero cloud/container setup overhead during MVP development. | Local MySQL 8+ (`mysql+pymysql`), local disk storage (`./local_storage` exposed at `/files`), single-process FastAPI + Uvicorn on Windows 11. |
| **3D Responsiveness** | Smooth walkthrough on a standard laptop GPU/iGPU. | Lightweight procedural Three.js meshes, cached textures, <150ms swap round-trip locally. |

---

## 6. Acceptance Criteria (MVP Sign-Off Checklist)

- [ ] **AC-1 (No Floats):** Inspecting `schema.sql`, `models.py`, `schemas.py`, and `services/pricing.py` confirms 100% `DECIMAL(12, 2)` / `Decimal` usage for INR amounts and GST; unit tests prove `SHEET` (`ceil(sqft / 32)`), `SQFT`, `METER`, and `LUMPSUM` produce exact paise-level totals without float artifacts.
- [ ] **AC-2 (Multi-Tenant Enforcement):** Querying a project, room, or invoice belonging to Studio A while authenticated as Studio B returns `404 Not Found` (never leaking Studio A data).
- [ ] **AC-3 (Site Verification Gate):** Attempting to lock a version where at least one room has `is_verified = FALSE` fails with `HTTP 422` and identifies the unverified room(s).
- [ ] **AC-4 (Atomic Lock & `409 Conflict`):** Locking a fully verified version with a valid OTP transitions status to `FINAL_LOCKED`, logs the audit event, and issues a gapless GST invoice PDF. Any subsequent swap or room edit against that version returns `HTTP 409 Conflict`.
- [ ] **AC-5 (GST Split Accuracy):** Intra-state projects (e.g., Studio `27` → Client `27`) produce equal `CGST` + `SGST` with `IGST = 0.00`; inter-state projects (e.g., Studio `27` → Client `29`) produce `IGST` with `CGST = 0.00` and `SGST = 0.00`.
- [ ] **AC-6 (Paid Revision Clone):** Cloning a `FINAL_LOCKED` `v1` creates an editable `v2` (`DRAFT`) with all rooms and selections copied, while `v1` remains locked and unchanged.
- [ ] **AC-7 (Mumbai Site Photos):** Designer can upload multiple site photos tagged (`BEAM`, `COLUMN`, `OFFSET`, `SWITCHBOARD`) to a room, retrieve them via `/files/...`, and inspect them inside the 3D walkthrough drawer.
- [ ] **AC-8 (Interactive 3D Walkthrough):** User can navigate via Street-View markers (`Main Door` → `Hall` → `Kitchen` → `Master Bedroom` → `Washroom`), drag-look 360°, type custom flat dimensions and click **Rebuild Flat**, swap 5–6 swatches each for Walls, POP Ceilings, and Laminates, and observe the Live INR Budget-Delta Bar update accurately in green/amber.
