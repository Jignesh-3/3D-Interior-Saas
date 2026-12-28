# Architecture & Visual Flows
## Multi-Studio Interior Approval, AI Call-to-Draft & 3D Walkthrough SaaS

This document defines the end-to-end system lifecycle, API interaction sequences, multi-tenant database schema, and exact INR + Indian GST pricing pipeline.

---

## 1. End-to-End Lifecycle Flowchart

```mermaid
flowchart TD
    subgraph S1["1. Discovery & AI Intake"]
        A["Designer Uploads Call Audio or Transcript"] --> B["Save Media to Local Storage"]
        B --> C["Gemini AI Call-to-Draft Analysis"]
        C --> D["Create Project & v1 DRAFT (is_verified = FALSE)"]
    end

    subgraph S2["2. Mumbai Site Verification"]
        D --> E["Site Visit: Measure Rooms & Capture Photos"]
        E --> F["Upload Room Photos (Beams, Columns, Offsets, Switchboards)"]
        F --> G["Update Exact Dimensions & Set is_verified = TRUE"]
    end

    subgraph S3["3. Template Match & 3D Walkthrough"]
        G --> H["Match Top 5-6 Options per Slot from Studio Rate Card"]
        H --> I["Client Opens Parametric Three.js 3D Walkthrough"]
        I --> J["Swap Wall, POP Ceiling & Laminate Swatches"]
        J --> K["Recalculate Decimal INR + GST & Update Budget-Delta HUD"]
        K -->|More Changes| J
    end

    subgraph S4["4. Atomic Approval, GST Invoice & Revision"]
        K -->|Ready to Approve| L{"All Rooms is_verified = TRUE & OTP Valid?"}
        L -->|No| M["Reject Lock (HTTP 422 / 400)"]
        L -->|Yes| N["TX: Lock Version (FINAL_LOCKED) + Sequence Lock"]
        N --> O["Generate Gapless GST Proforma / Tax Invoice PDF"]
        O --> P{"Post-Lock Change Requested?"}
        P -->|Direct Edit Attempt| Q["Reject with HTTP 409 Conflict"]
        P -->|Paid Revision Approved| R["Clone v1 to Editable v2 (DRAFT)"]
        R --> I
    end
```

---

## 2. AI Call + Room Photo Analysis Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Designer as Browser (Designer UI)
    participant API as FastAPI Backend
    participant Storage as Local Storage (./local_storage)
    participant Gemini as Gemini API
    participant Schema as Pydantic v2 Validator
    participant DB as MySQL 8 (Tenant-Scoped)

    Designer->>API: POST /api/projects/from-call (audio/transcript + client info)
    API->>Storage: Save call media under /studios/{studio_id}/projects/{id}/calls/
    Storage-->>API: Return relative file path & /files URL
    API->>Gemini: Send Hinglish/English audio/text + structured JSON prompt
    Gemini-->>API: Return raw JSON (rooms, rough dims, finish hints, budget)
    API->>Schema: Validate strictly (Decimal currency, room enums, bounds)
    Schema-->>API: Validated CallDraftPayload
    API->>DB: INSERT project, version v1 (DRAFT), rooms (is_verified=FALSE)
    DB-->>API: Committed IDs
    API-->>Designer: 201 Created (Draft Project & Unverified Rooms)

    Designer->>API: POST /api/rooms/{room_id}/photos (site photo + tag BEAM/COLUMN)
    API->>Storage: Save photo under /studios/{studio_id}/projects/{id}/rooms/{room_id}/
    Storage-->>API: Return /files URL
    API->>Gemini: Optional vision check for beam drop / column / switchboard notes
    Gemini-->>API: Return structured site constraint annotations
    API->>Schema: Validate RoomPhotoAnalysis schema
    Schema-->>API: Validated metadata
    API->>DB: INSERT project_room_photos (scoped by studio_id)
    DB-->>API: Committed photo record
    API-->>Designer: 201 Created (Photo URL + Site Annotations)
```

---

## 3. Live 3D Swap & Atomic Lock Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Client as Client Three.js Walkthrough
    participant API as FastAPI Backend
    participant Pricing as Decimal Pricing Engine
    participant Storage as Local Storage (./local_storage)
    participant DB as MySQL 8 (InnoDB Row Locks)

    rect rgb(235, 245, 255)
        Note over Client,DB: Flow A — Live 3D Material Swap (Wall / POP / Laminate)
        Client->>API: POST /api/versions/{ver_id}/swap (slot_option_id)
        API->>DB: BEGIN TX & SELECT * FROM project_versions WHERE id=? AND studio_id=? FOR UPDATE
        alt Version status == FINAL_LOCKED
            DB-->>API: Row locked (status=FINAL_LOCKED)
            API->>DB: ROLLBACK
            API-->>Client: 409 Conflict (Locked version cannot be modified)
        else Version status == DRAFT
            API->>DB: Update active version_slot_options for target room+slot
            API->>Pricing: Compute exact Decimal line totals, GST split, live_total, budget_delta
            Pricing-->>API: Exact Decimal Totals
            API->>DB: UPDATE project_versions totals & INSERT selection_audit_logs
            API->>DB: COMMIT
            API-->>Client: 200 OK (Synced HUD totals, Green/Amber delta, texture params)
            Client->>Client: Apply Three.js material swap & refresh Budget-Delta Bar
        end
    end

    rect rgb(235, 255, 240)
        Note over Client,DB: Flow B — Atomic OTP Hard Lock & Gapless GST Invoice
        Client->>API: POST /api/versions/{ver_id}/lock (otp_code)
        API->>DB: BEGIN TX & SELECT * FROM project_versions WHERE id=? AND studio_id=? FOR UPDATE
        API->>DB: Check all project_rooms have is_verified = TRUE
        alt Any Room Unverified or Invalid OTP
            API->>DB: ROLLBACK
            API-->>Client: 422 Unprocessable Entity (Site verification required) / 400 Invalid OTP
        else Verified & OTP Valid
            API->>DB: SELECT * FROM studio_sequences WHERE studio_id=? AND fy=? FOR UPDATE
            API->>DB: Increment last_seq -> Gapless Invoice No (e.g. INV/2026-27/0001)
            API->>Pricing: Finalize taxable subtotal, CGST+SGST or IGST, grand_total (Decimal)
            Pricing-->>API: Final Immutable Invoice Figures
            API->>DB: UPDATE project_versions SET status=FINAL_LOCKED & INSERT invoices + audit_log
            API->>DB: COMMIT
            API->>Storage: Render & write GST Invoice PDF to ./local_storage
            Storage-->>API: Return /files/.../invoice.pdf
            API-->>Client: 200 OK (FINAL_LOCKED status + GST Invoice PDF URL)
        end
    end
```

---

## 4. Multi-Tenant Database ER Diagram

> Every tenant-owned table carries an indexed `studio_id` foreign key. All monetary columns use MySQL `DECIMAL(12, 2)`.

```mermaid
erDiagram
    studios ||--o{ users : "employs"
    studios ||--o{ rate_card_items : "defines"
    studios ||--o{ projects : "owns"
    studios ||--o{ studio_sequences : "tracks_fy_numbers"
    studios ||--o{ invoices : "issues"

    projects ||--o{ project_versions : "has_versions"
    project_versions ||--o{ project_versions : "parent_revision"
    project_versions ||--o{ project_rooms : "contains_rooms"
    project_rooms ||--o{ project_room_photos : "has_site_photos"
    project_versions ||--o{ version_slot_options : "shortlists_options"
    project_rooms ||--o{ version_slot_options : "customizes_slots"
    rate_card_items ||--o{ version_slot_options : "prices_from"
    project_versions ||--o{ selection_audit_logs : "audits_changes"
    users ||--o{ selection_audit_logs : "performs_action"
    project_versions ||--o| invoices : "generates_gst_invoice"

    studios {
        bigint id PK
        varchar name
        varchar gstin
        char state_code "2-digit GST state code"
        varchar invoice_prefix
        datetime created_at
    }

    users {
        bigint id PK
        bigint studio_id FK
        varchar email
        varchar password_hash
        enum role "SUPER_ADMIN, DESIGNER, CLIENT"
        datetime created_at
    }

    rate_card_items {
        bigint id PK
        bigint studio_id FK
        varchar name
        enum slot_category "WALL, POP_CEILING, LAMINATE, GENERAL"
        enum unit_type "SQFT, SHEET, METER, LUMPSUM"
        decimal unit_rate "DECIMAL(12,2)"
        varchar sac_hsn_code
        decimal gst_rate_pct "DECIMAL(5,2)"
        json material_meta "Three.js color/texture/roughness"
    }

    projects {
        bigint id PK
        bigint studio_id FK
        varchar title
        varchar client_name
        varchar client_phone
        varchar client_gstin "Nullable for B2C"
        char client_state_code
        decimal target_budget "DECIMAL(12,2)"
        varchar call_audio_path
        text ai_summary
    }

    project_versions {
        bigint id PK
        bigint studio_id FK
        bigint project_id FK
        bigint parent_version_id FK "Nullable for v1"
        int version_number
        enum status "DRAFT, FINAL_LOCKED"
        boolean is_paid_revision
        decimal revision_fee "DECIMAL(12,2)"
        decimal subtotal "DECIMAL(12,2)"
        decimal gst_total "DECIMAL(12,2)"
        decimal live_total "DECIMAL(12,2)"
        decimal budget_delta "DECIMAL(12,2)"
        datetime locked_at
    }

    project_rooms {
        bigint id PK
        bigint studio_id FK
        bigint version_id FK
        varchar room_code "MAIN_DOOR, HALL, KITCHEN, MASTER_BEDROOM, WASHROOM"
        varchar display_name
        decimal length_ft "DECIMAL(8,2)"
        decimal width_ft "DECIMAL(8,2)"
        decimal height_ft "DECIMAL(8,2)"
        boolean is_verified "Must be TRUE before lock"
        text site_notes
    }

    project_room_photos {
        bigint id PK
        bigint studio_id FK
        bigint room_id FK
        varchar file_path
        enum photo_tag "BEAM, COLUMN, OFFSET, SWITCHBOARD, WINDOW, GENERAL"
        text caption
        json ai_annotations
        datetime uploaded_at
    }

    version_slot_options {
        bigint id PK
        bigint studio_id FK
        bigint version_id FK
        bigint room_id FK
        bigint rate_card_item_id FK
        enum slot_category "WALL, POP_CEILING, LAMINATE"
        varchar option_label
        enum unit_type "SQFT, SHEET, METER, LUMPSUM"
        decimal locked_rate "DECIMAL(12,2)"
        decimal computed_qty "DECIMAL(10,2)"
        decimal line_total "DECIMAL(12,2)"
        boolean is_selected
    }

    selection_audit_logs {
        bigint id PK
        bigint studio_id FK
        bigint version_id FK
        bigint actor_user_id FK
        varchar action "SWAP, VERIFY_ROOM, REBUILD_DIMS, FINAL_LOCK, CLONE_V2"
        json previous_state
        json new_state
        decimal delta_inr "DECIMAL(12,2)"
        datetime created_at
    }

    studio_sequences {
        bigint id PK
        bigint studio_id FK
        varchar financial_year "e.g. 2026-27"
        varchar doc_type "INVOICE, PROFORMA"
        int last_number "Locked with SELECT FOR UPDATE"
    }

    invoices {
        bigint id PK
        bigint studio_id FK
        bigint version_id FK
        varchar invoice_number "Gapless sequential"
        enum tax_type "CGST_SGST, IGST"
        decimal taxable_amount "DECIMAL(12,2)"
        decimal cgst_amount "DECIMAL(12,2)"
        decimal sgst_amount "DECIMAL(12,2)"
        decimal igst_amount "DECIMAL(12,2)"
        decimal grand_total "DECIMAL(12,2)"
        varchar pdf_path
        datetime issued_at
    }
```

---

## 5. Measurement & Pricing Formula Flow

Every quantity, unit rate, line total, tax component, and budget delta is computed strictly in Python `decimal.Decimal` (`ROUND_HALF_UP`, 2 decimal places for INR) and stored in MySQL `DECIMAL(12, 2)`.

```mermaid
flowchart LR
    subgraph G["1. Room Geometry (ft)"]
        D["Room Dimensions: L, W, H (Decimal)"]
        D --> WA["Wall Area = 2 * (L + W) * H"]
        D --> CA["Ceiling Area = L * W"]
        D --> PM["Perimeter = 2 * (L + W)"]
    end

    subgraph U["2. Unit Quantity Engine"]
        WA --> SQ["SQFT: qty = area (sq ft)"]
        CA --> SQ
        WA --> SH["SHEET: qty = ceil(area / 32) (8x4 ft Sheet)"]
        PM --> MT["METER: qty = perimeter * 0.3048"]
        D --> LS["LUMPSUM: qty = 1 (Fixed Package)"]
    end

    subgraph P["3. Exact Decimal Line & Subtotal"]
        SQ --> LT["line_total = round(qty * locked_rate, 2)"]
        SH --> LT
        MT --> LT
        LS --> LT
        LT --> SUB["subtotal = sum(selected line_totals) + revision_fee"]
    end

    subgraph T["4. Indian GST & Budget Delta"]
        SUB --> CHK{"studio.state_code == client.state_code?"}
        CHK -->|Yes: Intra-State| INTRA["CGST = 9% & SGST = 9% (IGST = 0.00)"]
        CHK -->|No: Inter-State| INTER["IGST = 18% (CGST = 0.00, SGST = 0.00)"]
        INTRA --> TOT["live_total = subtotal + cgst + sgst"]
        INTER --> TOT2["live_total = subtotal + igst"]
        TOT --> DEL["budget_delta = live_total - target_budget"]
        TOT2 --> DEL
    end
```

### Exact Pricing Reference Table

| Unit Type | Primary Use Case | Exact `Decimal` Formula | Mumbai Example (`12 × 10 × 9.5 ft` Bedroom) |
| :--- | :--- | :--- | :--- |
| **`SQFT`** | Wall paints, POP false ceilings, wall paneling | `qty = area_sqft`<br>`line_total = (qty * rate).quantize(Decimal("0.01"))` | Ceiling `12 × 10 = 120.00 sq ft` @ `₹145.00/sqft` = **`₹17,400.00`** |
| **`SHEET`** | Laminates, acrylic sheets, plywood (standard `8 × 4 ft = 32 sq ft` sheet) | `sheets = Decimal(math.ceil(area_sqft / Decimal("32")))`<br>`line_total = (sheets * rate).quantize(Decimal("0.01"))` | Wardrobe surface `70.00 sq ft` → `ceil(70 / 32) = 3 sheets` @ `₹2,850.00/sheet` = **`₹8,550.00`** |
| **`METER`** | Cove profile lights, skirting, cornice molding | `meters = (linear_ft * Decimal("0.3048")).quantize(Decimal("0.01"))`<br>`line_total = (meters * rate).quantize(Decimal("0.01"))` | Perimeter `44 ft × 0.3048 = 13.41 m` @ `₹650.00/m` = **`₹8,716.50`** |
| **`LUMPSUM`** | Main door polish kit, washroom vanity combo, revision fee | `qty = Decimal("1.00")`<br>`line_total = rate.quantize(Decimal("0.01"))` | Fixed package @ `₹18,500.00` = **`₹18,500.00`** |

> **Rounding & GST Rule:** Line totals are rounded half-up to 2 decimal places (`Decimal("0.01")`). For intra-state transactions (e.g., Maharashtra `27` → Maharashtra `27`), `CGST` and `SGST` are each computed at half the item/project GST rate (`9.00%` + `9.00%` for standard `18%` interior services, SAC `998391` / `995479`), ensuring `cgst + sgst == gst_total` with zero penny discrepancy.
