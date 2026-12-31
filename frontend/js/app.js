/**
 * Studio Kala — Calm Multi-View Architectural Studio Controller
 *
 * Manages 4 clean views + Per-Wall Independent Customization & Mounted Wall Decor:
 *   1. Showroom (3D Walkthrough Hero + Collapsible Material Studio with per-wall selection,
 *      raycasted aged-bronze highlight, 7 flush-mounted wall ornaments, 6 PBR walls,
 *      6 textured POP ceilings, 4 statement chandeliers, 4 lighting modes, 4 Hall couches)
 *   2. Measurements & Photos (Spacious Site Intake & Mumbai Photo Gallery)
 *   3. AI Call Draft (Hinglish/English Intake, Missing Flags & Top Templates)
 *   4. Quote & Lock (Editorial BOQ/GST Schedule with per-wall line items, Version History & OTP Lock)
 */

import { APIError, api } from "./api.js?v=10";
import {
  CHANDELIER_PRESETS,
  COUCH_PRESETS,
  FlatWalkthroughScene,
  KITCHEN_LAYOUT_PRESETS,
  LIGHTING_MODES,
  LIGHTING_MOODS,
  OPENING_PRESETS,
  WALL_DECOR_PRESETS,
  WARDROBE_STYLE_PRESETS,
  getRoomWallSpecs,
} from "./scene3d.js?v=10";

const DEFAULT_NEW_PROJECT_ROOMS = [
  {
    room_code: "MAIN_DOOR",
    display_name: "Main Door Foyer",
    length_ft: 6.0,
    width_ft: 5.0,
    height_ft: 9.5,
    wardrobe_sqft: 24.0,
    deduction_sqft: 22.0,
    site_notes: "Main safety door clearance & shoe rack niche",
  },
  {
    room_code: "HALL",
    display_name: "Living Hall",
    length_ft: 15.0,
    width_ft: 11.0,
    height_ft: 9.5,
    wardrobe_sqft: 48.0,
    deduction_sqft: 44.0,
    site_notes: "RCC ceiling beam depth & TV switchboard cutout",
  },
  {
    room_code: "KITCHEN",
    display_name: "Modular Kitchen",
    length_ft: 10.0,
    width_ft: 7.5,
    height_ft: 9.5,
    wardrobe_sqft: 84.0,
    deduction_sqft: 32.0,
    site_notes: "Parallel platform & gas pipeline offset",
  },
  {
    room_code: "MASTER_BEDROOM",
    display_name: "Master Bedroom",
    length_ft: 12.5,
    width_ft: 10.5,
    height_ft: 9.5,
    wardrobe_sqft: 92.0,
    deduction_sqft: 28.0,
    site_notes: "Corner column behind wardrobe & window ledge",
  },
  {
    room_code: "WASHROOM",
    display_name: "Master Washroom",
    length_ft: 7.0,
    width_ft: 4.5,
    height_ft: 8.5,
    wardrobe_sqft: 16.0,
    deduction_sqft: 18.0,
    site_notes: "Plumbing shaft offset & mirror vanity",
  },
];

const state = {
  activeView: "showroom",
  studio: null,
  rateCard: [],
  projects: [],
  version: null,
  hud: null,
  activeRoomId: null,
  selectedWallId: null, // null => "All Walls (Room)", or specific e.g. "hall_tv_wall"
  activeCategory: "WALL", // WALL | WALL_DECOR | POP_CEILING | LIGHTING | LAMINATE | FURNITURE
  activeCouchId: COUCH_PRESETS[0].id,
  activeChandelierId: CHANDELIER_PRESETS[0].id,
  activeLightingMode: "cove",
  activeLightingMood: "morning",
  showDecor: true,
  doorOpen: false,
  lookingAtCeiling: false,
  drawerCollapsed: false,
  lastAiProvider: null,
  lastVisionAnalysis: null,
  visionFiles: [],
  scene3d: null,
};

const SHORT_DOCK_LABELS = {
  MAIN_DOOR: "Main Door",
  HALL: "Living Hall",
  KITCHEN: "Kitchen",
  MASTER_BEDROOM: "Bedroom",
  WASHROOM: "Washroom",
};

const WALL_STYLE_SUBTITLES = {
  matte: "Satin Painted Gypsum",
  stucco: "Matte Warm Limewash",
  fluted: "Vertical Fluted Oak Paneling",
  linen: "Woven Linen Wallpaper",
  venetian: "Raw Micro-Cement",
  panel_moulding: "Minimalist Arch Wainscoting",
};

const POP_STYLE_SUBTITLES = {
  plain_pop: "Flush Matte Gypsum · Shadow Edge",
  cove_pop: "Double-Tray Recessed Cove · 3000K",
  wood_rafter: "Wooden Baffle Slatted Rafters",
  coffered_pop: "Concrete Coffered Grid",
  profile_pop: "Curved Organic Cloud · Halo Glow",
  cornice: "Fluted Border + Central Medallion",
};

// ---------------------------------------------------------------------------
// Exact Integer-Paise INR Math (Zero Float Drift)
// ---------------------------------------------------------------------------
function toPaise(decStr) {
  const s = String(decStr ?? "0").trim();
  const neg = s.startsWith("-");
  const clean = neg ? s.slice(1) : s;
  const [wholePart = "0", fracPart = ""] = clean.split(".");
  const padded = (fracPart + "00").slice(0, 2);
  const paise = parseInt(wholePart || "0", 10) * 100 + parseInt(padded || "0", 10);
  return neg ? -paise : paise;
}

function formatINR(val, { decimals = true } = {}) {
  const paise = typeof val === "number" ? Math.round(val) : toPaise(val);
  const neg = paise < 0;
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return decimals
    ? `${neg ? "-" : ""}₹${whole.toLocaleString("en-IN")}.${frac}`
    : `${neg ? "-" : ""}₹${whole.toLocaleString("en-IN")}`;
}

function computeWallOptionPricePaise(wallNetSqft, lockedRateStr) {
  const ratePaise = toPaise(lockedRateStr);
  const sqftHundredths = Math.round(Number(wallNetSqft) * 100);
  return Math.round((sqftHundredths * ratePaise) / 100);
}

function getActiveCouch() {
  return COUCH_PRESETS.find((c) => c.id === state.activeCouchId) || COUCH_PRESETS[0];
}

function getActiveChandelier() {
  return CHANDELIER_PRESETS.find((c) => c.id === state.activeChandelierId) || CHANDELIER_PRESETS[0];
}

function getCombinedBudgetTotals() {
  const hud = state.hud;
  if (!hud) return null;

  const couch = getActiveCouch();
  const chandelier = getActiveChandelier();

  const addonsSubP = toPaise(couch.priceInr) + toPaise(chandelier.priceInr);
  const addonsGstP = Math.round((addonsSubP * 18) / 100);

  const isInterState = toPaise(hud.igst_total) > 0;
  const addonsCgstP = isInterState ? 0 : Math.round(addonsGstP / 2);
  const addonsSgstP = isInterState ? 0 : addonsGstP - addonsCgstP;
  const addonsIgstP = isInterState ? addonsGstP : 0;

  const targetP = toPaise(hud.target_budget);
  const subtotalP = toPaise(hud.subtotal) + addonsSubP;
  const cgstP = toPaise(hud.cgst_total) + addonsCgstP;
  const sgstP = toPaise(hud.sgst_total) + addonsSgstP;
  const igstP = toPaise(hud.igst_total) + addonsIgstP;
  const gstP = toPaise(hud.gst_total) + addonsGstP;
  const liveTotalP = toPaise(hud.live_total) + addonsSubP + addonsGstP;
  const deltaP = liveTotalP - targetP;

  return {
    couch,
    chandelier,
    targetP,
    subtotalP,
    cgstP,
    sgstP,
    igstP,
    gstP,
    liveTotalP,
    deltaP,
    overBudget: deltaP > 0,
  };
}

function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function getActiveRoom() {
  if (!state.version || !state.version.rooms) return null;
  return (
    state.version.rooms.find((r) => r.id === state.activeRoomId) ||
    state.version.rooms[0] ||
    null
  );
}

function getSelectedWallSpec(room) {
  if (!room || !state.selectedWallId) return null;
  return getRoomWallSpecs(room).find((w) => w.wallId === state.selectedWallId) || null;
}

function getWallActiveOptionId(room, wallId) {
  const overrides = room.wall_overrides || {};
  if (wallId && overrides[wallId] && overrides[wallId].slot_option_id) {
    return overrides[wallId].slot_option_id;
  }
  const baseSel = (room.slot_options || []).find(
    (o) => o.slot_category === "WALL" && o.is_selected
  );
  return baseSel ? baseSel.id : null;
}

function getWallDecorState(room, wallId) {
  const overrides = room.wall_overrides || {};
  const d = wallId && overrides[wallId] && overrides[wallId].decor;
  return {
    preset_id: (d && d.preset_id) || "none",
    position: (d && d.position) || "center",
    u: d && typeof d.u === "number" ? d.u : null,
    v: d && typeof d.v === "number" ? d.v : null,
  };
}

function getHallRoom() {
  if (!state.version || !state.version.rooms) return null;
  return (
    state.version.rooms.find((r) => r.room_code === "HALL") ||
    state.version.rooms[0] ||
    null
  );
}

function getFurnitureRateItems(kind) {
  return (state.rateCard || []).filter(
    (item) =>
      item.slot_category === "FURNITURE" &&
      item.material_meta &&
      item.material_meta.kind === kind
  );
}

function getHallFurnitureState() {
  const hall = getHallRoom();
  const furn = (hall && hall.wall_overrides && hall.wall_overrides._furniture) || {};
  return {
    dining_item_code: furn.dining_item_code || "FURN-DINING-NONE",
    dining_u: typeof furn.dining_u === "number" ? furn.dining_u : 0.77,
    dining_w: typeof furn.dining_w === "number" ? furn.dining_w : 0.3,
    accent_item_code: furn.accent_item_code || "FURN-ACCENT-NONE",
    accent_u: typeof furn.accent_u === "number" ? furn.accent_u : 0.18,
    accent_w: typeof furn.accent_w === "number" ? furn.accent_w : 0.76,
  };
}

function getRateItemByCode(code) {
  return (state.rateCard || []).find((i) => i.item_code === code) || null;
}

function getRoomPlannerState(room) {
  const planner = (room && room.wall_overrides && room.wall_overrides._planner) || {};
  const lenFt = room ? Number(room.length_ft) : 10;
  const widFt = room ? Number(room.width_ft) : 8;
  const heiFt = room ? Number(room.height_ft) : 9.5;
  return {
    openings: Array.isArray(planner.openings) ? planner.openings.map((o) => ({ ...o })) : [],
    kitchen: planner.kitchen
      ? {
          layout: planner.kitchen.layout || "l_shaped",
          counter_length_ft: Number(planner.kitchen.counter_length_ft || 8.0),
          return_leg_ft: Number(planner.kitchen.return_leg_ft ?? 5.5),
          include_loft: planner.kitchen.include_loft !== false,
        }
      : {
          layout: "l_shaped",
          counter_length_ft: Number(Math.max(5.5, Math.min(lenFt - 1.2, 8.5)).toFixed(2)),
          return_leg_ft: Number(Math.max(3.5, Math.min(widFt - 2.0, 5.5)).toFixed(2)),
          include_loft: true,
        },
    wardrobe: planner.wardrobe
      ? {
          wall_side: planner.wardrobe.wall_side || "east",
          u: typeof planner.wardrobe.u === "number" ? planner.wardrobe.u : 0.5,
          width_ft: Number(planner.wardrobe.width_ft || 7.0),
          height_ft: Number(planner.wardrobe.height_ft || 8.0),
          depth_ft: Number(planner.wardrobe.depth_ft || 2.0),
          door_style: planner.wardrobe.door_style || "hinged",
        }
      : {
          wall_side: "east",
          u: 0.5,
          width_ft: Number(Math.min(7.5, Math.max(4.5, widFt - 3.0)).toFixed(2)),
          height_ft: Number(Math.min(8.2, Math.max(6.5, heiFt - 1.0)).toFixed(2)),
          depth_ft: 2.0,
          door_style: "hinged",
        },
  };
}

function isLocked() {
  return Boolean(state.version && state.version.status === "FINAL_LOCKED");
}

// ---------------------------------------------------------------------------
// Multi-View Navigation
// ---------------------------------------------------------------------------
function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.view === viewName);
  });

  const sections = {
    showroom: "view-showroom",
    measurements: "view-measurements",
    "ai-draft": "view-ai-draft",
    quote: "view-quote",
  };
  for (const [key, domId] of Object.entries(sections)) {
    document.getElementById(domId).classList.toggle("hidden", key !== viewName);
  }

  if (viewName === "showroom" && state.scene3d) {
    requestAnimationFrame(() => state.scene3d.resize());
  } else if (viewName === "measurements") {
    renderMeasurementsView();
  } else if (viewName === "ai-draft") {
    renderAiDraftView();
  } else if (viewName === "quote") {
    renderQuoteView();
  }
}

function setStudioTab(category) {
  state.activeCategory = category;
  document.querySelectorAll(".studio-tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.category === category);
  });

  const room = getActiveRoom();
  // Wall Decor always targets a specific single wall (defaults to the room's primary accent wall)
  if (category === "WALL_DECOR" && room && !state.selectedWallId) {
    const specs = getRoomWallSpecs(room);
    if (specs.length > 0) {
      state.selectedWallId = specs[0].wallId;
      state.scene3d.highlightWall(room.id, state.selectedWallId);
    }
  }
  renderMaterialStudio();
}

// ---------------------------------------------------------------------------
// Bootstrap & Data Sync
// ---------------------------------------------------------------------------
async function bootstrap() {
  const container = document.getElementById("threeContainer");
  state.scene3d = new FlatWalkthroughScene(container, {
    onRoomSelect: (roomId) => selectRoom(roomId),
    onWallSelect: (roomId, wallId, opts) => handleDirect3DWallClick(roomId, wallId, opts),
    onWallDecorMoved: (roomId, wallId, presetId, u, v) =>
      handleWallDecorDragged(roomId, wallId, presetId, u, v),
    onFloorFurnitureMoved: (roomId, furnitureKey, u, w) =>
      handleFloorFurnitureDragged(roomId, furnitureKey, u, w),
    onOpeningMoved: (roomId, openingId, newU) =>
      handleOpeningDragged(roomId, openingId, newU),
    onWardrobeMoved: (roomId, wallSide, newU) =>
      handleWardrobeDragged(roomId, wallSide, newU),
    onDoorToggle: (open) => {
      state.doorOpen = open;
      updateViewportButtons();
    },
    onCeilingViewChange: (isUp) => {
      state.lookingAtCeiling = isUp;
      updateViewportButtons();
    },
  });

  bindEvents();
  renderNewProjectRoomRows();

  try {
    const [studio, projects, rateCard] = await Promise.all([
      api.getStudio(),
      api.listProjects(),
      api.getRateCard(),
    ]);
    state.studio = studio;
    state.projects = projects;
    state.rateCard = rateCard || [];
    document.getElementById("studioName").textContent = studio.name;
    populateProjectAndVersionSelectors(projects);

    // Load original demo project (lowest id / first seeded) by default so user sees it untouched
    const initialVersionId = findInitialVersionId(projects);
    if (initialVersionId) {
      await loadVersion(initialVersionId);
    } else {
      switchView("ai-draft");
      showToast("No projects found. Create your first flat using '+ New Project'.", "info");
    }
  } catch (err) {
    showToast(`Failed to connect to backend API: ${err.message}`, "error");
  }
}

function findInitialVersionId(projects) {
  // Prefer seeded demo project id=1 if present, else newest project's latest version
  const demo = projects.find((p) => p.project.id === 1);
  if (demo && demo.versions && demo.versions.length > 0) return demo.versions[0].id;
  for (const item of projects) {
    if (item.versions && item.versions.length > 0) return item.versions[0].id;
  }
  return null;
}

function populateProjectAndVersionSelectors(projects, selectedVersionId = null) {
  const projSelect = document.getElementById("projectSelect");
  const verSelect = document.getElementById("versionSelect");
  projSelect.innerHTML = "";
  verSelect.innerHTML = "";

  let activeProjectEntry = null;
  if (selectedVersionId) {
    activeProjectEntry = projects.find((p) =>
      (p.versions || []).some((v) => Number(v.id) === Number(selectedVersionId))
    );
  }
  if (!activeProjectEntry) {
    activeProjectEntry = projects.find((p) => p.project.id === 1) || projects[0] || null;
  }

  for (const item of projects) {
    const opt = document.createElement("option");
    opt.value = item.project.id;
    opt.textContent = `${item.project.title} (${item.project.flat_type})`;
    if (activeProjectEntry && item.project.id === activeProjectEntry.project.id) {
      opt.selected = true;
    }
    projSelect.appendChild(opt);
  }

  if (activeProjectEntry) {
    for (const v of activeProjectEntry.versions || []) {
      const opt = document.createElement("option");
      opt.value = v.id;
      opt.textContent = `v${v.version_number}${v.is_paid_revision ? " Paid" : ""} · ${v.status}`;
      if (selectedVersionId && Number(selectedVersionId) === Number(v.id)) {
        opt.selected = true;
      }
      verSelect.appendChild(opt);
    }
  }
}

async function loadVersion(versionId, preserveRoomCode = null) {
  const [version, hud] = await Promise.all([
    api.getVersion(versionId),
    api.getHud(versionId),
  ]);
  state.version = version;
  state.hud = hud;

  populateProjectAndVersionSelectors(state.projects, version.id);

  let targetRoom = preserveRoomCode
    ? version.rooms.find((r) => r.room_code === preserveRoomCode)
    : null;
  if (!targetRoom) {
    targetRoom = version.rooms.find((r) => r.room_code === "HALL") || version.rooms[0] || null;
  }
  state.activeRoomId = targetRoom ? targetRoom.id : null;

  // Default to primary accent wall (e.g., hall_tv_wall) so user immediately sees per-wall power
  if (targetRoom) {
    const specs = getRoomWallSpecs(targetRoom);
    const keepValid = specs.some((w) => w.wallId === state.selectedWallId);
    if (!keepValid) {
      state.selectedWallId = specs[0] ? specs[0].wallId : null;
    }
  }

  state.scene3d.activeCouchPreset = state.activeCouchId;
  state.scene3d.activeChandelierId = state.activeChandelierId;
  state.scene3d.activeLightingMode = state.activeLightingMode;
  state.scene3d.activeLightingMood = state.activeLightingMood;
  state.scene3d.showDecor = state.showDecor;
  state.scene3d.selectedWallId = state.selectedWallId;
  state.scene3d.buildFlat(version.rooms, state.activeRoomId);

  renderTopBar();
  renderRoomDock();
  renderMaterialStudio();
  renderMeasurementsView();
  renderAiDraftView();
  renderQuoteView();
}

// ---------------------------------------------------------------------------
// Top Bar & Slim Live Budget Pill Strip
// ---------------------------------------------------------------------------
function renderTopBar() {
  const combined = getCombinedBudgetTotals();
  if (!combined) return;

  document.getElementById("hudTargetBudget").textContent = formatINR(combined.targetP, {
    decimals: false,
  });
  document.getElementById("hudLiveTotal").textContent = formatINR(combined.liveTotalP, {
    decimals: false,
  });

  const deltaEl = document.getElementById("hudDeltaPill");
  deltaEl.className = `delta-inline ${combined.overBudget ? "over" : "within"}`;
  deltaEl.textContent = combined.overBudget
    ? `+${formatINR(combined.deltaP, { decimals: false })} over`
    : `${formatINR(Math.abs(combined.deltaP), { decimals: false })} under`;

  const locked = isLocked();
  const topLockBtn = document.getElementById("btnTopLock");
  topLockBtn.textContent = locked ? "FINAL_LOCKED" : "Lock Quote";
  topLockBtn.className = locked ? "btn btn-oxblood" : "btn btn-primary";

  const banner = document.getElementById("lockedBanner");
  if (locked) {
    banner.classList.remove("hidden");
    const inv = state.version.invoice;
    document.getElementById("lockedBannerDetails").textContent = inv
      ? `FINAL_LOCKED · Invoice ${inv.invoice_number} issued. Further edits return HTTP 409 Conflict.`
      : "FINAL_LOCKED · Specification is immutable. Edits return HTTP 409 Conflict.";
    const pdfLink = document.getElementById("bannerPdfLink");
    if (inv && inv.pdf_url) {
      pdfLink.href = inv.pdf_url;
      pdfLink.classList.remove("hidden");
    } else {
      pdfLink.classList.add("hidden");
    }
  } else {
    banner.classList.add("hidden");
  }
}

function updateViewportButtons() {
  const doorBtn = document.getElementById("btnToggleDoor");
  doorBtn.textContent = state.doorOpen ? "Main Door: Open" : "Main Door: Closed";
  doorBtn.classList.toggle("active", state.doorOpen);

  document.getElementById("btnToggleDecor").classList.toggle("active", state.showDecor);

  const ceilBtn = document.getElementById("btnLookCeiling");
  ceilBtn.textContent = state.lookingAtCeiling ? "Eye-Level View" : "Look at Ceiling";
  ceilBtn.classList.toggle("active", state.lookingAtCeiling);

  document.getElementById("btnToggleStudioDrawer").textContent = state.drawerCollapsed
    ? "← Material Studio"
    : "Hide Studio →";
}

// ---------------------------------------------------------------------------
// View 1: Showroom — Bottom Room Dock & Per-Wall Material Studio Drawer
// ---------------------------------------------------------------------------
function renderRoomDock() {
  const nav = document.getElementById("streetviewNav");
  nav.innerHTML = "";
  if (!state.version) return;

  for (const room of state.version.rooms) {
    const label = SHORT_DOCK_LABELS[room.room_code] || room.display_name;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `room-dock-btn ${room.id === state.activeRoomId ? "active" : ""}`;
    btn.innerHTML = `
      <span class="nav-dot ${room.is_verified ? "ok" : "pending"}"></span>
      <span>${label}</span>
    `;
    btn.addEventListener("click", () => selectRoom(room.id));
    nav.appendChild(btn);
  }
}

function renderWallScopeBar(room) {
  const bar = document.getElementById("wallScopeBar");
  const isWallTab = state.activeCategory === "WALL" || state.activeCategory === "WALL_DECOR";
  bar.classList.toggle("hidden", !isWallTab);
  if (!isWallTab || !room) return;

  const specs = getRoomWallSpecs(room);
  const selectedSpec = getSelectedWallSpec(room);
  const editingLabel = document.getElementById("wallEditingLabel");
  const areaLabel = document.getElementById("wallEditingArea");

  if (selectedSpec) {
    editingLabel.textContent = `Editing: ${room.display_name} · ${selectedSpec.label}`;
    areaLabel.textContent = `${selectedSpec.netSqft} sq ft`;
  } else {
    editingLabel.textContent = `Editing: ${room.display_name} · All Walls`;
    const totalSqft = specs.reduce((acc, w) => acc + w.netSqft, 0).toFixed(0);
    areaLabel.textContent = `${totalSqft} sq ft`;
  }

  // Wall selector chips for THIS room only
  const chipsRow = document.getElementById("wallChipsRow");
  chipsRow.innerHTML = "";

  if (state.activeCategory === "WALL") {
    const allChip = document.createElement("button");
    allChip.type = "button";
    allChip.className = `wall-chip ${!state.selectedWallId ? "active" : ""}`;
    allChip.textContent = "All Walls (Room)";
    allChip.addEventListener("click", () => {
      state.selectedWallId = null;
      state.scene3d.highlightWall(room.id, null);
      renderMaterialStudio();
    });
    chipsRow.appendChild(allChip);
  }

  for (const spec of specs) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `wall-chip ${state.selectedWallId === spec.wallId ? "active" : ""}`;
    chip.textContent = spec.label;
    chip.addEventListener("click", () => {
      state.selectedWallId = spec.wallId;
      state.scene3d.highlightWall(room.id, spec.wallId);
      renderMaterialStudio();
    });
    chipsRow.appendChild(chip);
  }

  // Drag hint + Reset Position button inside Wall Decor tab
  const posBar = document.getElementById("wallPositionBar");
  const showPos = state.activeCategory === "WALL_DECOR" && Boolean(selectedSpec);
  posBar.classList.toggle("hidden", !showPos);
  if (showPos) {
    const curDecor = getWallDecorState(room, selectedSpec.wallId);
    const resetBtn = document.getElementById("btnResetDecorPos");
    resetBtn.disabled = !curDecor.preset_id || curDecor.preset_id === "none";
  }

  // "Apply to all walls in this room" shortcut when editing a single wall in Walls tab
  const applyAllBtn = document.getElementById("btnApplyAllRoomWalls");
  applyAllBtn.classList.toggle(
    "hidden",
    !(state.activeCategory === "WALL" && Boolean(selectedSpec))
  );
}

function renderMaterialStudio() {
  const room = getActiveRoom();
  const list = document.getElementById("swatchList");
  list.innerHTML = "";
  if (!room) return;

  const isKitchen = room.room_code === "KITCHEN";
  const isBedroom = room.room_code === "MASTER_BEDROOM" || room.room_code.includes("BEDROOM");
  document.getElementById("drawerRoomHeading").textContent =
    state.activeCategory === "FURNITURE"
      ? isKitchen
        ? "Modular Kitchen"
        : isBedroom
          ? "Bedroom Wardrobe"
          : "Living Hall Seating"
      : room.display_name;
  document.getElementById("drawerRoomDims").textContent =
    `${Number(room.length_ft)} × ${Number(room.width_ft)} ft`;

  renderWallScopeBar(room);

  // Category A: WALL DECOR (7 Flush-Mounted Ornaments for Selected Wall)
  if (state.activeCategory === "WALL_DECOR") {
    const selectedSpec = getSelectedWallSpec(room) || getRoomWallSpecs(room)[0];
    if (!selectedSpec) return;
    const curDecor = getWallDecorState(room, selectedSpec.wallId);

    for (const preset of WALL_DECOR_PRESETS) {
      const isSel = curDecor.preset_id === preset.id;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `swatch-card ${isSel ? "selected" : ""}`;
      card.innerHTML = `
        <div class="swatch-tile" style="background: linear-gradient(135deg, ${preset.color} 56%, ${preset.accent} 100%);"></div>
        <div class="swatch-body">
          <div class="swatch-title">${preset.name}</div>
          <div class="swatch-sub">${preset.subtitle}</div>
        </div>
        <div class="swatch-price">${isSel ? "Active" : preset.id === "none" ? "Clear" : "Mount"}</div>
      `;
      card.addEventListener("click", () =>
        handleWallDecorUpdate(selectedSpec.wallId, preset.id, {
          u: curDecor.u ?? 0.5,
          v: curDecor.v ?? 0.56,
          position: curDecor.u !== null ? "custom" : "center",
        })
      );
      list.appendChild(card);
    }
    return;
  }

  // Category B: LIGHTING & STATEMENT CHANDELIERS
  if (state.activeCategory === "LIGHTING") {
    const modeLabel = document.createElement("div");
    modeLabel.className = "drawer-section-label";
    modeLabel.textContent = "Ceiling Lighting Mood";
    list.appendChild(modeLabel);

    const modeGrid = document.createElement("div");
    modeGrid.className = "lighting-grid";
    for (const mode of LIGHTING_MODES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `lighting-tile ${mode.id === state.activeLightingMode ? "active" : ""}`;
      btn.innerHTML = `<strong>${mode.label}</strong><span>${mode.temp}</span>`;
      btn.addEventListener("click", () => {
        state.activeLightingMode = mode.id;
        state.scene3d.setLightingMode(mode.id);
        renderMaterialStudio();
        showToast(`Lighting set to ${mode.label}.`, "info");
      });
      modeGrid.appendChild(btn);
    }
    list.appendChild(modeGrid);

    const chandLabel = document.createElement("div");
    chandLabel.className = "drawer-section-label";
    chandLabel.textContent = "Statement Chandeliers & Pendants";
    list.appendChild(chandLabel);

    for (const ch of CHANDELIER_PRESETS) {
      const sel = ch.id === state.activeChandelierId;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `swatch-card ${sel ? "selected" : ""}`;
      card.innerHTML = `
        <div class="swatch-tile" style="background: linear-gradient(135deg, ${ch.color} 55%, ${ch.accent} 100%);"></div>
        <div class="swatch-body">
          <div class="swatch-title">${ch.name}</div>
          <div class="swatch-sub">${ch.subtitle}</div>
        </div>
        <div class="swatch-price">${formatINR(ch.priceInr, { decimals: false })}</div>
      `;
      card.addEventListener("click", () => handleChandelierSelect(ch));
      list.appendChild(card);
    }
    return;
  }

  // Category C: CONTEXTUAL ROOM PLANNER & FURNITURE
  // - Kitchen -> Modular Kitchen Builder (Straight / Parallel / L-Shaped) + Cabinet Finishes
  // - Bedrooms -> Resizable & Wall-Snappable Wardrobe Builder + Wardrobe Finishes
  // - Living Hall / Other -> Dining Set, Accent Chair & Modular Sofa
  if (state.activeCategory === "FURNITURE") {
    if (isKitchen) {
      renderKitchenPlannerPanel(room, list);
      return;
    }
    if (isBedroom) {
      renderWardrobePlannerPanel(room, list);
      return;
    }

    const furnState = getHallFurnitureState();
    const diningItems = getFurnitureRateItems("dining");
    const accentItems = getFurnitureRateItems("accent_chair");

    // Drag hint + Reset Floor Positions bar
    const dragBar = document.createElement("div");
    dragBar.className = "furn-drag-bar";
    dragBar.innerHTML = `
      <span class="wall-pos-caption">Drag dining set or chair on floor</span>
      <button id="btnResetFloorFurn" type="button" class="pos-chip">Reset Layout</button>
    `;
    dragBar.querySelector("#btnResetFloorFurn").addEventListener("click", handleResetFloorFurniture);
    list.appendChild(dragBar);

    const dinHeading = document.createElement("div");
    dinHeading.className = "drawer-section-label";
    dinHeading.textContent = "Dining Table & Chairs";
    list.appendChild(dinHeading);

    for (const item of diningItems) {
      const meta = item.material_meta || {};
      const sel = furnState.dining_item_code === item.item_code;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `swatch-card ${sel ? "selected" : ""}`;
      card.innerHTML = `
        <div class="swatch-tile" style="background: linear-gradient(135deg, ${meta.hex || "#7D5636"} 56%, ${meta.accent || "#D8CFC0"} 100%);"></div>
        <div class="swatch-body">
          <div class="swatch-title">${item.name}</div>
          <div class="swatch-sub">${meta.subtitle || item.description || ""}</div>
        </div>
        <div class="swatch-price">${formatINR(item.unit_rate, { decimals: false })}</div>
      `;
      card.addEventListener("click", () => handleDiningSelect(item));
      list.appendChild(card);
    }

    const accHeading = document.createElement("div");
    accHeading.className = "drawer-section-label";
    accHeading.textContent = "Accent Chair";
    list.appendChild(accHeading);

    for (const item of accentItems) {
      const meta = item.material_meta || {};
      const sel = furnState.accent_item_code === item.item_code;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `swatch-card ${sel ? "selected" : ""}`;
      card.innerHTML = `
        <div class="swatch-tile" style="background: linear-gradient(135deg, ${meta.hex || "#E8E1D5"} 56%, ${meta.accent || "#6E4A2E"} 100%);"></div>
        <div class="swatch-body">
          <div class="swatch-title">${item.name}</div>
          <div class="swatch-sub">${meta.subtitle || item.description || ""}</div>
        </div>
        <div class="swatch-price">${formatINR(item.unit_rate, { decimals: false })}</div>
      `;
      card.addEventListener("click", () => handleAccentChairSelect(item));
      list.appendChild(card);
    }

    const sofaHeading = document.createElement("div");
    sofaHeading.className = "drawer-section-label";
    sofaHeading.textContent = "Hall Sofa & Coffee Table";
    list.appendChild(sofaHeading);

    for (const preset of COUCH_PRESETS) {
      const sel = preset.id === state.activeCouchId;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `swatch-card ${sel ? "selected" : ""}`;
      card.innerHTML = `
        <div class="swatch-tile" style="background: linear-gradient(135deg, ${preset.color} 58%, ${preset.pillowColor} 100%);"></div>
        <div class="swatch-body">
          <div class="swatch-title">${preset.name}</div>
          <div class="swatch-sub">${preset.subtitle}</div>
        </div>
        <div class="swatch-price">${formatINR(preset.priceInr, { decimals: false })}</div>
      `;
      card.addEventListener("click", () => handleCouchSelect(preset));
      list.appendChild(card);
    }
    return;
  }

  // Categories D, E, F: WALL (Per-Wall or Room-All), POP_CEILING, LAMINATE
  const options = (room.slot_options || []).filter(
    (o) => o.slot_category === state.activeCategory
  );
  const selectedWallSpec = state.activeCategory === "WALL" ? getSelectedWallSpec(room) : null;
  const activeWallOptId =
    state.activeCategory === "WALL" ? getWallActiveOptionId(room, state.selectedWallId) : null;

  for (const opt of options) {
    const meta = opt.material_meta || {};
    const hex = meta.hex || "#E6DEC8";
    const accent = meta.accent || "#CFC7B8";

    let subtitle = meta.finish_label || opt.unit_type;
    if (state.activeCategory === "WALL" && WALL_STYLE_SUBTITLES[meta.pattern]) {
      subtitle = WALL_STYLE_SUBTITLES[meta.pattern];
    } else if (state.activeCategory === "POP_CEILING" && POP_STYLE_SUBTITLES[meta.pattern]) {
      subtitle = POP_STYLE_SUBTITLES[meta.pattern];
    }

    const isSelected =
      state.activeCategory === "WALL" ? opt.id === activeWallOptId : opt.is_selected;

    // Show exact single-wall INR price when targeting a single wall!
    const priceDisplay = selectedWallSpec
      ? formatINR(computeWallOptionPricePaise(selectedWallSpec.netSqft, opt.locked_rate), {
          decimals: false,
        })
      : formatINR(opt.line_total, { decimals: false });

    const card = document.createElement("button");
    card.type = "button";
    card.className = `swatch-card ${isSelected ? "selected" : ""}`;
    card.innerHTML = `
      <div class="swatch-tile" style="background: linear-gradient(135deg, ${hex} 58%, ${accent} 100%);"></div>
      <div class="swatch-body">
        <div class="swatch-title">${opt.option_label}</div>
        <div class="swatch-sub">${subtitle}</div>
      </div>
      <div class="swatch-price">${priceDisplay}</div>
    `;
    card.addEventListener("click", () => handleSwatchClick(opt));
    list.appendChild(card);
  }

  // Custom Window & Door Placement Panel directly inside the Walls tab!
  if (state.activeCategory === "WALL") {
    renderWallOpeningsPanel(room, list);
  }
}

function renderWallOpeningsPanel(room, list) {
  const specs = getRoomWallSpecs(room);
  const targetSpec = getSelectedWallSpec(room) || specs[0];
  if (!targetSpec) return;

  const planner = getRoomPlannerState(room);
  const wallOpenings = planner.openings.filter((o) => o.wall_id === targetSpec.wallId);

  const panel = document.createElement("div");
  panel.className = "planner-panel";
  panel.innerHTML = `
    <div class="planner-panel-head">
      <span class="planner-panel-title">Windows &amp; Doors · ${targetSpec.label}</span>
      <span class="mono muted-sm">${wallOpenings.length} placed</span>
    </div>
    <div class="muted-sm" style="font-size: 11px;">Add openings below, resize with sliders, or drag horizontally in 3D (auto 0.3m door clearance).</div>
    <div class="planner-add-grid" id="openingAddGrid"></div>
    <div id="openingItemsList" style="display:flex;flex-direction:column;gap:8px;"></div>
  `;

  const addGrid = panel.querySelector("#openingAddGrid");
  for (const preset of OPENING_PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "planner-add-btn";
    btn.innerHTML = `<strong>+ ${preset.kind === "window" ? "Window" : "Door"}</strong><div class="muted-sm" style="font-size:10px;">${preset.label}</div>`;
    btn.addEventListener("click", () => handleAddWallOpening(room, targetSpec, preset));
    addGrid.appendChild(btn);
  }

  const itemsList = panel.querySelector("#openingItemsList");
  for (const op of wallOpenings) {
    const presetMeta = OPENING_PRESETS.find((p) => p.id === op.preset);
    const card = document.createElement("div");
    card.className = "opening-item-card";
    const isWindow = op.kind === "window";
    card.innerHTML = `
      <div class="opening-item-head">
        <span>${presetMeta ? presetMeta.label : op.preset}</span>
        <button type="button" class="btn-link" data-rm-op="${op.id}">Remove</button>
      </div>
      <div class="planner-slider-row">
        <div class="planner-slider-top"><span>Width</span><strong class="op-w-val">${Number(op.width_ft).toFixed(1)} ft</strong></div>
        <input type="range" class="op-w-slider" min="1.5" max="${Math.min(12, Math.max(3, targetSpec.widthFt - 1.0)).toFixed(1)}" step="0.25" value="${Number(op.width_ft)}" />
      </div>
      <div class="planner-slider-row">
        <div class="planner-slider-top"><span>Height</span><strong class="op-h-val">${Number(op.height_ft).toFixed(1)} ft</strong></div>
        <input type="range" class="op-h-slider" min="1.5" max="${Math.min(9.2, Number(room.height_ft) - 0.5).toFixed(1)}" step="0.25" value="${Number(op.height_ft)}" />
      </div>
      ${
        isWindow
          ? `<div class="planner-slider-row">
               <div class="planner-slider-top"><span>Sill Height</span><strong class="op-s-val">${Number(op.sill_ft).toFixed(1)} ft</strong></div>
               <input type="range" class="op-s-slider" min="0" max="6.0" step="0.25" value="${Number(op.sill_ft)}" />
             </div>`
          : ""
      }
    `;

    card.querySelector("[data-rm-op]").addEventListener("click", () => {
      const next = getRoomPlannerState(room).openings.filter((x) => x.id !== op.id);
      state.scene3d.applyRoomOpenings(room.id, next);
      persistRoomPlanner(room, { openings: next }, "Removed wall opening.");
    });

    const syncSlider = (commit = false) => {
      const wVal = Number(card.querySelector(".op-w-slider").value);
      const hVal = Number(card.querySelector(".op-h-slider").value);
      const sSlider = card.querySelector(".op-s-slider");
      const sVal = sSlider ? Number(sSlider.value) : 0;
      card.querySelector(".op-w-val").textContent = `${wVal.toFixed(1)} ft`;
      card.querySelector(".op-h-val").textContent = `${hVal.toFixed(1)} ft`;
      if (sSlider) card.querySelector(".op-s-val").textContent = `${sVal.toFixed(1)} ft`;

      const next = getRoomPlannerState(room).openings.map((x) =>
        x.id === op.id
          ? { ...x, width_ft: wVal.toFixed(2), height_ft: hVal.toFixed(2), sill_ft: sVal.toFixed(2) }
          : x
      );
      state.scene3d.applyRoomOpenings(room.id, next);
      if (commit) {
        persistRoomPlanner(room, { openings: next }, "Saved opening dimensions.");
      }
    };

    for (const sl of card.querySelectorAll('input[type="range"]')) {
      sl.addEventListener("input", () => syncSlider(false));
      sl.addEventListener("change", () => syncSlider(true));
    }

    itemsList.appendChild(card);
  }

  list.appendChild(panel);
}

function renderKitchenPlannerPanel(room, list) {
  const planner = getRoomPlannerState(room);
  const k = planner.kitchen;
  const maxMain = Math.max(5.5, Math.min(16, Number(room.length_ft) - 0.5));
  const maxRet = Math.max(3.5, Math.min(12, k.layout === "parallel" ? Number(room.length_ft) - 0.5 : Number(room.width_ft) - 2.0));

  const panel = document.createElement("div");
  panel.className = "planner-panel";
  panel.innerHTML = `
    <div class="planner-panel-head">
      <span class="planner-panel-title">Modular Kitchen Layout</span>
      <span class="mono muted-sm" id="kitchenSqftLabel">${Number(room.wardrobe_sqft).toFixed(0)} sq ft</span>
    </div>
    <div class="planner-presets-grid" id="kitchenLayoutBtns"></div>
    <div class="planner-slider-row">
      <div class="planner-slider-top"><span>Main Counter Length</span><strong id="kMainVal">${k.counter_length_ft.toFixed(1)} ft</strong></div>
      <input type="range" id="kMainSlider" min="4.0" max="${maxMain.toFixed(1)}" step="0.25" value="${Math.min(maxMain, k.counter_length_ft)}" />
    </div>
    ${
      k.layout !== "straight"
        ? `<div class="planner-slider-row">
             <div class="planner-slider-top"><span>${k.layout === "parallel" ? "Parallel Counter" : "L-Return Leg"}</span><strong id="kRetVal">${k.return_leg_ft.toFixed(1)} ft</strong></div>
             <input type="range" id="kRetSlider" min="3.0" max="${maxRet.toFixed(1)}" step="0.25" value="${Math.min(maxRet, k.return_leg_ft)}" />
           </div>`
        : ""
    }
    <label class="vision-checkbox-row" style="padding:6px 8px;">
      <input type="checkbox" id="kLoftCheck" ${k.include_loft ? "checked" : ""} />
      <span>Include overhead ceiling loft cabinets</span>
    </label>
  `;

  const btns = panel.querySelector("#kitchenLayoutBtns");
  for (const preset of KITCHEN_LAYOUT_PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `planner-preset-btn ${k.layout === preset.id ? "active" : ""}`;
    b.textContent = preset.label.split(" ")[0];
    b.title = `${preset.label} — ${preset.subtitle}`;
    b.addEventListener("click", () => {
      const nextK = {
        layout: preset.id,
        counter_length_ft: k.counter_length_ft.toFixed(2),
        return_leg_ft: k.return_leg_ft.toFixed(2),
        include_loft: k.include_loft,
      };
      state.scene3d.applyKitchenPlanner(room.id, nextK);
      persistRoomPlanner(room, { kitchen: nextK }, `Kitchen layout set to ${preset.label}.`);
    });
    btns.appendChild(b);
  }

  const readKitchenForm = () => ({
    layout: k.layout,
    counter_length_ft: Number(panel.querySelector("#kMainSlider").value).toFixed(2),
    return_leg_ft: panel.querySelector("#kRetSlider")
      ? Number(panel.querySelector("#kRetSlider").value).toFixed(2)
      : k.return_leg_ft.toFixed(2),
    include_loft: panel.querySelector("#kLoftCheck").checked,
  });

  const onInput = () => {
    const cur = readKitchenForm();
    panel.querySelector("#kMainVal").textContent = `${Number(cur.counter_length_ft).toFixed(1)} ft`;
    const retEl = panel.querySelector("#kRetVal");
    if (retEl) retEl.textContent = `${Number(cur.return_leg_ft).toFixed(1)} ft`;
    state.scene3d.applyKitchenPlanner(room.id, cur);
  };
  const onCommit = () => {
    persistRoomPlanner(room, { kitchen: readKitchenForm() }, "Saved modular kitchen layout & updated INR quote.");
  };

  for (const sl of panel.querySelectorAll('input[type="range"]')) {
    sl.addEventListener("input", onInput);
    sl.addEventListener("change", onCommit);
  }
  panel.querySelector("#kLoftCheck").addEventListener("change", () => {
    onInput();
    onCommit();
  });

  list.appendChild(panel);

  // Quick Kitchen Cabinet Finishes (live rate_card_items LAMINATE swatches!)
  const finHeading = document.createElement("div");
  finHeading.className = "drawer-section-label";
  finHeading.textContent = "Cabinet Finishes (Live Rate Card)";
  list.appendChild(finHeading);

  const lamOpts = (room.slot_options || []).filter((o) => o.slot_category === "LAMINATE");
  for (const opt of lamOpts) {
    const meta = opt.material_meta || {};
    const card = document.createElement("button");
    card.type = "button";
    card.className = `swatch-card ${opt.is_selected ? "selected" : ""}`;
    card.innerHTML = `
      <div class="swatch-tile" style="background: linear-gradient(135deg, ${meta.hex || "#E6DEC8"} 58%, ${meta.accent || "#CFC7B8"} 100%);"></div>
      <div class="swatch-body">
        <div class="swatch-title">${opt.option_label}</div>
        <div class="swatch-sub">${meta.finish_label || opt.unit_type}</div>
      </div>
      <div class="swatch-price">${formatINR(opt.line_total, { decimals: false })}</div>
    `;
    card.addEventListener("click", () => handleSwatchClick(opt));
    list.appendChild(card);
  }
}

function renderWardrobePlannerPanel(room, list) {
  const planner = getRoomPlannerState(room);
  const w = planner.wardrobe;
  const estSqft = (w.width_ft * w.height_ft * (w.door_style === "loft_ceiling" ? 1.1 : 1.0)).toFixed(1);

  const panel = document.createElement("div");
  panel.className = "planner-panel";
  panel.innerHTML = `
    <div class="planner-panel-head">
      <span class="planner-panel-title">Resizable Wardrobe</span>
      <span class="mono muted-sm" id="wardSqftVal">${estSqft} sq ft</span>
    </div>
    <div class="muted-sm" style="font-size:11px;">Drag wardrobe in 3D to snap against any wall, or resize below to recalculate INR quote.</div>
    <div class="planner-presets-grid" id="wardStyleBtns"></div>
    <div class="planner-wall-chips" id="wardWallChips"></div>
    <div class="planner-slider-row">
      <div class="planner-slider-top"><span>Width (3–10 ft)</span><strong id="wWidVal">${w.width_ft.toFixed(1)} ft</strong></div>
      <input type="range" id="wWidSlider" min="3.0" max="10.0" step="0.25" value="${w.width_ft}" />
    </div>
    <div class="planner-slider-row">
      <div class="planner-slider-top"><span>Height (6–9.5 ft)</span><strong id="wHeiVal">${w.height_ft.toFixed(1)} ft</strong></div>
      <input type="range" id="wHeiSlider" min="6.0" max="9.5" step="0.25" value="${w.height_ft}" />
    </div>
    <div class="planner-slider-row">
      <div class="planner-slider-top"><span>Depth (1.5–2.5 ft)</span><strong id="wDepVal">${w.depth_ft.toFixed(1)} ft</strong></div>
      <input type="range" id="wDepSlider" min="1.5" max="2.5" step="0.1" value="${w.depth_ft}" />
    </div>
  `;

  const styleBtns = panel.querySelector("#wardStyleBtns");
  for (const st of WARDROBE_STYLE_PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `planner-preset-btn ${w.door_style === st.id ? "active" : ""}`;
    b.textContent = st.id === "hinged" ? "Hinged" : st.id === "sliding_mirror" ? "Sliding Mirror" : "Full + Loft";
    b.title = `${st.label} — ${st.subtitle}`;
    b.addEventListener("click", () => {
      const nextW = {
        ...w,
        width_ft: w.width_ft.toFixed(2),
        height_ft: (st.id === "loft_ceiling" ? Math.min(9.5, Number(room.height_ft)) : w.height_ft).toFixed(2),
        depth_ft: w.depth_ft.toFixed(2),
        door_style: st.id,
      };
      state.scene3d.applyWardrobePlanner(room.id, nextW);
      persistRoomPlanner(room, { wardrobe: nextW }, `Wardrobe style set to ${st.label}.`);
    });
    styleBtns.appendChild(b);
  }

  const wallChips = panel.querySelector("#wardWallChips");
  for (const side of ["east", "west", "north", "south"]) {
    const c = document.createElement("button");
    c.type = "button";
    c.className = `wall-chip ${w.wall_side === side ? "active" : ""}`;
    c.textContent = `${side.charAt(0).toUpperCase() + side.slice(1)} Wall`;
    c.addEventListener("click", () => {
      const nextW = {
        ...w,
        wall_side: side,
        u: 0.5,
        width_ft: w.width_ft.toFixed(2),
        height_ft: w.height_ft.toFixed(2),
        depth_ft: w.depth_ft.toFixed(2),
      };
      state.scene3d.applyWardrobePlanner(room.id, nextW);
      persistRoomPlanner(room, { wardrobe: nextW }, `Wardrobe snapped to ${side} wall.`);
    });
    wallChips.appendChild(c);
  }

  const readWardForm = () => ({
    wall_side: w.wall_side,
    u: w.u,
    width_ft: Number(panel.querySelector("#wWidSlider").value).toFixed(2),
    height_ft: Number(panel.querySelector("#wHeiSlider").value).toFixed(2),
    depth_ft: Number(panel.querySelector("#wDepSlider").value).toFixed(2),
    door_style: w.door_style,
  });

  const onInput = () => {
    const cur = readWardForm();
    panel.querySelector("#wWidVal").textContent = `${Number(cur.width_ft).toFixed(1)} ft`;
    panel.querySelector("#wHeiVal").textContent = `${Number(cur.height_ft).toFixed(1)} ft`;
    panel.querySelector("#wDepVal").textContent = `${Number(cur.depth_ft).toFixed(1)} ft`;
    const liveSqft = (
      Number(cur.width_ft) *
      Number(cur.height_ft) *
      (cur.door_style === "loft_ceiling" ? 1.1 : 1.0)
    ).toFixed(1);
    panel.querySelector("#wardSqftVal").textContent = `${liveSqft} sq ft`;
    state.scene3d.applyWardrobePlanner(room.id, cur);
  };
  const onCommit = () => {
    persistRoomPlanner(room, { wardrobe: readWardForm() }, "Wardrobe resized — INR quote updated.");
  };

  for (const sl of panel.querySelectorAll('input[type="range"]')) {
    sl.addEventListener("input", onInput);
    sl.addEventListener("change", onCommit);
  }

  list.appendChild(panel);

  // Quick Wardrobe Laminate Finishes (live rate_card_items!)
  const finHeading = document.createElement("div");
  finHeading.className = "drawer-section-label";
  finHeading.textContent = "Wardrobe Laminate Finishes";
  list.appendChild(finHeading);

  const lamOpts = (room.slot_options || []).filter((o) => o.slot_category === "LAMINATE");
  for (const opt of lamOpts) {
    const meta = opt.material_meta || {};
    const card = document.createElement("button");
    card.type = "button";
    card.className = `swatch-card ${opt.is_selected ? "selected" : ""}`;
    card.innerHTML = `
      <div class="swatch-tile" style="background: linear-gradient(135deg, ${meta.hex || "#E6DEC8"} 58%, ${meta.accent || "#CFC7B8"} 100%);"></div>
      <div class="swatch-body">
        <div class="swatch-title">${opt.option_label}</div>
        <div class="swatch-sub">${meta.finish_label || opt.unit_type}</div>
      </div>
      <div class="swatch-price">${formatINR(opt.line_total, { decimals: false })}</div>
    `;
    card.addEventListener("click", () => handleSwatchClick(opt));
    list.appendChild(card);
  }
}

// ---------------------------------------------------------------------------
// View 2: Measurements & Mumbai Site Photos
// ---------------------------------------------------------------------------
function renderMeasurementsView() {
  if (!state.version) return;
  const room = getActiveRoom();
  if (!room) return;

  const strip = document.getElementById("measRoomStrip");
  strip.innerHTML = "";
  for (const r of state.version.rooms) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `room-dock-btn ${r.id === room.id ? "active" : ""}`;
    btn.style.border = "1px solid var(--border-hairline)";
    btn.innerHTML = `<span class="nav-dot ${r.is_verified ? "ok" : "pending"}"></span><span>${r.display_name}</span>`;
    btn.addEventListener("click", () => selectRoom(r.id));
    strip.appendChild(btn);
  }

  document.getElementById("measRoomCode").textContent = room.room_code;
  document.getElementById("measRoomTitle").textContent = room.display_name;
  document.getElementById("photoCardTitle").textContent = `${room.display_name} — Site Photos`;

  const pill = document.getElementById("measVerifiedPill");
  pill.textContent = room.is_verified ? "Site Verified" : "Unverified";
  pill.className = `verify-pill ${room.is_verified ? "verified" : "unverified"}`;
  document.getElementById("btnToggleVerify").textContent = room.is_verified
    ? "Mark Unverified"
    : "Mark Room Verified";

  document.getElementById("inputLength").value = room.length_ft;
  document.getElementById("inputWidth").value = room.width_ft;
  document.getElementById("inputHeight").value = room.height_ft;
  document.getElementById("inputWardrobe").value = room.wardrobe_sqft;
  document.getElementById("inputDeduction").value = room.deduction_sqft;
  document.getElementById("inputSiteNotes").value = room.site_notes || "";

  const notice = document.getElementById("measUnverifiedNotice");
  if (state.hud && state.hud.all_rooms_verified) {
    notice.textContent = "All rooms site-verified — ready for OTP Hard Lock in Quote & Lock.";
    notice.style.color = "var(--budget-green)";
  } else if (state.hud) {
    notice.textContent = `Pending verification: ${state.hud.unverified_rooms.join(", ")}`;
    notice.style.color = "var(--budget-ochre)";
  }

  const photos = room.photos || [];
  document.getElementById("photoCountLabel").textContent = `${photos.length} photo${photos.length === 1 ? "" : "s"}`;
  const autoEstBtn = document.getElementById("btnAutoEstimateRoomPhotos");
  if (autoEstBtn) {
    autoEstBtn.disabled = photos.length === 0 || isLocked();
    autoEstBtn.title =
      photos.length === 0
        ? "Upload at least one photo for this room first"
        : "Run Gemini Vision on uploaded photos to estimate dimensions, beams & starter finishes";
  }
  const gallery = document.getElementById("photoGallery");
  gallery.innerHTML = "";

  if (photos.length === 0) {
    gallery.innerHTML = `
      <div class="muted-sm" style="grid-column: 1 / -1; padding: 14px 4px;">
        No site photos uploaded for ${room.display_name} yet. Upload photos of RCC beams,
        columns, offsets, windows, or switchboards above for site accuracy.
      </div>
    `;
    return;
  }

  for (const photo of photos) {
    const aiWarning = photo.ai_annotations?.beam_or_column_warning;
    const ded = photo.ai_annotations?.suggested_deduction_sqft;
    const card = document.createElement("div");
    card.className = "photo-card";
    card.innerHTML = `
      <a href="${photo.file_url}" target="_blank" rel="noopener">
        <img src="${photo.file_url}" alt="${photo.photo_tag} site photo" loading="lazy" />
      </a>
      <div class="photo-card-body">
        <div class="photo-card-top">
          <span class="tag-badge">${photo.photo_tag}</span>
          <button type="button" class="btn-link" data-del-photo="${photo.id}">Remove</button>
        </div>
        ${photo.caption ? `<div style="font-size: 12.5px;">${photo.caption}</div>` : ""}
        ${
          aiWarning
            ? `<div class="photo-ai-note">${aiWarning}${
                ded && Number(ded) > 0 ? ` (Suggested deduction: ${ded} sq ft)` : ""
              }</div>`
            : ""
        }
      </div>
    `;
    card.querySelector("[data-del-photo]").addEventListener("click", () => handleDeletePhoto(photo.id));
    gallery.appendChild(card);
  }
}

// ---------------------------------------------------------------------------
// View 3: AI Call Draft Studio
// ---------------------------------------------------------------------------
function renderAiDraftView() {
  if (!state.version) return;
  const proj = state.version.project;
  const room = getActiveRoom();

  document.getElementById("aiProviderBadge").textContent =
    state.lastAiProvider || `${proj.flat_type} · Active Draft`;
  document.getElementById("aiSummaryText").textContent =
    proj.ai_summary || "No discovery call summary attached yet.";

  const flags = [];
  if (state.hud && !state.hud.all_rooms_verified) {
    flags.push(`Unverified site measurements: ${state.hud.unverified_rooms.join(", ")} (verify before lock)`);
  }
  const roomsWithoutPhotos = state.version.rooms
    .filter((r) => !r.photos || r.photos.length === 0)
    .map((r) => r.display_name);
  if (roomsWithoutPhotos.length > 0) {
    flags.push(`Missing Mumbai site photos: ${roomsWithoutPhotos.join(", ")}`);
  }
  if (!proj.client_gstin) {
    flags.push("Client GSTIN not provided — invoice defaults to Unregistered B2C supply.");
  }
  if (!proj.call_audio_path) {
    flags.push("No discovery call audio file archived — transcript/manual intake only.");
  }

  // Include persisted Vision room missing_info_flags if present
  const visionRoomsFromState = state.version.rooms.filter(
    (r) => r.wall_overrides && r.wall_overrides._vision_meta
  );
  for (const r of visionRoomsFromState) {
    const vFlags = r.wall_overrides._vision_meta.missing_info_flags || [];
    for (const vf of vFlags) {
      flags.push(`${r.display_name}: ${vf}`);
    }
  }

  // Render Vision Room-by-Room Estimate Summary card if Vision analysis exists for this project
  const visionCard = document.getElementById("visionResultsCard");
  const visionList = document.getElementById("visionRoomSummaryList");
  const visionMeta = document.getElementById("visionSummaryMeta");
  const liveVision =
    state.lastVisionAnalysis && state.lastVisionAnalysis.projectId === proj.id
      ? state.lastVisionAnalysis
      : null;

  if (liveVision || visionRoomsFromState.length > 0) {
    visionCard.classList.remove("hidden");
    const providerLabel =
      (liveVision && liveVision.provider) ||
      (visionRoomsFromState[0]?.wall_overrides?._vision_meta?.provider) ||
      "vision";
    visionMeta.textContent =
      (liveVision && liveVision.payload?.summary) ||
      `Vision-drafted estimates (${providerLabel}) across ${visionRoomsFromState.length} room(s).`;

    visionList.innerHTML = "";
    const roomRows =
      visionRoomsFromState.length > 0
        ? visionRoomsFromState.map((r) => {
            const vm = r.wall_overrides._vision_meta || {};
            return {
              label: r.display_name,
              room_type: r.room_code,
              dims: `${r.length_ft} × ${r.width_ft} × ${r.height_ft} ft`,
              deduction: r.deduction_sqft,
              site_notes: r.site_notes || "",
              flags: vm.missing_info_flags || [],
              wall_style: vm.wall_style,
              ceiling_type: vm.ceiling_type,
              furniture_preset: vm.furniture_preset,
            };
          })
        : liveVision.payload.rooms.map((vr) => ({
            label: vr.label,
            room_type: vr.room_type,
            dims: `${vr.length_ft} × ${vr.width_ft} × ${vr.height_ft} ft`,
            deduction: vr.beam_window_deduction_sqft,
            site_notes: vr.site_notes,
            flags: vr.missing_info_flags || [],
            wall_style: vr.wall_style,
            ceiling_type: vr.ceiling_type,
            furniture_preset: vr.furniture_preset,
          }));

    for (const item of roomRows) {
      const card = document.createElement("div");
      card.className = "vision-room-card";
      const flagsHtml = (item.flags || [])
        .map((f) => `<span class="vision-flag-pill">⚠ ${f}</span>`)
        .join("");
      const chips = [
        item.wall_style ? `Wall: ${item.wall_style}` : null,
        item.ceiling_type ? `Ceiling: ${item.ceiling_type}` : null,
        item.furniture_preset ? `Furniture: ${item.furniture_preset}` : null,
      ]
        .filter(Boolean)
        .map((c) => `<span class="vision-starter-chip">${c}</span>`)
        .join("");
      card.innerHTML = `
        <div class="vision-room-head">
          <strong>${item.label} <span class="muted-sm mono">(${item.room_type})</span></strong>
          <span class="vision-room-dims">${item.dims} · Deduct ${item.deduction} sq ft</span>
        </div>
        <div class="vision-room-notes">${item.site_notes}</div>
        ${chips ? `<div class="vision-starter-row">${chips}</div>` : ""}
        ${flagsHtml ? `<div class="vision-flags-row">${flagsHtml}</div>` : ""}
      `;
      visionList.appendChild(card);
    }
  } else {
    visionCard.classList.add("hidden");
  }

  const flagsEl = document.getElementById("missingFlagsList");
  flagsEl.innerHTML = "";
  if (flags.length === 0) {
    flagsEl.innerHTML = `<div class="flag-item ok">All site checks, photos, and client intake fields are complete.</div>`;
  } else {
    for (const f of flags) {
      const div = document.createElement("div");
      div.className = "flag-item";
      div.textContent = f;
      flagsEl.appendChild(div);
    }
  }

  const tmplGrid = document.getElementById("templateMatchGrid");
  tmplGrid.innerHTML = "";
  const matched = room ? (room.slot_options || []).slice(0, 6) : [];
  for (const opt of matched) {
    const meta = opt.material_meta || {};
    const card = document.createElement("div");
    card.className = "template-card";
    card.innerHTML = `
      <div class="swatch-tile" style="background: linear-gradient(135deg, ${meta.hex || "#E6DEC8"} 58%, ${meta.accent || "#CFC7B8"} 100%);"></div>
      <div class="swatch-body">
        <div class="swatch-title">${opt.option_label}</div>
        <div class="swatch-sub">${opt.slot_category} · Match ${opt.match_score}% · ${formatINR(opt.line_total, { decimals: false })}</div>
      </div>
    `;
    tmplGrid.appendChild(card);
  }

  document.getElementById("aiJsonViewer").textContent = JSON.stringify(
    {
      project_id: proj.id,
      title: proj.title,
      flat_type: proj.flat_type,
      client_state_code: proj.client_state_code,
      target_budget_inr: proj.target_budget,
      rooms: state.version.rooms.map((r) => ({
        room_code: r.room_code,
        dims_ft: `${r.length_ft} x ${r.width_ft} x ${r.height_ft}`,
        is_verified: r.is_verified,
        wall_overrides: r.wall_overrides || {},
      })),
    },
    null,
    2
  );
}

// ---------------------------------------------------------------------------
// View 4: Quote & Lock (Editorial BOQ with Per-Wall Line Items)
// ---------------------------------------------------------------------------
function renderQuoteView() {
  if (!state.version || !state.hud) return;
  const combined = getCombinedBudgetTotals();
  const locked = isLocked();

  document.getElementById("quotePageTitle").textContent =
    `${state.version.project.title} — v${state.version.version_number}`;
  document.getElementById("quotePageSub").textContent =
    `Client: ${state.version.project.client_name} · State Code ${state.version.project.client_state_code} · GSTIN: ${state.version.project.client_gstin || "B2C Unregistered"}`;

  const badge = document.getElementById("quoteStatusBadge");
  badge.textContent = locked ? "FINAL_LOCKED" : `v${state.version.version_number} DRAFT`;
  badge.className = `status-pill ${locked ? "status-locked" : "status-draft"}`;

  const pdfBtn = document.getElementById("quotePdfBtn");
  if (locked && state.version.invoice?.pdf_url) {
    pdfBtn.href = state.version.invoice.pdf_url;
    pdfBtn.classList.remove("hidden");
  } else {
    pdfBtn.classList.add("hidden");
  }

  const tbody = document.getElementById("boqTableBody");
  tbody.innerHTML = "";

  for (const room of state.version.rooms) {
    const overrides = room.wall_overrides || {};
    const hasPerWallMaterials = Object.values(overrides).some(
      (cfg) => cfg && cfg.slot_option_id
    );
    const optsById = new Map((room.slot_options || []).map((o) => [o.id, o]));
    const baseWallOpt = (room.slot_options || []).find(
      (o) => o.slot_category === "WALL" && o.is_selected
    );

    // If this room has customized per-wall finishes, show wall-by-wall exact SQFT rows!
    if (hasPerWallMaterials) {
      for (const spec of getRoomWallSpecs(room)) {
        const cfg = overrides[spec.wallId] || {};
        const opt = (cfg.slot_option_id && optsById.get(cfg.slot_option_id)) || baseWallOpt;
        if (!opt) continue;
        const wallPaise = computeWallOptionPricePaise(spec.netSqft, opt.locked_rate);
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td><strong>${room.display_name}</strong> · ${spec.label}</td>
          <td>WALL</td>
          <td>${opt.option_label}</td>
          <td class="mono">${opt.sac_hsn_code}</td>
          <td class="num">${spec.netSqft.toFixed(2)} SQFT</td>
          <td class="num">${formatINR(opt.locked_rate)}</td>
          <td class="num"><strong>${formatINR(wallPaise)}</strong></td>
        `;
        tbody.appendChild(tr);
      }
    }

    const selected = (room.slot_options || []).filter((o) => o.is_selected);
    for (const opt of selected) {
      if (opt.slot_category === "WALL" && hasPerWallMaterials) continue;
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${room.display_name}</strong></td>
        <td>${opt.slot_category}</td>
        <td>${opt.option_label}</td>
        <td class="mono">${opt.sac_hsn_code}</td>
        <td class="num">${opt.computed_qty} ${opt.unit_type}</td>
        <td class="num">${formatINR(opt.locked_rate)}</td>
        <td class="num"><strong>${formatINR(opt.line_total)}</strong></td>
      `;
      tbody.appendChild(tr);
    }
  }

  // Persisted MySQL FURNITURE rate-card items (Dining Set & Accent Chair — already included in backend hud.subtotal!)
  const furnState = getHallFurnitureState();
  for (const code of [furnState.dining_item_code, furnState.accent_item_code]) {
    const rc = getRateItemByCode(code);
    if (rc && toPaise(rc.unit_rate) > 0) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>Living Hall</strong></td>
        <td>FURNITURE</td>
        <td>${rc.name}</td>
        <td class="mono">${rc.sac_hsn_code}</td>
        <td class="num">1.00 LUMPSUM</td>
        <td class="num">${formatINR(rc.unit_rate)}</td>
        <td class="num"><strong>${formatINR(rc.unit_rate)}</strong></td>
      `;
      tbody.appendChild(tr);
    }
  }

  for (const [rName, cat, desc, sac, price] of [
    ["Living Hall", "SEATING", `${combined.couch.name} (${combined.couch.subtitle})`, combined.couch.sacCode, combined.couch.priceInr],
    ["Showroom Lighting", "CHANDELIER", `${combined.chandelier.name} (${combined.chandelier.subtitle})`, combined.chandelier.sacCode, combined.chandelier.priceInr],
  ]) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${rName}</strong></td>
      <td>${cat}</td>
      <td>${desc}</td>
      <td class="mono">${sac}</td>
      <td class="num">1.00 LUMPSUM</td>
      <td class="num">${formatINR(price)}</td>
      <td class="num"><strong>${formatINR(price)}</strong></td>
    `;
    tbody.appendChild(tr);
  }

  if (toPaise(state.hud.revision_fee) > 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>Paid Revision v${state.hud.version_number}</strong></td>
      <td>REVISION</td>
      <td>Interior Design Revision &amp; Re-Estimation Fee</td>
      <td class="mono">998391</td>
      <td class="num">1.00 LUMPSUM</td>
      <td class="num">${formatINR(state.hud.revision_fee)}</td>
      <td class="num"><strong>${formatINR(state.hud.revision_fee)}</strong></td>
    `;
    tbody.appendChild(tr);
  }

  const taxHtml =
    combined.igstP > 0
      ? `<span>IGST (18%): <strong>${formatINR(combined.igstP)}</strong></span>`
      : `<span>CGST (9%): <strong>${formatINR(combined.cgstP)}</strong></span><span>SGST (9%): <strong>${formatINR(combined.sgstP)}</strong></span>`;

  document.getElementById("boqTotalsPanel").innerHTML = `
    <span>Taxable Subtotal: <strong>${formatINR(combined.subtotalP)}</strong></span>
    ${taxHtml}
    <span>Total GST: <strong>${formatINR(combined.gstP)}</strong></span>
    <span>Grand Total: <strong>${formatINR(combined.liveTotalP)}</strong></span>
  `;

  const gateAlert = document.getElementById("quoteLockGateAlert");
  const otpControls = document.getElementById("quoteOtpControls");
  const lockedInfo = document.getElementById("quoteLockedInfo");

  if (locked) {
    gateAlert.classList.add("hidden");
    otpControls.classList.add("hidden");
    lockedInfo.classList.remove("hidden");
    const inv = state.version.invoice;
    lockedInfo.innerHTML = inv
      ? `<strong>FINAL_LOCKED &amp; Invoiced (${inv.invoice_number})</strong><br/>
         Tax Regime: ${inv.tax_type === "CGST_SGST" ? "Intra-State CGST + SGST" : "Inter-State IGST"} · Place of Supply: ${inv.place_of_supply}<br/>
         Locked Quote Total (Backend Verified): <strong>${formatINR(inv.grand_total)}</strong>`
      : "<strong>FINAL_LOCKED</strong> — This version is immutable.";
  } else {
    lockedInfo.classList.add("hidden");
    otpControls.classList.remove("hidden");
    if (!state.hud.all_rooms_verified) {
      gateAlert.textContent = `Site Verification Gate (HTTP 422): Please verify ${state.hud.unverified_rooms.join(", ")} in Measurements & Photos before final locking.`;
      gateAlert.classList.remove("hidden");
    } else {
      gateAlert.classList.add("hidden");
    }
  }

  const historyEl = document.getElementById("versionHistoryList");
  historyEl.innerHTML = "";
  const currentProjEntry = state.projects.find((p) => p.project.id === state.version.project.id);
  for (const v of currentProjEntry ? currentProjEntry.versions : []) {
    const row = document.createElement("div");
    row.className = `version-row ${v.id === state.version.id ? "active" : ""}`;
    row.innerHTML = `
      <div>
        <strong>v${v.version_number}${v.is_paid_revision ? " (Paid Revision)" : ""}</strong>
        <div class="muted-sm mono">Backend Total: ${formatINR(v.live_total)}</div>
      </div>
      <span class="status-pill ${v.status === "FINAL_LOCKED" ? "status-locked" : "status-draft"}">${v.status}</span>
    `;
    row.addEventListener("click", () => loadVersion(v.id));
    historyEl.appendChild(row);
  }
  document.getElementById("btnConfirmClone").disabled = !locked;
}

// ---------------------------------------------------------------------------
// Interactive Actions (Direct 3D Wall Click, Per-Wall Swap, Wall Decor Mount)
// ---------------------------------------------------------------------------
function selectRoom(roomId) {
  if (state.activeRoomId === roomId) return;
  state.activeRoomId = roomId;
  const room = getActiveRoom();
  const specs = room ? getRoomWallSpecs(room) : [];
  state.selectedWallId = specs[0] ? specs[0].wallId : null;

  state.scene3d.focusRoom(roomId);
  state.scene3d.highlightWall(roomId, state.selectedWallId);

  renderRoomDock();
  renderMaterialStudio();
  renderMeasurementsView();
  renderAiDraftView();
}

function handleDirect3DWallClick(roomId, wallId, opts = {}) {
  const roomChanged = state.activeRoomId !== roomId;
  state.activeRoomId = roomId;
  state.selectedWallId = wallId;
  if (roomChanged) {
    state.scene3d.focusRoom(roomId);
  }
  state.scene3d.highlightWall(roomId, wallId);

  if (state.drawerCollapsed && !opts.silent) {
    state.drawerCollapsed = false;
    document.getElementById("materialDrawer").classList.remove("collapsed");
    updateViewportButtons();
    setTimeout(() => state.scene3d.resize(), 240);
  }
  if (!opts.silent && state.activeCategory !== "WALL" && state.activeCategory !== "WALL_DECOR") {
    setStudioTab("WALL");
  } else {
    renderMaterialStudio();
  }
  renderRoomDock();

  if (!opts.silent) {
    const room = getActiveRoom();
    const spec = getSelectedWallSpec(room);
    if (room && spec) {
      showToast(`Selected ${room.display_name} · ${spec.label} (${spec.netSqft} sq ft).`, "info");
    }
  }
}

async function handleSwatchClick(option) {
  const room = getActiveRoom();
  if (!room) return;

  // Per-Wall or Room-All Wall customization via PATCH /api/rooms/{room_id}/walls/{wall_id}
  if (option.slot_category === "WALL") {
    const targetingSingleWall = Boolean(state.selectedWallId);
    const targetWallId = targetingSingleWall ? state.selectedWallId : "all";
    try {
      const res = await api.customizeWall(room.id, targetWallId, {
        slot_option_id: option.id,
        apply_to_all_room_walls: !targetingSingleWall,
      });
      state.hud = res.hud;
      room.wall_overrides = res.room.wall_overrides;

      if (targetingSingleWall) {
        state.scene3d.applyWallMaterial(room.id, targetWallId, option.material_meta || {});
        const spec = getSelectedWallSpec(room);
        showToast(
          `Applied ${option.option_label} to ${room.display_name} · ${spec ? spec.label : targetWallId}.`,
          "success"
        );
      } else {
        for (const o of room.slot_options) {
          if (o.slot_category === "WALL") o.is_selected = o.id === option.id;
        }
        state.scene3d.applyRoomAllWallsMaterial(room.id, option.material_meta || {});
        showToast(`Applied ${option.option_label} to all walls in ${room.display_name}.`, "success");
      }

      renderTopBar();
      renderMaterialStudio();
      renderAiDraftView();
      renderQuoteView();
    } catch (err) {
      showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
    }
    return;
  }

  // POP Ceiling & Laminate swaps (room-scoped as before)
  if (option.is_selected && !isLocked()) return;
  try {
    const res = await api.swapOption(state.version.id, option.id);
    state.hud = res.hud;
    for (const o of room.slot_options) {
      if (o.slot_category === option.slot_category) o.is_selected = o.id === option.id;
    }
    state.scene3d.applySlotSwap(room.id, option.slot_category, option.material_meta || {});
    renderTopBar();
    renderMaterialStudio();
    renderQuoteView();
    showToast(`Applied ${option.option_label}.`, "success");
  } catch (err) {
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}
async function handleApplySelectedToAllRoomWalls() {
  const room = getActiveRoom();
  if (!room || !state.selectedWallId) return;
  const optId = getWallActiveOptionId(room, state.selectedWallId);
  const opt = (room.slot_options || []).find((o) => o.id === optId);
  if (!opt) return;

  try {
    const res = await api.customizeWall(room.id, "all", {
      slot_option_id: opt.id,
      apply_to_all_room_walls: true,
    });
    state.hud = res.hud;
    room.wall_overrides = res.room.wall_overrides;
    for (const o of room.slot_options) {
      if (o.slot_category === "WALL") o.is_selected = o.id === opt.id;
    }
    state.scene3d.applyRoomAllWallsMaterial(room.id, opt.material_meta || {});
    renderTopBar();
    renderMaterialStudio();
    renderQuoteView();
    showToast(`Applied ${opt.option_label} to all 4 walls of ${room.display_name}.`, "success");
  } catch (err) {
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}
async function handleWallDecorUpdate(wallId, presetId, placement = {}) {
  const room = getActiveRoom();
  if (!room || !wallId) return;
  const uVal = typeof placement.u === "number" ? placement.u : 0.5;
  const vVal = typeof placement.v === "number" ? placement.v : 0.56;
  const posVal = placement.position || "center";

  try {
    const res = await api.customizeWall(room.id, wallId, {
      decor: { preset_id: presetId, position: posVal, u: uVal, v: vVal },
    });
    state.hud = res.hud;
    room.wall_overrides = res.room.wall_overrides;
    state.scene3d.applyWallDecor(room.id, wallId, presetId, { u: uVal, v: vVal, position: posVal });
    renderMaterialStudio();
    renderAiDraftView();

    const presetObj = WALL_DECOR_PRESETS.find((p) => p.id === presetId);
    const spec = getRoomWallSpecs(room).find((w) => w.wallId === wallId);
    showToast(
      presetId === "none"
        ? `Cleared mounted decor on ${spec ? spec.label : wallId}.`
        : `Mounted ${presetObj ? presetObj.name : presetId} on ${spec ? spec.label : wallId} — drag it freely on the wall!`,
      "success"
    );
  } catch (err) {
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}
async function handleWallDecorDragged(roomId, wallId, presetId, u, v) {
  const room = (state.version?.rooms || []).find((r) => r.id === roomId);
  if (!room || !wallId || !presetId || presetId === "none") return;
  try {
    const res = await api.customizeWall(room.id, wallId, {
      decor: { preset_id: presetId, position: "custom", u, v },
    });
    state.hud = res.hud;
    room.wall_overrides = res.room.wall_overrides;
    renderMaterialStudio();
    renderAiDraftView();
    showToast("Saved wall decor placement.", "success");
  } catch (err) {
    // Revert visual placement if locked (409 Conflict)
    const cur = getWallDecorState(room, wallId);
    state.scene3d.applyWallDecor(room.id, wallId, cur.preset_id, cur);
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}

async function handleResetDecorPosition() {
  const room = getActiveRoom();
  const spec = getSelectedWallSpec(room);
  if (!room || !spec) return;
  const cur = getWallDecorState(room, spec.wallId);
  if (!cur.preset_id || cur.preset_id === "none") return;
  await handleWallDecorUpdate(spec.wallId, cur.preset_id, { u: 0.5, v: 0.56, position: "center" });
}

async function handleDiningSelect(rateItem) {
  const hall = getHallRoom();
  if (!hall) return;
  const furn = getHallFurnitureState();
  try {
    const res = await api.updateRoomFurniture(hall.id, {
      dining_item_code: rateItem.item_code,
      dining_u: furn.dining_u,
      dining_w: furn.dining_w,
    });
    state.hud = res.hud;
    hall.wall_overrides = res.room.wall_overrides;
    const presetId = (rateItem.material_meta && rateItem.material_meta.preset_id) || "dining_none";
    state.scene3d.applyFloorFurniture(hall.id, "dining", presetId, {
      u: furn.dining_u,
      w: furn.dining_w,
    });
    if (state.activeRoomId !== hall.id) selectRoom(hall.id);
    renderTopBar();
    renderMaterialStudio();
    renderQuoteView();
    showToast(`Dining set updated to ${rateItem.name}.`, "success");
  } catch (err) {
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}
async function handleAccentChairSelect(rateItem) {
  const hall = getHallRoom();
  if (!hall) return;
  const furn = getHallFurnitureState();
  try {
    const res = await api.updateRoomFurniture(hall.id, {
      accent_item_code: rateItem.item_code,
      accent_u: furn.accent_u,
      accent_w: furn.accent_w,
    });
    state.hud = res.hud;
    hall.wall_overrides = res.room.wall_overrides;
    const presetId = (rateItem.material_meta && rateItem.material_meta.preset_id) || "accent_none";
    state.scene3d.applyFloorFurniture(hall.id, "accent", presetId, {
      u: furn.accent_u,
      w: furn.accent_w,
    });
    if (state.activeRoomId !== hall.id) selectRoom(hall.id);
    renderTopBar();
    renderMaterialStudio();
    renderQuoteView();
    showToast(`Accent chair set to ${rateItem.name}.`, "success");
  } catch (err) {
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}
async function handleFloorFurnitureDragged(roomId, furnitureKey, u, w) {
  const room = (state.version?.rooms || []).find((r) => r.id === roomId);
  if (!room) return;
  const furn = getHallFurnitureState();
  const payload =
    furnitureKey === "dining"
      ? { dining_item_code: furn.dining_item_code, dining_u: u, dining_w: w }
      : { accent_item_code: furn.accent_item_code, accent_u: u, accent_w: w };
  try {
    const res = await api.updateRoomFurniture(room.id, payload);
    state.hud = res.hud;
    room.wall_overrides = res.room.wall_overrides;
    renderTopBar();
    showToast(`Saved ${furnitureKey === "dining" ? "dining set" : "accent chair"} floor position.`, "success");
  } catch (err) {
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}
async function handleResetFloorFurniture() {
  const hall = getHallRoom();
  if (!hall) return;
  const furn = getHallFurnitureState();
  try {
    const res = await api.updateRoomFurniture(hall.id, {
      dining_item_code: furn.dining_item_code,
      dining_u: 0.77,
      dining_w: 0.3,
      accent_item_code: furn.accent_item_code,
      accent_u: 0.18,
      accent_w: 0.76,
    });
    state.hud = res.hud;
    hall.wall_overrides = res.room.wall_overrides;
    const dItem = getRateItemByCode(furn.dining_item_code);
    const aItem = getRateItemByCode(furn.accent_item_code);
    state.scene3d.applyFloorFurniture(
      hall.id,
      "dining",
      (dItem && dItem.material_meta && dItem.material_meta.preset_id) || "dining_4_rect",
      { u: 0.77, w: 0.3 }
    );
    state.scene3d.applyFloorFurniture(
      hall.id,
      "accent",
      (aItem && aItem.material_meta && aItem.material_meta.preset_id) || "accent_none",
      { u: 0.18, w: 0.76 }
    );
    showToast("Floor furniture reset to default layout.", "info");
  } catch (err) {
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}

// ---------------------------------------------------------------------------
// Real-Time 3D Room Planner Handlers (Openings, Modular Kitchen, Wardrobe)
// ---------------------------------------------------------------------------
async function persistRoomPlanner(room, partialPayload, successMsg = null) {
  if (!room) return;
  try {
    const res = await api.updateRoomPlanner(room.id, partialPayload);
    state.hud = res.hud;
    room.wall_overrides = res.room.wall_overrides;
    room.wardrobe_sqft = res.room.wardrobe_sqft;
    if (res.room.slot_options) {
      room.slot_options = res.room.slot_options;
    }
    renderTopBar();
    renderMaterialStudio();
    renderMeasurementsView();
    renderQuoteView();
    if (successMsg) showToast(successMsg, "success");
  } catch (err) {
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}

function handleAddWallOpening(room, wallSpec, preset) {
  if (isLocked()) {
    showToast("409 Conflict: Version is FINAL_LOCKED. Clone v2 to modify openings.", "error");
    return;
  }
  const entry = state.scene3d.roomEntries.get(room.id);
  const wallObj = entry && entry.walls.get(wallSpec.wallId);
  const clampedWidthFt = Math.min(Number(preset.width_ft), Math.max(1.5, wallSpec.widthFt - 0.8));
  const widthM = clampedWidthFt * 0.3048;

  // Verify 0.3m door clearance before adding!
  let startU = 0.5;
  if (wallObj) {
    let check = state.scene3d.clampOpeningAlongWall(wallObj, 0, widthM);
    if (!check.valid) {
      // Try placing to the left or right of doorway with a compact 3.0 ft width
      const compactW = Math.min(widthM, 3.0 * 0.3048);
      check = state.scene3d.clampOpeningAlongWall(wallObj, -wallObj.spanM * 0.3, compactW);
      if (!check.valid) {
        showToast(check.reason || "Cannot overlap doorway frame (0.3m clearance required).", "error");
        return;
      }
      startU = check.u;
    } else {
      startU = check.u;
    }
  }

  const newOp = {
    id: `op_${Date.now().toString(36)}`,
    wall_id: wallSpec.wallId,
    kind: preset.kind,
    preset: preset.id,
    u: startU,
    width_ft: clampedWidthFt.toFixed(2),
    height_ft: Math.min(Number(preset.height_ft), Math.max(1.5, Number(room.height_ft) - 0.6)).toFixed(2),
    sill_ft: preset.kind === "door" ? "0.00" : Number(preset.sill_ft).toFixed(2),
  };

  const next = [...getRoomPlannerState(room).openings, newOp];
  state.scene3d.applyRoomOpenings(room.id, next);
  persistRoomPlanner(room, { openings: next }, `Added ${preset.label} on ${wallSpec.label}.`);
}

async function handleOpeningDragged(roomId, openingId, newU) {
  const room = (state.version?.rooms || []).find((r) => r.id === roomId);
  if (!room) return;
  const next = getRoomPlannerState(room).openings.map((o) =>
    o.id === openingId ? { ...o, u: newU } : o
  );
  await persistRoomPlanner(room, { openings: next }, "Saved wall opening position.");
}

async function handleWardrobeDragged(roomId, wallSide, newU) {
  const room = (state.version?.rooms || []).find((r) => r.id === roomId);
  if (!room) return;
  const cur = getRoomPlannerState(room).wardrobe;
  const nextW = {
    wall_side: wallSide,
    u: newU,
    width_ft: cur.width_ft.toFixed(2),
    height_ft: cur.height_ft.toFixed(2),
    depth_ft: cur.depth_ft.toFixed(2),
    door_style: cur.door_style,
  };
  await persistRoomPlanner(room, { wardrobe: nextW }, `Wardrobe snapped to ${wallSide} wall.`);
}

function syncLightingMoodButtons() {
  document.querySelectorAll("#lightingMoodBar .mood-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mood === state.activeLightingMood);
  });
}

function renderNewProjectRoomRows() {
  const tbody = document.getElementById("npRoomsBody");
  if (!tbody) return;
  tbody.innerHTML = "";
  for (const rm of DEFAULT_NEW_PROJECT_ROOMS) {
    const tr = document.createElement("tr");
    tr.dataset.roomCode = rm.room_code;
    tr.dataset.displayName = rm.display_name;
    tr.dataset.wardrobeSqft = rm.wardrobe_sqft;
    tr.innerHTML = `
      <td><input type="checkbox" class="np-use" checked /></td>
      <td><strong>${rm.display_name}</strong></td>
      <td><input type="number" class="np-len" step="0.01" min="2" max="80" value="${rm.length_ft}" required /></td>
      <td><input type="number" class="np-wid" step="0.01" min="2" max="80" value="${rm.width_ft}" required /></td>
      <td><input type="number" class="np-hei" step="0.01" min="7" max="18" value="${rm.height_ft}" required /></td>
      <td><input type="number" class="np-ded" step="0.5" min="0" max="400" value="${rm.deduction_sqft}" required /></td>
      <td><input type="text" class="np-notes" value="${rm.site_notes}" placeholder="Beams, columns, switchboards..." /></td>
    `;
    tbody.appendChild(tr);
  }
}

async function handleCreateManualProject(event) {
  event.preventDefault();
  const rows = Array.from(document.querySelectorAll("#npRoomsBody tr"));
  const rooms = [];
  for (const tr of rows) {
    if (!tr.querySelector(".np-use").checked) continue;
    rooms.push({
      room_code: tr.dataset.roomCode,
      display_name: tr.dataset.displayName,
      length_ft: String(Number(tr.querySelector(".np-len").value).toFixed(2)),
      width_ft: String(Number(tr.querySelector(".np-wid").value).toFixed(2)),
      height_ft: String(Number(tr.querySelector(".np-hei").value).toFixed(2)),
      wardrobe_sqft: String(Number(tr.dataset.wardrobeSqft || 40).toFixed(2)),
      deduction_sqft: String(Number(tr.querySelector(".np-ded").value).toFixed(2)),
      site_notes: tr.querySelector(".np-notes").value.trim() || null,
    });
  }
  if (rooms.length === 0) {
    showToast("Select at least one room to create a project.", "error");
    return;
  }

  const btn = document.getElementById("btnSubmitNewProj");
  btn.disabled = true;
  try {
    const res = await api.createManualProject({
      title: document.getElementById("npTitle").value.trim(),
      client_name: document.getElementById("npClientName").value.trim(),
      flat_type: document.getElementById("npFlatType").value,
      client_state_code: document.getElementById("npStateCode").value.trim(),
      target_budget: String(Number(document.getElementById("npBudget").value).toFixed(2)),
      rooms,
    });

    document.getElementById("newProjectModal").classList.add("hidden");
    document.getElementById("newProjectForm").reset();
    renderNewProjectRoomRows();

    state.projects = await api.listProjects();
    populateProjectAndVersionSelectors(state.projects, res.version.id);
    await loadVersion(res.version.id);
    switchView("showroom");
    showToast(`Created '${res.version.project.title}' — existing projects kept intact!`, "success");
  } catch (err) {
    showToast(`Create project failed: ${err.message}`, "error");
  } finally {
    btn.disabled = false;
  }
}

function handleCouchSelect(preset) {
  if (isLocked()) {
    showToast("409 Conflict: Version is FINAL_LOCKED. Clone v2 to modify Furniture.", "error");
    return;
  }
  state.activeCouchId = preset.id;
  state.scene3d.setCouchPreset(preset.id);
  const hall = (state.version?.rooms || []).find((r) => r.room_code === "HALL");
  if (hall && state.activeRoomId !== hall.id) selectRoom(hall.id);
  renderTopBar();
  renderMaterialStudio();
  renderQuoteView();
  showToast(`Hall seating set to ${preset.name}.`, "success");
}

function handleChandelierSelect(ch) {
  if (isLocked()) {
    showToast("409 Conflict: Version is FINAL_LOCKED. Clone v2 to modify Lighting.", "error");
    return;
  }
  state.activeChandelierId = ch.id;
  state.scene3d.setChandelierPreset(ch.id);
  renderTopBar();
  renderMaterialStudio();
  renderQuoteView();
  showToast(`Ceiling fixture set to ${ch.name}.`, "success");
}

async function saveRoomDimensions({ openShowroom = false } = {}) {
  const room = getActiveRoom();
  if (!room) return;
  const btn1 = document.getElementById("btnSaveDimsOnly");
  const btn2 = document.getElementById("btnSaveAndOpen3D");
  btn1.disabled = true;
  btn2.disabled = true;
  try {
    const payload = {
      length_ft: String(Number(document.getElementById("inputLength").value).toFixed(2)),
      width_ft: String(Number(document.getElementById("inputWidth").value).toFixed(2)),
      height_ft: String(Number(document.getElementById("inputHeight").value).toFixed(2)),
      wardrobe_sqft: String(Number(document.getElementById("inputWardrobe").value).toFixed(2)),
      deduction_sqft: String(Number(document.getElementById("inputDeduction").value).toFixed(2)),
      site_notes: document.getElementById("inputSiteNotes").value.trim() || null,
    };
    await api.updateRoomDimensions(room.id, payload);
    await loadVersion(state.version.id, room.room_code);
    showToast(`Saved ${room.display_name} measurements & recalculated INR totals.`, "success");
    if (openShowroom) switchView("showroom");
  } catch (err) {
    showToast(`${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  } finally {
    btn1.disabled = false;
    btn2.disabled = false;
  }
}

async function handleToggleVerify() {
  const room = getActiveRoom();
  if (!room) return;
  try {
    const nextVal = !room.is_verified;
    const res = await api.verifyRoom(room.id, nextVal);
    room.is_verified = res.room.is_verified;
    state.hud = res.hud;
    renderRoomDock();
    renderMeasurementsView();
    renderAiDraftView();
    renderQuoteView();
    showToast(`${room.display_name} marked ${nextVal ? "Site Verified" : "Unverified"}.`, "success");
  } catch (err) {
    showToast(`${err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}

async function handlePhotoUpload(event) {
  event.preventDefault();
  const room = getActiveRoom();
  if (!room) return;
  const fileInput = document.getElementById("photoFileInput");
  if (!fileInput.files || fileInput.files.length === 0) return;

  const fd = new FormData();
  fd.append("photo_file", fileInput.files[0]);
  fd.append("photo_tag", document.getElementById("photoTagSelect").value);
  fd.append("caption", document.getElementById("photoCaptionInput").value.trim());

  const btn = document.getElementById("btnUploadPhoto");
  btn.disabled = true;
  try {
    const photo = await api.uploadRoomPhoto(room.id, fd);
    room.photos = [photo, ...(room.photos || [])];
    fileInput.value = "";
    document.getElementById("photoCaptionInput").value = "";
    renderMeasurementsView();
    renderAiDraftView();
    showToast(`Uploaded ${photo.photo_tag} site photo.`, "success");
  } catch (err) {
    showToast(`${err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  } finally {
    btn.disabled = false;
  }
}

async function handleDeletePhoto(photoId) {
  const room = getActiveRoom();
  if (!room) return;
  try {
    await api.deleteRoomPhoto(room.id, photoId);
    room.photos = (room.photos || []).filter((p) => p.id !== photoId);
    renderMeasurementsView();
    renderAiDraftView();
    showToast("Site photo removed.", "info");
  } catch (err) {
    showToast(`${err.status === 409 ? "409 Conflict: " : ""}${err.message}`, "error");
  }
}

async function handleSubmitCallDraft(event) {
  event.preventDefault();
  const btn = document.getElementById("btnSubmitCallDraft");
  btn.disabled = true;
  try {
    const fd = new FormData();
    fd.append("title", document.getElementById("callTitle").value.trim());
    fd.append("client_name", document.getElementById("callClientName").value.trim());
    fd.append("flat_type", document.getElementById("callFlatType").value);
    fd.append("target_budget", document.getElementById("callBudget").value);
    fd.append("client_state_code", document.getElementById("callStateCode").value.trim());
    fd.append("call_transcript", document.getElementById("callTranscript").value.trim());
    const audio = document.getElementById("callAudioInput");
    if (audio.files && audio.files.length > 0) fd.append("audio_file", audio.files[0]);

    const res = await api.createProjectFromCall(fd);
    state.lastAiProvider = res.ai_provider;
    document.getElementById("callDraftForm").reset();
    state.projects = await api.listProjects();
    populateProjectAndVersionSelectors(state.projects, res.version.id);
    await loadVersion(res.version.id);
    showToast(`Draft created (${res.ai_provider}). Review flags or open Showroom.`, "success");
  } catch (err) {
    showToast(`AI Draft failed: ${err.message}`, "error");
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Gemini Vision Room-Draft Analyzer (Photos -> Parametric 3D Flat)
// ---------------------------------------------------------------------------
function renderVisionThumbnails() {
  const strip = document.getElementById("visionThumbStrip");
  const countEl = document.getElementById("visionSelectedCount");
  if (!strip || !countEl) return;

  const files = state.visionFiles || [];
  countEl.textContent = `${files.length} photo${files.length === 1 ? "" : "s"} selected`;
  strip.innerHTML = "";
  if (files.length === 0) {
    strip.classList.add("hidden");
    return;
  }
  strip.classList.remove("hidden");

  files.forEach((file, idx) => {
    const thumb = document.createElement("div");
    thumb.className = "vision-thumb";
    const url = URL.createObjectURL(file);
    thumb.innerHTML = `
      <img src="${url}" alt="${file.name}" />
      <button type="button" class="vision-thumb-rm" aria-label="Remove ${file.name}">×</button>
      <div class="vision-thumb-name" title="${file.name}">${file.name}</div>
    `;
    thumb.querySelector("img").addEventListener("load", () => URL.revokeObjectURL(url));
    thumb.querySelector(".vision-thumb-rm").addEventListener("click", (e) => {
      e.stopPropagation();
      state.visionFiles.splice(idx, 1);
      renderVisionThumbnails();
    });
    strip.appendChild(thumb);
  });
}

function addVisionFiles(fileList) {
  const incoming = Array.from(fileList || []).filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
  if (incoming.length === 0) return;
  state.visionFiles = [...state.visionFiles, ...incoming].slice(0, 12);
  renderVisionThumbnails();
}

function mapVisionLightingMode(mode) {
  const m = String(mode || "").toLowerCase();
  if (m.includes("spot")) return "spotlights";
  if (m.includes("pend")) return "pendant";
  if (m.includes("even")) return "evening";
  return "cove";
}

async function handleSubmitVisionPhotos(event) {
  event.preventDefault();
  if (!state.visionFiles || state.visionFiles.length === 0) {
    showToast("Please select or drop at least 1 room photo to analyze.", "error");
    return;
  }

  const createNew = document.getElementById("visionCreateNewProj").checked;
  const btn = document.getElementById("btnAnalyzeVisionPhotos");
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Inspecting room layout, beams & finishes...";

  try {
    const fd = new FormData();
    for (const file of state.visionFiles) {
      fd.append("photos", file, file.name);
    }

    const roomOverride = document.getElementById("visionRoomOverride").value.trim();
    const notes = document.getElementById("visionNotes").value.trim();
    if (roomOverride) fd.append("room_type", roomOverride);
    if (notes) fd.append("notes", notes);

    let res;
    if (createNew) {
      const title = document.getElementById("visionTitle").value.trim() || "Mumbai Flat — Photo Draft";
      const clientName = document.getElementById("visionClientName").value.trim() || "Walk-in Client";
      const flatType = document.getElementById("visionFlatType").value || "2BHK";
      const budget = document.getElementById("visionBudget").value || "500000";
      const stateCode = document.getElementById("visionStateCode").value.trim() || "27";
      fd.append("title", title);
      fd.append("client_name", clientName);
      fd.append("flat_type", flatType);
      fd.append("target_budget", String(Number(budget).toFixed(2)));
      fd.append("client_state_code", stateCode);
      res = await api.createProjectFromPhotos(fd);
    } else {
      const projId = state.version?.project?.id;
      if (!projId) throw new Error("No active project loaded.");
      fd.append("version_id", String(state.version.id));
      res = await api.analyzeProjectPhotos(projId, fd);
    }

    state.lastAiProvider = res.ai_provider;
    state.lastVisionAnalysis = {
      projectId: res.version.project.id,
      provider: res.ai_provider,
      payload: res.vision_analysis,
    };

    const hallEst = (res.vision_analysis?.rooms || []).find((r) => r.room_type === "HALL") || res.vision_analysis?.rooms?.[0];
    if (hallEst && hallEst.lighting_mode) {
      state.activeLightingMode = mapVisionLightingMode(hallEst.lighting_mode);
    }

    state.visionFiles = [];
    document.getElementById("visionPhotoInput").value = "";
    renderVisionThumbnails();

    state.projects = await api.listProjects();
    populateProjectAndVersionSelectors(state.projects, res.version.id);
    await loadVersion(res.version.id);
    showToast(
      `Vision drafted ${res.vision_analysis.rooms.length} room(s) (${res.ai_provider}). All rooms flagged unverified.`,
      "success"
    );
  } catch (err) {
    showToast(
      `${err instanceof APIError && err.status === 409 ? "409 Conflict: " : "Vision analysis failed: "}${err.message}`,
      "error"
    );
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
  }
}

async function handleAutoEstimateRoomPhotos() {
  const room = getActiveRoom();
  const proj = state.version?.project;
  if (!room || !proj) return;
  if (!room.photos || room.photos.length === 0) {
    showToast(`Upload at least one site photo for ${room.display_name} first.`, "error");
    return;
  }

  const btn = document.getElementById("btnAutoEstimateRoomPhotos");
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Inspecting uploaded photos...";

  try {
    const fd = new FormData();
    fd.append("room_id", String(room.id));
    fd.append("room_type", room.room_code);
    fd.append("version_id", String(state.version.id));
    const notesVal = document.getElementById("inputSiteNotes").value.trim();
    if (notesVal && !notesVal.startsWith("Estimated from")) fd.append("notes", notesVal);

    const res = await api.analyzeProjectPhotos(proj.id, fd);
    state.lastAiProvider = res.ai_provider;
    state.lastVisionAnalysis = {
      projectId: res.version.project.id,
      provider: res.ai_provider,
      payload: res.vision_analysis,
    };

    await loadVersion(res.version.id, room.room_code);
    showToast(
      `Auto-estimated ${room.display_name} from ${room.photos.length} photo(s) (${res.ai_provider}). Verify with tape measure before locking.`,
      "success"
    );
  } catch (err) {
    showToast(
      `${err instanceof APIError && err.status === 409 ? "409 Conflict: " : ""}${err.message}`,
      "error"
    );
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
    renderMeasurementsView();
  }
}

async function handleRequestOtp() {
  try {
    const res = await api.requestLockOtp(state.version.id);
    const hint = res.demo_otp_hint ? `Dev OTP: ${res.demo_otp_hint}` : "OTP sent";
    document.getElementById("otpHintText").textContent = hint;
    if (res.demo_otp_hint) document.getElementById("inputOtpCode").value = res.demo_otp_hint;
    showToast(`Approval OTP ready (${hint}).`, "success");
  } catch (err) {
    showToast(`HTTP ${err.status}: ${err.message}`, "error");
  }
}

async function handleConfirmLock() {
  const otp = document.getElementById("inputOtpCode").value.trim() || "123456";
  const docType = document.getElementById("lockDocType").value;
  const btn = document.getElementById("btnConfirmLock");
  btn.disabled = true;
  try {
    const res = await api.lockVersion(state.version.id, otp, docType);
    state.projects = await api.listProjects();
    populateProjectAndVersionSelectors(state.projects, state.version.id);
    await loadVersion(state.version.id, getActiveRoom()?.room_code);
    showToast(`FINAL_LOCKED! Issued ${res.invoice.invoice_number}.`, "success");
  } catch (err) {
    const unv = err.detail?.unverified_rooms ? ` (${err.detail.unverified_rooms.join(", ")})` : "";
    showToast(`HTTP ${err.status}: ${err.message}${unv}`, "error");
  } finally {
    btn.disabled = false;
  }
}

async function handleConfirmClone() {
  const fee = document.getElementById("inputRevisionFee").value || "15000.00";
  const remarks = document.getElementById("inputRevisionRemarks").value.trim() || null;
  const btn = document.getElementById("btnConfirmClone");
  btn.disabled = true;
  try {
    const newVer = await api.cloneRevision(state.version.id, fee, remarks);
    state.projects = await api.listProjects();
    populateProjectAndVersionSelectors(state.projects, newVer.id);
    await loadVersion(newVer.id, getActiveRoom()?.room_code);
    showToast(`Created editable Paid Revision v${newVer.version_number}.`, "success");
  } catch (err) {
    showToast(`Clone failed: ${err.message}`, "error");
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Bind Events
// ---------------------------------------------------------------------------
function bindEvents() {
  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.addEventListener("click", () => switchView(tab.dataset.view));
  });

  document.getElementById("budgetPillStrip").addEventListener("click", () => switchView("quote"));
  document.getElementById("btnTopLock").addEventListener("click", () => switchView("quote"));
  document.getElementById("bannerGoQuote").addEventListener("click", () => switchView("quote"));
  document.getElementById("btnSaveAndShowroomTop").addEventListener("click", () => switchView("showroom"));
  document.getElementById("btnOpenDraftInShowroom").addEventListener("click", () => switchView("showroom"));
  document.getElementById("btnQuoteBackShowroom").addEventListener("click", () => switchView("showroom"));

  document.getElementById("projectSelect").addEventListener("change", (e) => {
    const projectId = Number(e.target.value);
    const entry = state.projects.find((p) => Number(p.project.id) === projectId);
    if (entry && entry.versions && entry.versions.length > 0) {
      loadVersion(entry.versions[0].id);
    }
  });

  document.getElementById("versionSelect").addEventListener("change", (e) => {
    const id = Number(e.target.value);
    if (id) loadVersion(id);
  });

  // + New Project Modal
  const closeNewProj = () => document.getElementById("newProjectModal").classList.add("hidden");
  document.getElementById("btnOpenNewProject").addEventListener("click", () => {
    document.getElementById("newProjectModal").classList.remove("hidden");
  });
  document.getElementById("btnCloseNewProj").addEventListener("click", closeNewProj);
  document.getElementById("btnCancelNewProj").addEventListener("click", closeNewProj);
  document.getElementById("newProjectForm").addEventListener("submit", handleCreateManualProject);

  // Real-Time Architectural Lighting Mood Segmented Bar (Morning | Golden | Evening)
  document.querySelectorAll("#lightingMoodBar .mood-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const moodId = btn.dataset.mood;
      state.activeLightingMood = moodId;
      state.scene3d.setLightingMood(moodId);
      state.activeLightingMode = state.scene3d.activeLightingMode;
      syncLightingMoodButtons();
      if (state.activeCategory === "LIGHTING") renderMaterialStudio();
      const label = (LIGHTING_MOODS.find((m) => m.id === moodId) || {}).label || moodId;
      showToast(`Lighting Mood: ${label}`, "info");
    });
  });

  document.getElementById("btnCamCenter").addEventListener("click", () => {
    state.scene3d.focusRoomCenter();
  });
  document.getElementById("btnCamSeating").addEventListener("click", () => {
    state.scene3d.focusFromSeating();
  });
  document.getElementById("btnCamFaceWall").addEventListener("click", () => {
    const room = getActiveRoom();
    if (!room) return;
    const wallId = state.selectedWallId || getRoomWallSpecs(room)[0]?.wallId;
    if (wallId && !state.selectedWallId) {
      state.selectedWallId = wallId;
      renderMaterialStudio();
    }
    state.scene3d.focusSelectedWall(room.id, wallId);
  });
  document.getElementById("btnDismissHint").addEventListener("click", () => {
    document.getElementById("walkthroughHint").classList.add("hidden");
  });

  document.getElementById("btnLookCeiling").addEventListener("click", () => state.scene3d.toggleLookAtCeiling());
  document.getElementById("btnToggleDoor").addEventListener("click", () => state.scene3d.toggleMainDoor());
  document.getElementById("btnToggleDecor").addEventListener("click", () => {
    state.showDecor = !state.showDecor;
    state.scene3d.setShowDecor(state.showDecor);
    updateViewportButtons();
  });
  document.getElementById("btnResetCamera").addEventListener("click", () => state.scene3d.resetView());
  document.getElementById("btnToggleStudioDrawer").addEventListener("click", () => {
    state.drawerCollapsed = !state.drawerCollapsed;
    document.getElementById("materialDrawer").classList.toggle("collapsed", state.drawerCollapsed);
    updateViewportButtons();
    setTimeout(() => state.scene3d.resize(), 240);
  });

  document.querySelectorAll(".studio-tab").forEach((tab) => {
    tab.addEventListener("click", () => setStudioTab(tab.dataset.category));
  });

  document.getElementById("btnApplyAllRoomWalls").addEventListener("click", handleApplySelectedToAllRoomWalls);
  document.getElementById("btnResetDecorPos").addEventListener("click", handleResetDecorPosition);

  document.getElementById("dimensionsForm").addEventListener("submit", (e) => {
    e.preventDefault();
    saveRoomDimensions({ openShowroom: false });
  });
  document.getElementById("btnSaveAndOpen3D").addEventListener("click", () => {
    saveRoomDimensions({ openShowroom: true });
  });
  document.getElementById("btnToggleVerify").addEventListener("click", handleToggleVerify);
  document.getElementById("photoUploadForm").addEventListener("submit", handlePhotoUpload);
  document.getElementById("btnAutoEstimateRoomPhotos").addEventListener("click", handleAutoEstimateRoomPhotos);

  // Vision Photo-to-Draft dropzone & form
  const dropzone = document.getElementById("visionDropzone");
  const visionInput = document.getElementById("visionPhotoInput");
  dropzone.addEventListener("click", () => visionInput.click());
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      visionInput.click();
    }
  });
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("drag-over");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("drag-over"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("drag-over");
    addVisionFiles(e.dataTransfer?.files);
  });
  visionInput.addEventListener("change", (e) => addVisionFiles(e.target.files));

  const createNewChk = document.getElementById("visionCreateNewProj");
  const newProjFields = document.getElementById("visionNewProjFields");
  createNewChk.addEventListener("change", () => {
    newProjFields.classList.toggle("hidden", !createNewChk.checked);
  });
  document.getElementById("visionPhotoForm").addEventListener("submit", handleSubmitVisionPhotos);
  document.getElementById("btnVisionOpenShowroom").addEventListener("click", () => switchView("showroom"));

  document.getElementById("callDraftForm").addEventListener("submit", handleSubmitCallDraft);

  document.getElementById("btnRequestOtp").addEventListener("click", handleRequestOtp);
  document.getElementById("btnConfirmLock").addEventListener("click", handleConfirmLock);
  document.getElementById("btnConfirmClone").addEventListener("click", handleConfirmClone);
}

bootstrap();
