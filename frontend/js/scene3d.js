/**
 * Zero-Blender Parametric Three.js 3D Showroom Engine
 *
 * Per-Wall Customization & Mounted Wall Decor Edition:
 *  - Every wall in every room has a unique `wall_id` (e.g. `hall_tv_wall`, `hall_sofa_wall`,
 *    `hall_window_wall`, `hall_entry_wall`, `kitchen_back_wall`, `bedroom_headboard_wall`),
 *    its own independent cloned PBR material (`map` + `bumpMap` + `roughnessMap` scaled to
 *    that exact wall's meters), and direct 3D raycast selection with a subtle aged-bronze outline.
 *  - 7 Flush-Mounted Procedural Wall Ornaments (`guitar_mount`, `gallery_trio`, `statement_print`,
 *    `floating_shelf`, `round_mirror`, `sconce_pair`, `none`) rotated strictly along each wall's
 *    inward normal (+0.03m offset, zero Z-fighting) with Left | Center | Right | Corner placement.
 *  - Wide architectural corner framing + "Look at Ceiling", 6 Textured 3D POP Ceilings,
 *    4 Statement Chandeliers, 4 Lighting Modes, Interactive Main Entry Door, 4 Hall Couches,
 *    and toggleable per-room staging decor.
 */

import * as THREE from "three";

const FT_TO_M = 0.3048;

export const ROOM_WALL_DEFINITIONS = {
  HALL: [
    { wallId: "hall_tv_wall", label: "TV Wall", side: "north", axis: "length", openingSqft: 0 },
    { wallId: "hall_sofa_wall", label: "Sofa Wall", side: "south", axis: "length", openingSqft: 22 },
    { wallId: "hall_window_wall", label: "Window Wall", side: "west", axis: "width", openingSqft: 22 },
    { wallId: "hall_entry_wall", label: "Corridor Wall", side: "east", axis: "width", openingSqft: 22 },
  ],
  MAIN_DOOR: [
    { wallId: "main_door_entry_wall", label: "Entry Door Wall", side: "north", axis: "length", openingSqft: 22 },
    { wallId: "main_door_outer_wall", label: "Outer Wall", side: "south", axis: "length", openingSqft: 0 },
    { wallId: "main_door_left_wall", label: "Left Wall", side: "west", axis: "width", openingSqft: 0 },
    { wallId: "main_door_console_wall", label: "Console Wall", side: "east", axis: "width", openingSqft: 0 },
  ],
  KITCHEN: [
    { wallId: "kitchen_back_wall", label: "Cabinet Wall", side: "north", axis: "length", openingSqft: 0 },
    { wallId: "kitchen_south_wall", label: "Back Wall", side: "south", axis: "length", openingSqft: 0 },
    { wallId: "kitchen_utility_wall", label: "Utility Wall", side: "west", axis: "width", openingSqft: 14 },
    { wallId: "kitchen_entry_wall", label: "Entry Wall", side: "east", axis: "width", openingSqft: 22 },
  ],
  MASTER_BEDROOM: [
    { wallId: "bedroom_washroom_wall", label: "Washroom Wall", side: "north", axis: "length", openingSqft: 20 },
    { wallId: "bedroom_headboard_wall", label: "Headboard Wall", side: "south", axis: "length", openingSqft: 0 },
    { wallId: "bedroom_mirror_wall", label: "Mirror Wall", side: "west", axis: "width", openingSqft: 22 },
    { wallId: "bedroom_wardrobe_wall", label: "Wardrobe Wall", side: "east", axis: "width", openingSqft: 0 },
  ],
  WASHROOM: [
    { wallId: "washroom_vanity_wall", label: "Vanity Wall", side: "north", axis: "length", openingSqft: 0 },
    { wallId: "washroom_entry_wall", label: "Entry Wall", side: "south", axis: "length", openingSqft: 18 },
    { wallId: "washroom_towel_wall", label: "Towel Wall", side: "west", axis: "width", openingSqft: 0 },
    { wallId: "washroom_shower_wall", label: "Shower Wall", side: "east", axis: "width", openingSqft: 0 },
  ],
};

export function getRoomWallSpecs(room) {
  const code = (room.room_code || "ROOM").toUpperCase();
  const prefix = code.toLowerCase();
  const defs = ROOM_WALL_DEFINITIONS[code] || [
    { wallId: `${prefix}_north_wall`, label: "North Wall", side: "north", axis: "length", openingSqft: 0 },
    { wallId: `${prefix}_south_wall`, label: "South Wall", side: "south", axis: "length", openingSqft: 20 },
    { wallId: `${prefix}_west_wall`, label: "West Wall", side: "west", axis: "width", openingSqft: 0 },
    { wallId: `${prefix}_east_wall`, label: "East Wall", side: "east", axis: "width", openingSqft: 0 },
  ];

  const L = Number(room.length_ft);
  const W = Number(room.width_ft);
  const H = Number(room.height_ft);

  return defs.map((d) => {
    const widthFt = d.axis === "length" ? L : W;
    const netSqft = Math.max(0, Number((widthFt * H - d.openingSqft).toFixed(2)));
    return {
      ...d,
      widthFt,
      heightFt: H,
      netSqft,
    };
  });
}

export const WALL_DECOR_PRESETS = [
  {
    id: "guitar_mount",
    name: "Acoustic Guitar Wall Mount",
    subtitle: "Spruce Body · Rosewood Neck · Hanger",
    color: "#B9804E",
    accent: "#4A2E1B",
  },
  {
    id: "gallery_trio",
    name: "Gallery Photo Frame Trio",
    subtitle: "3 Asymmetric Oak Frames · Passe-Partout",
    color: "#EFEAE0",
    accent: "#6B5038",
  },
  {
    id: "statement_print",
    name: "Large Statement Framed Print",
    subtitle: "Vertical Architectural Canvas · Bronze",
    color: "#C9A574",
    accent: "#2D312E",
  },
  {
    id: "floating_shelf",
    name: "Floating Shelf + Ceramic Vases",
    subtitle: "Walnut Shelf · Terracotta & Trailing Plant",
    color: "#7C5638",
    accent: "#4B6E52",
  },
  {
    id: "round_mirror",
    name: "Round Brass Wall Mirror",
    subtitle: "Beveled Circular Glass · Aged Bronze",
    color: "#D7E0E4",
    accent: "#9E7B4F",
  },
  {
    id: "sconce_pair",
    name: "Minimal Wall Sconce Pair",
    subtitle: "Warm 3000K Up/Down Brass Sconces",
    color: "#C5A068",
    accent: "#FFE1A3",
  },
  {
    id: "none",
    name: "Clear / Bare Wall",
    subtitle: "Remove Mounted Wall Decor",
    color: "#EDE8DF",
    accent: "#CFC7B8",
  },
];

export const WALL_DECOR_BOUNDS = {
  guitar_mount: { halfW: 0.24, halfH: 0.56 },
  gallery_trio: { halfW: 0.64, halfH: 0.3 },
  statement_print: { halfW: 0.45, halfH: 0.58 },
  floating_shelf: { halfW: 0.62, halfH: 0.26 },
  round_mirror: { halfW: 0.46, halfH: 0.56 },
  sconce_pair: { halfW: 0.54, halfH: 0.22 },
  none: { halfW: 0.2, halfH: 0.2 },
};

export const FLOOR_FURNITURE_BOUNDS = {
  dining_4_rect: { halfX: 0.74, halfZ: 0.66 },
  dining_6_marble: { halfX: 1.0, halfZ: 0.72 },
  dining_round_bistro: { halfX: 0.78, halfZ: 0.78 },
  dining_none: { halfX: 0.2, halfZ: 0.2 },
  accent_chair: { halfX: 0.4, halfZ: 0.4 },
  accent_none: { halfX: 0.2, halfZ: 0.2 },
};

const SHARED_WALL_GAP = 0.24;
const DOOR_CLEARANCE_M = 0.3;

export const OPENING_PRESETS = [
  { id: "sliding_3panel", kind: "window", label: "Sliding 3-Panel", subtitle: "Mumbai 3-Track Glass", width_ft: 5.5, height_ft: 4.5, sill_ft: 2.5 },
  { id: "full_balcony", kind: "window", label: "Full-Height Balcony", subtitle: "Floor-to-Lintel Slider", width_ft: 6.0, height_ft: 7.2, sill_ft: 0.0 },
  { id: "fixed_ventilator", kind: "window", label: "Fixed / Ventilator", subtitle: "High Daylight Transom", width_ft: 3.5, height_ft: 2.2, sill_ft: 5.8 },
  { id: "hinged_flush", kind: "door", label: "Hinged Flush Door", subtitle: "Laminate Leaf · Brass Lever", width_ft: 3.2, height_ft: 7.0, sill_ft: 0.0 },
  { id: "sliding_glass", kind: "door", label: "Sliding Glass Partition", subtitle: "Slim Matte-Black Frame", width_ft: 5.0, height_ft: 7.2, sill_ft: 0.0 },
  { id: "open_archway", kind: "door", label: "Open Archway", subtitle: "Sculpted Plaster Arch", width_ft: 3.8, height_ft: 7.2, sill_ft: 0.0 },
];

export const KITCHEN_LAYOUT_PRESETS = [
  { id: "straight", label: "Straight (1-Wall)", subtitle: "Single linear counter" },
  { id: "parallel", label: "Parallel (Galley)", subtitle: "Dual opposing counters" },
  { id: "l_shaped", label: "L-Shaped Modular", subtitle: "Corner return counter" },
];

export const WARDROBE_STYLE_PRESETS = [
  { id: "hinged", label: "Hinged 2/3/4-Shutter", subtitle: "Flush panels · Brass pulls" },
  { id: "sliding_mirror", label: "Sliding Mirror / Glass", subtitle: "Anodized track · Tinted mirror" },
  { id: "loft_ceiling", label: "Floor-to-Ceiling + Loft", subtitle: "Full height + top storage" },
];

export const LIGHTING_MOODS = [
  { id: "morning", label: "Morning Daylight", subtitle: "Crisp 5500K sun" },
  { id: "golden", label: "Golden Hour", subtitle: "Warm slanted afternoon" },
  { id: "evening_mood", label: "Warm Evening", subtitle: "3000K Cove + Chandelier" },
];

export const COUCH_PRESETS = [
  {
    id: "minimal_linen",
    name: "3-Seater Minimal Linen",
    subtitle: "Warm Beige Linen · Oak Table",
    fabric: "linen",
    color: "#D8CFC0",
    accent: "#B8A994",
    pillowColor: "#9E7B4F",
    frameColor: "#7D5A3B",
    priceInr: "42000.00",
    sacCode: "9401",
  },
  {
    id: "l_boucle",
    name: "L-Shape Bouclé Sectional",
    subtitle: "Ivory Bouclé · Travertine Drum",
    fabric: "boucle",
    color: "#EDE8DF",
    accent: "#CFC7B8",
    pillowColor: "#6B7C68",
    frameColor: "#4A3A2C",
    priceInr: "88000.00",
    sacCode: "9401",
  },
  {
    id: "walnut_velvet",
    name: "Walnut-Frame Lounge",
    subtitle: "Slate Velvet · Side Armchair",
    fabric: "velvet",
    color: "#4B5659",
    accent: "#323A3D",
    pillowColor: "#C9A574",
    frameColor: "#5C3D26",
    priceInr: "64000.00",
    sacCode: "9401",
  },
  {
    id: "tan_leather",
    name: "Tan Leather Suite",
    subtitle: "Saddle Leather · Ottoman",
    fabric: "leather",
    color: "#A96E44",
    accent: "#7B4A27",
    pillowColor: "#E5DDD0",
    frameColor: "#2C2825",
    priceInr: "105000.00",
    sacCode: "9401",
  },
];

export const CHANDELIER_PRESETS = [
  {
    id: "modern_ring",
    name: "Modern Ring Chandelier",
    subtitle: "Concentric Brushed Brass LED Rings",
    color: "#C5A068",
    accent: "#FFF0C7",
    priceInr: "18500.00",
    sacCode: "9405",
  },
  {
    id: "cluster_glass",
    name: "Cluster Glass Pendant",
    subtitle: "Staggered Frosted-Amber Globes",
    color: "#D9A462",
    accent: "#2D312E",
    priceInr: "22000.00",
    sacCode: "9405",
  },
  {
    id: "linear_bar",
    name: "Minimal Linear Bar",
    subtitle: "Architectural Brass Downlight Tube",
    color: "#B48D57",
    accent: "#FFF4D8",
    priceInr: "14500.00",
    sacCode: "9405",
  },
  {
    id: "crystal_tiered",
    name: "Crystal Classic Tiered",
    subtitle: "Two-Tier Translucent Prism Halo",
    color: "#E8E2D4",
    accent: "#C5A068",
    priceInr: "34000.00",
    sacCode: "9405",
  },
];

export const LIGHTING_MODES = [
  { id: "cove", label: "Warm Cove LEDs", temp: "3000K Indirect" },
  { id: "spotlights", label: "Recessed Spotlights", temp: "4000K Downlights" },
  { id: "pendant", label: "Statement Pendant", temp: "Chandelier Focus" },
  { id: "evening", label: "Evening Mood", temp: "Dimmed Accent" },
];

export class FlatWalkthroughScene {
  constructor(
    container,
    {
      onRoomSelect,
      onWallSelect,
      onWallDecorMoved,
      onFloorFurnitureMoved,
      onOpeningMoved,
      onWardrobeMoved,
      onDoorToggle,
      onCeilingViewChange,
    } = {}
  ) {
    this.container = container;
    this.onRoomSelect = onRoomSelect;
    this.onWallSelect = onWallSelect;
    this.onWallDecorMoved = onWallDecorMoved;
    this.onFloorFurnitureMoved = onFloorFurnitureMoved;
    this.onOpeningMoved = onOpeningMoved;
    this.onWardrobeMoved = onWardrobeMoved;
    this.onDoorToggle = onDoorToggle;
    this.onCeilingViewChange = onCeilingViewChange;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#EAE4D8");
    this.scene.fog = new THREE.Fog("#EAE4D8", 16, 38);

    const w = container.clientWidth || 960;
    const h = container.clientHeight || 600;
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.08, 65);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.07;
    container.innerHTML = "";
    container.appendChild(this.renderer.domElement);

    this.yaw = -0.68;
    this.targetYaw = -0.68;
    this.pitch = 0.04;
    this.targetPitch = 0.04;
    this.cameraPos = new THREE.Vector3(0, 1.56, 0);
    this.targetCameraPos = new THREE.Vector3(0, 1.56, 0);
    this.isLookingAtCeiling = false;

    this.isDragging = false;
    this.dragMoved = false;
    this.lastPointerX = 0;
    this.lastPointerY = 0;

    this.raycaster = new THREE.Raycaster();
    this.pointerNDC = new THREE.Vector2();

    this.flatRoot = new THREE.Group();
    this.scene.add(this.flatRoot);

    this.roomEntries = new Map();
    this.walkableBoxes = [];
    this.markerMeshes = [];
    this.interactiveDoorMeshes = [];
    this.interactiveWallMeshes = [];
    this.interactiveFloorMeshes = [];
    this.interactiveDecorMeshes = [];
    this.interactiveFloorFurnitureMeshes = [];
    this.interactiveOpeningMeshes = [];
    this.interactiveWardrobeMeshes = [];
    this.windowGlowMaterials = [];
    this.renderedDoorKeys = new Set();
    this.draggingDecor = null;
    this.draggingFloorFurniture = null;
    this.draggingOpening = null;
    this.draggingWardrobe = null;
    this.isPanning = false;
    this.keysPressed = new Set();
    this.floorStepRing = null;
    this.floorStepAlpha = 0;
    this.doorPivot = null;
    this.doorOpen = false;
    this.doorAngle = 0;
    this.doorTargetAngle = 0;

    this.activeRoomId = null;
    this.selectedWallId = null; // e.g. "hall_tv_wall" or null for "All Walls (Room)"
    this.activeCouchPreset = COUCH_PRESETS[0].id;
    this.activeChandelierId = CHANDELIER_PRESETS[0].id;
    this.activeLightingMode = "cove";
    this.activeLightingMood = "morning";
    this.showDecor = true;

    this.baseTextureCache = new Map();
    this.pbrWallCache = new Map();
    this.pbrCeilingCache = new Map();
    this.contactShadowTex = null;
    this.clock = new THREE.Clock();

    this._setupRoomEnvironment();
    this._setupGlobalLighting();
    this._setupFloorStepIndicator();
    this._bindEvents();
    this._animate();
  }

  _setupRoomEnvironment() {
    // Lightweight procedural PMREM RoomEnvironment (zero external HDRI download!)
    // Gives realistic reflections on glass, quartz counters, brass hardware, and satin laminates.
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color("#E8E1D4");

      const box = new THREE.Mesh(
        new THREE.BoxGeometry(10, 6, 10),
        new THREE.MeshBasicMaterial({ color: "#DFD7C9", side: THREE.BackSide })
      );
      envScene.add(box);

      const ceilingPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(6, 6),
        new THREE.MeshBasicMaterial({ color: "#FFFDF6" })
      );
      ceilingPanel.rotation.x = Math.PI / 2;
      ceilingPanel.position.y = 2.95;
      envScene.add(ceilingPanel);

      const winLight1 = new THREE.Mesh(
        new THREE.PlaneGeometry(4.5, 2.8),
        new THREE.MeshBasicMaterial({ color: "#FFFFFF" })
      );
      winLight1.position.set(0, 0.6, -4.9);
      envScene.add(winLight1);

      const warmAccent = new THREE.Mesh(
        new THREE.PlaneGeometry(4.2, 2.4),
        new THREE.MeshBasicMaterial({ color: "#FFE3B3" })
      );
      warmAccent.rotation.y = -Math.PI / 2;
      warmAccent.position.set(4.9, 0.5, 0);
      envScene.add(warmAccent);

      const envRT = pmrem.fromScene(envScene, 0.04);
      this.scene.environment = envRT.texture;
      pmrem.dispose();
    } catch (_) {
      // Graceful no-op on restricted WebGL contexts
    }
  }

  _getContactShadowTexture() {
    if (this.contactShadowTex) return this.contactShadowTex;
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
    g.addColorStop(0, "rgba(28, 22, 16, 0.42)");
    g.addColorStop(0.55, "rgba(28, 22, 16, 0.2)");
    g.addColorStop(1, "rgba(28, 22, 16, 0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    this.contactShadowTex = tex;
    return tex;
  }

  _makeContactShadow(w, d, opacity = 0.46) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({
        map: this._getContactShadowTexture(),
        transparent: true,
        opacity,
        depthWrite: false,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.008;
    mesh.userData = { isContactShadow: true };
    return mesh;
  }

  _setupFloorStepIndicator() {
    this.floorStepRing = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.22, 28),
      new THREE.MeshBasicMaterial({
        color: "#9E7B4F",
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    this.floorStepRing.rotation.x = -Math.PI / 2;
    this.floorStepRing.visible = false;
    this.scene.add(this.floorStepRing);
  }

  _setupGlobalLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xf4f7ff, 0xd4cbb8, 0.96);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffaf0, 1.08);
    this.sunLight.position.set(8, 12, 7);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 34;
    this.sunLight.shadow.camera.left = -12;
    this.sunLight.shadow.camera.right = 12;
    this.sunLight.shadow.camera.top = 12;
    this.sunLight.shadow.camera.bottom = -12;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 2.5;
    this.scene.add(this.sunLight);

    this.fillSunLight = new THREE.DirectionalLight(0xffe9cc, 0.34);
    this.fillSunLight.position.set(-7, 6, -6);
    this.scene.add(this.fillSunLight);
  }

  _updatePointerNDC(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    return (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    );
  }

  _buildWallDragPlane(wallAnchor) {
    // Invisible mathematical plane aligned to that wall's inward surface (+0.03m offset)
    wallAnchor.updateWorldMatrix(true, false);
    const localPoint = new THREE.Vector3(0, 1.5, 0.03);
    const worldPoint = localPoint.clone().applyMatrix4(wallAnchor.matrixWorld);
    const worldQuat = new THREE.Quaternion();
    wallAnchor.getWorldQuaternion(worldQuat);
    const inwardNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(worldQuat).normalize();
    return new THREE.Plane().setFromNormalAndCoplanarPoint(inwardNormal, worldPoint);
  }

  _clampWallLocalXY(wallObj, presetId, rawX, rawY) {
    const bounds = WALL_DECOR_BOUNDS[presetId] || WALL_DECOR_BOUNDS.none;
    const span = wallObj.spanM;
    const H = wallObj.heightM;
    const sideMargin = 0.08;
    const minX = -span / 2 + bounds.halfW + sideMargin;
    const maxX = span / 2 - bounds.halfW - sideMargin;
    const x = minX > maxX ? 0 : Math.max(minX, Math.min(maxX, rawX));

    const minY = Math.max(0.22 + bounds.halfH, 0.42);
    const maxY = Math.min(H - 0.18 - bounds.halfH, H - 0.32);
    const y = minY > maxY ? H * 0.54 : Math.max(minY, Math.min(maxY, rawY));

    const u = Number(Math.max(0, Math.min(1, (x + span / 2) / span)).toFixed(4));
    const v = Number(Math.max(0, Math.min(1, y / H)).toFixed(4));
    return { x, y, u, v };
  }

  _isTypingInInput(target) {
    const el = target || document.activeElement;
    if (!el) return false;
    const tag = (el.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(el.isContentEditable);
  }

  _clampToFlatBounds(pos) {
    if (!this.walkableBoxes || this.walkableBoxes.length === 0) return pos;
    // If inside any walkable room interior or doorway passage corridor, allow smoothly
    for (const box of this.walkableBoxes) {
      if (pos.x >= box.minX && pos.x <= box.maxX && pos.z >= box.minZ && pos.z <= box.maxZ) {
        return pos;
      }
    }
    // Otherwise softly project onto the closest room's safe inner bounds (~0.35m wall buffer)
    let bestX = pos.x;
    let bestZ = pos.z;
    let bestDistSq = Infinity;
    for (const box of this.walkableBoxes) {
      if (box.isCorridor) continue;
      const cx = Math.max(box.minX, Math.min(box.maxX, pos.x));
      const cz = Math.max(box.minZ, Math.min(box.maxZ, pos.z));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = cx;
        bestZ = cz;
      }
    }
    pos.x = bestX;
    pos.z = bestZ;
    return pos;
  }

  _clampFloorFurnitureXZ(entry, presetId, rawX, rawZ) {
    const b = FLOOR_FURNITURE_BOUNDS[presetId] || { halfX: 0.5, halfZ: 0.5 };
    const margin = 0.14;
    const minX = -entry.lenM / 2 + b.halfX + margin;
    const maxX = entry.lenM / 2 - b.halfX - margin;
    const minZ = -entry.widM / 2 + b.halfZ + margin;
    const maxZ = entry.widM / 2 - b.halfZ - margin;
    const x = minX > maxX ? 0 : Math.max(minX, Math.min(maxX, rawX));
    const z = minZ > maxZ ? 0 : Math.max(minZ, Math.min(maxZ, rawZ));
    const u = Number(Math.max(0, Math.min(1, (x + entry.lenM / 2) / entry.lenM)).toFixed(4));
    const w = Number(Math.max(0, Math.min(1, (z + entry.widM / 2) / entry.widM)).toFixed(4));
    return { x, z, u, w };
  }

  /**
   * Overlap Guard (0.3m doorway buffer):
   * Clamps a custom window/door horizontal position along a wall so it NEVER overlaps
   * within DOOR_CLEARANCE_M (0.30m) of an existing doorway frame on that same wall.
   */
  clampOpeningAlongWall(wallObj, rawX, widthM, doorClearanceM = DOOR_CLEARANCE_M) {
    const span = wallObj.spanM;
    const edgeMargin = 0.08;
    const halfW = widthM / 2;
    const minX = -span / 2 + halfW + edgeMargin;
    const maxX = span / 2 - halfW - edgeMargin;

    if (minX > maxX) {
      return { valid: false, x: 0, u: 0.5, blockedByDoor: false, reason: "Opening is wider than this wall." };
    }

    let x = Math.max(minX, Math.min(maxX, rawX));

    if (wallObj.hasDoor && wallObj.doorSpanHalfM > 0) {
      const forbidHalf = wallObj.doorSpanHalfM + doorClearanceM;
      const leftMax = -forbidHalf - halfW;
      const rightMin = forbidHalf + halfW;
      const leftValid = minX <= leftMax;
      const rightValid = rightMin <= maxX;

      if (!leftValid && !rightValid) {
        return {
          valid: false,
          x: 0,
          u: 0.5,
          blockedByDoor: true,
          reason: "Not enough wall clearance (0.3m buffer required around doorway).",
        };
      }

      if (x > leftMax && x < rightMin) {
        if (leftValid && rightValid) {
          const distL = Math.abs(rawX - leftMax);
          const distR = Math.abs(rawX - rightMin);
          x = distL <= distR ? leftMax : rightMin;
        } else if (leftValid) {
          x = leftMax;
        } else {
          x = rightMin;
        }
      }
    }

    const u = Number(Math.max(0.05, Math.min(0.95, (x + span / 2) / span)).toFixed(4));
    return { valid: true, x, u, blockedByDoor: false };
  }

  _snapWardrobeToWall(entry, localX, localZ, widthM, depthM) {
    // Pick whichever bedroom wall the pointer is closest to, then snap & clamp cleanly
    const halfL = entry.lenM / 2;
    const halfW = entry.widM / 2;
    const dists = [
      { side: "east", d: Math.abs(halfL - localX) },
      { side: "west", d: Math.abs(-halfL - localX) },
      { side: "north", d: Math.abs(-halfW - localZ) },
      { side: "south", d: Math.abs(halfW - localZ) },
    ];
    dists.sort((a, b) => a.d - b.d);

    for (const cand of dists) {
      const wallObj = Array.from(entry.walls.values()).find((w) => w.side === cand.side);
      if (!wallObj) continue;
      // Convert room (localX, localZ) into wallAnchor local X coordinate
      let rawAlong = 0;
      if (cand.side === "north") rawAlong = localX;
      else if (cand.side === "south") rawAlong = -localX;
      else if (cand.side === "west") rawAlong = -localZ;
      else rawAlong = localZ;

      const clamped = this.clampOpeningAlongWall(wallObj, rawAlong, widthM, 0.22);
      if (clamped.valid) {
        return { wallSide: cand.side, u: clamped.u, wallObj, alongX: clamped.x };
      }
    }
    // Fallback to east wall centered
    const fallbackWall = Array.from(entry.walls.values()).find((w) => w.side === "east") || entry.walls.values().next().value;
    return { wallSide: fallbackWall ? fallbackWall.side : "east", u: 0.5, wallObj: fallbackWall, alongX: 0 };
  }

  _bindEvents() {
    const dom = this.renderer.domElement;

    dom.addEventListener("contextmenu", (e) => e.preventDefault());

    dom.addEventListener("pointerdown", (e) => {
      // Right-click drag: smooth horizontal/vertical strafe pan
      if (e.button === 2) {
        this.isPanning = true;
        this.isDragging = false;
        this.dragMoved = false;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        dom.style.cursor = "move";
        return;
      }

      if (this._updatePointerNDC(e)) {
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);

        // 1. Check Wall Decor Drag first
        if (this.interactiveDecorMeshes.length > 0) {
          const decorHits = this.raycaster.intersectObjects(this.interactiveDecorMeshes, false);
          if (decorHits.length > 0 && decorHits[0].distance < 9.5) {
            const { roomId, wallId } = decorHits[0].object.userData;
            const entry = this.roomEntries.get(roomId);
            const wallObj = entry && entry.walls.get(wallId);
            if (wallObj && wallObj.decorHolder) {
              this.isDragging = false;
              this.isPanning = false;
              this.dragMoved = false;
              const plane = this._buildWallDragPlane(wallObj.wallAnchor);
              const hitWorld = new THREE.Vector3();
              let offsetX = 0;
              let offsetY = 0;
              if (this.raycaster.ray.intersectPlane(plane, hitWorld)) {
                const localHit = wallObj.wallAnchor.worldToLocal(hitWorld.clone());
                offsetX = wallObj.decorHolder.position.x - localHit.x;
                offsetY = wallObj.decorHolder.position.y - localHit.y;
              }
              this.draggingDecor = {
                roomId,
                wallId,
                wallObj,
                plane,
                offsetX,
                offsetY,
                moved: false,
              };
              if (wallObj.decorDragOutline) wallObj.decorDragOutline.visible = true;
              dom.style.cursor = "grabbing";
              this.highlightWall(roomId, wallId);
              if (this.onWallSelect) this.onWallSelect(roomId, wallId, { silent: true });
              return;
            }
          }
        }

        // 1b. Check Custom Wall Opening Drag (Windows & Doors horizontally along wall)
        if (this.interactiveOpeningMeshes.length > 0) {
          const openHits = this.raycaster.intersectObjects(this.interactiveOpeningMeshes, false);
          if (openHits.length > 0 && openHits[0].distance < 10.5) {
            const { roomId, wallId, openingId } = openHits[0].object.userData;
            const entry = this.roomEntries.get(roomId);
            const wallObj = entry && entry.walls.get(wallId);
            const opRecord = wallObj && wallObj.openings && wallObj.openings.find((o) => o.id === openingId);
            if (opRecord && opRecord.holder) {
              this.isDragging = false;
              this.isPanning = false;
              this.dragMoved = false;
              const plane = this._buildWallDragPlane(wallObj.wallAnchor);
              const hitWorld = new THREE.Vector3();
              let offsetX = 0;
              if (this.raycaster.ray.intersectPlane(plane, hitWorld)) {
                const localHit = wallObj.wallAnchor.worldToLocal(hitWorld.clone());
                offsetX = opRecord.holder.position.x - localHit.x;
              }
              this.draggingOpening = {
                roomId,
                wallId,
                openingId,
                wallObj,
                opRecord,
                plane,
                offsetX,
                moved: false,
              };
              if (opRecord.dragOutline) opRecord.dragOutline.visible = true;
              dom.style.cursor = "grabbing";
              this.highlightWall(roomId, wallId);
              if (this.onWallSelect) this.onWallSelect(roomId, wallId, { silent: true });
              return;
            }
          }
        }

        // 2. Check Floor Furniture Drag (Dining Set & Accent Chair)
        if (this.interactiveFloorFurnitureMeshes.length > 0) {
          const furnHits = this.raycaster.intersectObjects(
            this.interactiveFloorFurnitureMeshes,
            false
          );
          if (furnHits.length > 0 && furnHits[0].distance < 10.5) {
            const { roomId, furnitureKey } = furnHits[0].object.userData;
            const entry = this.roomEntries.get(roomId);
            const slot = entry && entry.floorFurniture && entry.floorFurniture[furnitureKey];
            if (slot && slot.holder) {
              this.isDragging = false;
              this.isPanning = false;
              this.dragMoved = false;
              const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
              const hitWorld = new THREE.Vector3();
              let offsetX = 0;
              let offsetZ = 0;
              if (this.raycaster.ray.intersectPlane(floorPlane, hitWorld)) {
                const localX = hitWorld.x - entry.center.x;
                const localZ = hitWorld.z - entry.center.z;
                offsetX = slot.holder.position.x - localX;
                offsetZ = slot.holder.position.z - localZ;
              }
              this.draggingFloorFurniture = {
                roomId,
                furnitureKey,
                entry,
                slot,
                plane: floorPlane,
                offsetX,
                offsetZ,
                moved: false,
              };
              if (slot.dragOutline) slot.dragOutline.visible = true;
              dom.style.cursor = "grabbing";
              return;
            }
          }
        }

        // 3. Check Resizable Bedroom Wardrobe Drag (snap cleanly to any bedroom wall)
        if (this.interactiveWardrobeMeshes.length > 0) {
          const wardHits = this.raycaster.intersectObjects(this.interactiveWardrobeMeshes, false);
          if (wardHits.length > 0 && wardHits[0].distance < 10.5) {
            const { roomId } = wardHits[0].object.userData;
            const entry = this.roomEntries.get(roomId);
            if (entry && entry.wardrobeState) {
              this.isDragging = false;
              this.isPanning = false;
              this.dragMoved = false;
              const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
              this.draggingWardrobe = {
                roomId,
                entry,
                plane: floorPlane,
                moved: false,
              };
              if (entry.wardrobeState.dragOutline) entry.wardrobeState.dragOutline.visible = true;
              dom.style.cursor = "grabbing";
              return;
            }
          }
        }
      }

      this.isDragging = true;
      this.isPanning = false;
      this.dragMoved = false;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener("pointermove", (e) => {
      // Active click-and-drag of a mounted wall ornament
      if (this.draggingDecor) {
        this._updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        const hitWorld = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.draggingDecor.plane, hitWorld)) {
          const { wallObj, offsetX, offsetY } = this.draggingDecor;
          const localHit = wallObj.wallAnchor.worldToLocal(hitWorld.clone());
          const clamped = this._clampWallLocalXY(
            wallObj,
            wallObj.decorPreset,
            localHit.x + offsetX,
            localHit.y + offsetY
          );
          wallObj.decorHolder.position.set(clamped.x, clamped.y, 0.03);
          wallObj.decorU = clamped.u;
          wallObj.decorV = clamped.v;
          this.draggingDecor.moved = true;
        }
        return;
      }

      // Active horizontal drag of a custom Window / Door opening along its wall (with 0.3m door clearance!)
      if (this.draggingOpening) {
        this._updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        const hitWorld = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.draggingOpening.plane, hitWorld)) {
          const { wallObj, opRecord, offsetX } = this.draggingOpening;
          const localHit = wallObj.wallAnchor.worldToLocal(hitWorld.clone());
          const clamped = this.clampOpeningAlongWall(wallObj, localHit.x + offsetX, opRecord.widthM);
          if (clamped.valid) {
            opRecord.holder.position.x = clamped.x;
            opRecord.u = clamped.u;
            this.draggingOpening.moved = true;
          }
        }
        return;
      }

      // Active click-and-drag of Bedroom Wardrobe snapping to closest wall
      if (this.draggingWardrobe) {
        this._updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        const hitWorld = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.draggingWardrobe.plane, hitWorld)) {
          const { roomId, entry } = this.draggingWardrobe;
          const cfg = entry.wardrobeState.config;
          const widthM = Math.min(entry.lenM - 0.5, Math.max(0.9, Number(cfg.width_ft) * FT_TO_M));
          const depthM = Math.max(0.45, Number(cfg.depth_ft) * FT_TO_M);
          const localX = hitWorld.x - entry.center.x;
          const localZ = hitWorld.z - entry.center.z;
          const snapped = this._snapWardrobeToWall(entry, localX, localZ, widthM, depthM);
          if (
            snapped.wallSide !== cfg.wall_side ||
            Math.abs(snapped.u - Number(cfg.u ?? 0.5)) > 0.005
          ) {
            cfg.wall_side = snapped.wallSide;
            cfg.u = snapped.u;
            this.applyWardrobePlanner(roomId, cfg, { showDragOutline: true });
            this.draggingWardrobe.moved = true;
          }
        }
        return;
      }

      // Active click-and-drag of Dining Set / Accent Chair on the floor
      if (this.draggingFloorFurniture) {
        this._updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        const hitWorld = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.draggingFloorFurniture.plane, hitWorld)) {
          const { entry, slot, offsetX, offsetZ } = this.draggingFloorFurniture;
          const localX = hitWorld.x - entry.center.x + offsetX;
          const localZ = hitWorld.z - entry.center.z + offsetZ;
          const clamped = this._clampFloorFurnitureXZ(entry, slot.presetId, localX, localZ);
          slot.holder.position.set(clamped.x, 0, clamped.z);
          slot.u = clamped.u;
          slot.w = clamped.w;
          this.draggingFloorFurniture.moved = true;
        }
        return;
      }

      // Optional Right-Click Pan (fine horizontal/vertical framing)
      if (this.isPanning) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        const panSpeed = 0.0045;
        const rightX = Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);
        this.targetCameraPos.x -= dx * panSpeed * rightX;
        this.targetCameraPos.z -= dx * panSpeed * rightZ;
        this.targetCameraPos.y = Math.max(0.9, Math.min(2.35, this.targetCameraPos.y + dy * panSpeed));
        this._clampToFlatBounds(this.targetCameraPos);
        return;
      }

      if (!this.isDragging) {
        const draggables = [
          ...this.interactiveDecorMeshes,
          ...this.interactiveOpeningMeshes,
          ...this.interactiveFloorFurnitureMeshes,
          ...this.interactiveWardrobeMeshes,
        ];
        if (draggables.length > 0 && this._updatePointerNDC(e)) {
          this.raycaster.setFromCamera(this.pointerNDC, this.camera);
          const hoverHits = this.raycaster.intersectObjects(draggables, false);
          dom.style.cursor = hoverHits.length > 0 && hoverHits[0].distance < 10.0 ? "grab" : "";
        }
        return;
      }

      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.dragMoved = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      this.targetYaw -= dx * 0.0052;
      this.targetPitch = Math.max(-0.88, Math.min(1.05, this.targetPitch - dy * 0.0046));
      this.yaw = this.targetYaw;
      this.pitch = this.targetPitch;

      if (this.isLookingAtCeiling && this.targetPitch < 0.35) {
        this.isLookingAtCeiling = false;
        if (this.onCeilingViewChange) this.onCeilingViewChange(false);
      }
    });

    window.addEventListener("pointerup", (e) => {
      if (this.isPanning) {
        this.isPanning = false;
        dom.style.cursor = "";
        return;
      }

      if (this.draggingDecor) {
        const { roomId, wallId, wallObj, moved } = this.draggingDecor;
        if (wallObj.decorDragOutline) wallObj.decorDragOutline.visible = false;
        this.draggingDecor = null;
        dom.style.cursor = "";
        if (moved && this.onWallDecorMoved) {
          this.onWallDecorMoved(roomId, wallId, wallObj.decorPreset, wallObj.decorU, wallObj.decorV);
        }
        return;
      }

      if (this.draggingOpening) {
        const { roomId, openingId, opRecord, moved } = this.draggingOpening;
        if (opRecord.dragOutline) opRecord.dragOutline.visible = false;
        this.draggingOpening = null;
        dom.style.cursor = "";
        if (moved && this.onOpeningMoved) {
          this.onOpeningMoved(roomId, openingId, opRecord.u);
        }
        return;
      }

      if (this.draggingWardrobe) {
        const { roomId, entry, moved } = this.draggingWardrobe;
        if (entry.wardrobeState && entry.wardrobeState.dragOutline) {
          entry.wardrobeState.dragOutline.visible = false;
        }
        this.draggingWardrobe = null;
        dom.style.cursor = "";
        if (moved && this.onWardrobeMoved && entry.wardrobeState) {
          const cfg = entry.wardrobeState.config;
          this.onWardrobeMoved(roomId, cfg.wall_side, cfg.u);
        }
        return;
      }

      if (this.draggingFloorFurniture) {
        const { roomId, furnitureKey, slot, moved } = this.draggingFloorFurniture;
        if (slot.dragOutline) slot.dragOutline.visible = false;
        this.draggingFloorFurniture = null;
        dom.style.cursor = "";
        if (moved && this.onFloorFurnitureMoved) {
          this.onFloorFurnitureMoved(roomId, furnitureKey, slot.u, slot.w);
        }
        return;
      }

      if (!this.isDragging) return;
      this.isDragging = false;
      if (!this.dragMoved) this._handleCanvasClick(e);
    });

    // Keyboard WASD / Arrow Keys walking (ignored when typing in form inputs!)
    window.addEventListener("keydown", (e) => {
      if (this._isTypingInInput(e.target)) return;
      const key = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
        if (key.startsWith("arrow")) e.preventDefault();
        this.keysPressed.add(key);
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keysPressed.delete(e.key.toLowerCase());
    });

    window.addEventListener("blur", () => {
      this.keysPressed.clear();
      this.isDragging = false;
      this.isPanning = false;
    });

    dom.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.camera.fov = Math.max(44, Math.min(76, this.camera.fov + e.deltaY * 0.028));
        this.camera.updateProjectionMatrix();
      },
      { passive: false }
    );

    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  _getRoomCameraPose(entry) {
    const { room, center, lenM: L, widM: W, heiM: H } = entry;
    const eyeY = Math.min(1.56, H * 0.54);

    if (room.room_code === "HALL") {
      return {
        pos: new THREE.Vector3(
          center.x + Math.min(L * 0.34, L / 2 - 0.52),
          eyeY,
          center.z + Math.min(W * 0.33, W / 2 - 0.48)
        ),
        yaw: -0.68,
        pitch: 0.04,
      };
    }
    if (room.room_code === "MAIN_DOOR") {
      // Stand near north foyer edge facing the exterior Main Entry Door on South wall
      return {
        pos: new THREE.Vector3(center.x, eyeY, center.z - Math.min(0.4, W * 0.24)),
        yaw: Math.PI - 0.14,
        pitch: 0.02,
      };
    }
    if (room.room_code === "KITCHEN") {
      return {
        pos: new THREE.Vector3(
          center.x + Math.min(L * 0.28, L / 2 - 0.45),
          eyeY,
          center.z + Math.min(W * 0.28, W / 2 - 0.42)
        ),
        yaw: -0.52,
        pitch: 0.0,
      };
    }
    if (room.room_code === "MASTER_BEDROOM") {
      return {
        pos: new THREE.Vector3(
          center.x - Math.min(L * 0.3, L / 2 - 0.48),
          eyeY,
          center.z - Math.min(W * 0.3, W / 2 - 0.48)
        ),
        yaw: 2.48,
        pitch: 0.02,
      };
    }
    if (room.room_code === "WASHROOM") {
      return {
        pos: new THREE.Vector3(
          center.x - Math.min(L * 0.14, 0.35),
          eyeY,
          center.z + Math.min(W * 0.24, W / 2 - 0.35)
        ),
        yaw: 0.15,
        pitch: 0.0,
      };
    }
    return {
      pos: new THREE.Vector3(center.x, eyeY, center.z + Math.min(0.4, W * 0.16)),
      yaw: -0.35,
      pitch: 0.02,
    };
  }

  resetView() {
    const entry = this.roomEntries.get(this.activeRoomId);
    if (entry) {
      const pose = this._getRoomCameraPose(entry);
      this.targetCameraPos.copy(pose.pos);
      this.targetYaw = pose.yaw;
      this.targetPitch = pose.pitch;
    }
    this.camera.fov = 58;
    this.camera.updateProjectionMatrix();
    this.isLookingAtCeiling = false;
    if (this.onCeilingViewChange) this.onCeilingViewChange(false);
  }

  toggleLookAtCeiling(forceState = null) {
    const entry = this.roomEntries.get(this.activeRoomId);
    if (!entry) return;
    const next = forceState !== null ? Boolean(forceState) : !this.isLookingAtCeiling;
    this.isLookingAtCeiling = next;

    const pose = this._getRoomCameraPose(entry);
    if (next) {
      this.targetCameraPos.set(pose.pos.x, Math.min(1.42, entry.heiM * 0.48), pose.pos.z);
      this.targetYaw = pose.yaw;
      this.targetPitch = 0.56;
    } else {
      this.targetCameraPos.copy(pose.pos);
      this.targetYaw = pose.yaw;
      this.targetPitch = pose.pitch;
    }
    if (this.onCeilingViewChange) this.onCeilingViewChange(this.isLookingAtCeiling);
  }

  /**
   * Quick Alignment Preset 1: Room Center (even 360° vantage at eye height 1.56m)
   */
  focusRoomCenter() {
    const entry = this.roomEntries.get(this.activeRoomId);
    if (!entry) return;
    this.isLookingAtCeiling = false;
    if (this.onCeilingViewChange) this.onCeilingViewChange(false);
    this.targetCameraPos.set(entry.center.x, Math.min(1.56, entry.heiM * 0.54), entry.center.z);
    this._clampToFlatBounds(this.targetCameraPos);
    this.targetPitch = 0.0;
  }

  /**
   * Quick Alignment Preset 2: From Sofa / Bed (seated eye height y=1.15m facing TV / accent wall)
   */
  focusFromSeating() {
    const entry = this.roomEntries.get(this.activeRoomId);
    if (!entry) return;
    const { room, center, lenM: L, widM: W } = entry;
    this.isLookingAtCeiling = false;
    if (this.onCeilingViewChange) this.onCeilingViewChange(false);

    if (room.room_code === "HALL") {
      // Seated on Hall sofa facing straight North at the TV Wall
      const sofaZ = Math.min(W * 0.2, W / 2 - 0.62);
      this.targetCameraPos.set(center.x - L * 0.05, 1.15, center.z + sofaZ - 0.12);
      this.targetYaw = 0.0;
      this.targetPitch = 0.05;
    } else if (room.room_code === "MASTER_BEDROOM") {
      // Seated on Master Bed headboard looking North across the room
      this.targetCameraPos.set(center.x - 0.28, 1.15, center.z + W / 2 - 0.6);
      this.targetYaw = 0.0;
      this.targetPitch = 0.04;
    } else if (room.room_code === "MAIN_DOOR") {
      this.targetCameraPos.set(center.x, 1.15, center.z - Math.min(0.45, W * 0.25));
      this.targetYaw = Math.PI;
      this.targetPitch = 0.05;
    } else {
      // Kitchen / Washroom: low straight-on framing facing primary North wall
      this.targetCameraPos.set(center.x, 1.15, center.z + Math.min(0.65, W / 2 - 0.4));
      this.targetYaw = 0.0;
      this.targetPitch = 0.05;
    }
    this._clampToFlatBounds(this.targetCameraPos);
  }

  /**
   * Quick Alignment Preset 3: Face Selected Wall (straight-on perpendicular ~2.4m-3.0m away)
   */
  focusSelectedWall(roomId = null, wallId = null) {
    const targetRoomId = roomId || this.activeRoomId;
    const entry = this.roomEntries.get(targetRoomId);
    if (!entry) return;

    const chosenWallId = wallId || this.selectedWallId || entry.walls.keys().next().value;
    const wall = entry.walls.get(chosenWallId);
    if (!wall) return;

    this.isLookingAtCeiling = false;
    if (this.onCeilingViewChange) this.onCeilingViewChange(false);

    const { center, lenM: L, widM: W, heiM: H } = entry;
    const eyeY = Math.min(1.56, H * 0.54);
    const desiredDist = 2.65;

    if (wall.side === "north") {
      const dist = Math.min(desiredDist, Math.max(0.85, W - 0.42));
      this.targetCameraPos.set(center.x, eyeY, center.z - W / 2 + dist);
      this.targetYaw = 0.0;
    } else if (wall.side === "south") {
      const dist = Math.min(desiredDist, Math.max(0.85, W - 0.42));
      this.targetCameraPos.set(center.x, eyeY, center.z + W / 2 - dist);
      this.targetYaw = Math.PI;
    } else if (wall.side === "west") {
      const dist = Math.min(desiredDist, Math.max(0.85, L - 0.42));
      this.targetCameraPos.set(center.x - L / 2 + dist, eyeY, center.z);
      this.targetYaw = -Math.PI / 2;
    } else {
      const dist = Math.min(desiredDist, Math.max(0.85, L - 0.42));
      this.targetCameraPos.set(center.x + L / 2 - dist, eyeY, center.z);
      this.targetYaw = Math.PI / 2;
    }

    this.targetPitch = 0.02;
    this._clampToFlatBounds(this.targetCameraPos);
    this.highlightWall(targetRoomId, chosenWallId);
  }

  _glideToFloorPoint(point, hitRoomId) {
    this.isLookingAtCeiling = false;
    if (this.onCeilingViewChange) this.onCeilingViewChange(false);

    const entry = this.roomEntries.get(hitRoomId);
    const eyeY = entry ? Math.min(1.56, entry.heiM * 0.54) : 1.56;
    this.targetCameraPos.set(point.x, eyeY, point.z);
    this._clampToFlatBounds(this.targetCameraPos);

    if (this.floorStepRing) {
      this.floorStepRing.position.set(this.targetCameraPos.x, 0.028, this.targetCameraPos.z);
      this.floorStepRing.visible = true;
      this.floorStepAlpha = 0.9;
      this.floorStepRing.scale.set(0.75, 0.75, 1);
    }
  }

  toggleMainDoor(forceState = null) {
    this.doorOpen = forceState !== null ? Boolean(forceState) : !this.doorOpen;
    this.doorTargetAngle = this.doorOpen ? Math.PI * 0.52 : 0;
    if (this.onDoorToggle) this.onDoorToggle(this.doorOpen);
  }

  _handleCanvasClick(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      return;
    }

    this.pointerNDC.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);

    // 1. Main Entry Door takes priority
    if (this.interactiveDoorMeshes.length > 0) {
      const doorHits = this.raycaster.intersectObjects(this.interactiveDoorMeshes, false);
      if (doorHits.length > 0 && doorHits[0].distance < 5.5) {
        this.toggleMainDoor();
        return;
      }
    }

    // 2. Street-View floor markers
    const markerHits = this.raycaster.intersectObjects(this.markerMeshes, false);
    if (markerHits.length > 0) {
      const roomId = markerHits[0].object.userData.roomId;
      if (roomId && this.onRoomSelect) {
        this.onRoomSelect(roomId);
        return;
      }
    }

    // 3. Closest hit between Floor (Street-View glide!) and Walls (Per-wall select)
    const combinedTargets = [...this.interactiveFloorMeshes, ...this.interactiveWallMeshes];
    if (combinedTargets.length > 0) {
      const hits = this.raycaster.intersectObjects(combinedTargets, false);
      if (hits.length > 0 && hits[0].distance < 12.0) {
        const hit = hits[0];
        if (hit.object.userData.isFloor) {
          this._glideToFloorPoint(hit.point, hit.object.userData.roomId);
          return;
        }
        if (hit.object.userData.isWall && hit.distance < 9.0) {
          const { roomId, wallId } = hit.object.userData;
          if (roomId && wallId) {
            this.highlightWall(roomId, wallId);
            if (this.onWallSelect) this.onWallSelect(roomId, wallId);
          }
        }
      }
    }
  }

  /**
   * Subtle matte aged-bronze outline frame highlighting ONLY the selected wall.
   */
  highlightWall(roomId, wallId) {
    this.selectedWallId = wallId || null;
    for (const [rId, entry] of this.roomEntries.entries()) {
      for (const [wId, wallObj] of entry.walls.entries()) {
        const show = rId === roomId && wId === wallId;
        wallObj.highlightMesh.visible = show;
      }
    }
  }

  // =========================================================================
  // DETERMINISTIC NOISE & PROCEDURAL PBR TEXTURES
  // =========================================================================
  _makeDeterministicNoise(seed = 1) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  _getWallPBRBase(meta = {}) {
    const hex = meta.hex || "#F4EFE6";
    const accent = meta.accent || "#DDD5C6";
    const pattern = meta.pattern || "matte";
    const cacheKey = `${hex}|${accent}|${pattern}`;
    if (this.pbrWallCache.has(cacheKey)) return this.pbrWallCache.get(cacheKey);

    const size = 512;
    const cMap = document.createElement("canvas");
    const cBump = document.createElement("canvas");
    const cRough = document.createElement("canvas");
    cMap.width = cBump.width = cRough.width = size;
    cMap.height = cBump.height = cRough.height = size;

    const mCtx = cMap.getContext("2d");
    const bCtx = cBump.getContext("2d");
    const rCtx = cRough.getContext("2d");
    const rand = this._makeDeterministicNoise(cacheKey.length * 97 + hex.charCodeAt(1));

    mCtx.fillStyle = hex;
    mCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = "#C8C8C8";
    rCtx.fillRect(0, 0, size, size);

    let tileMetersX = 1.6;
    let tileMetersY = 1.6;
    let bumpScale = 0.025;

    if (pattern === "fluted") {
      tileMetersX = 1.2;
      tileMetersY = 2.4;
      bumpScale = 0.055;
      const slats = 14;
      const slatW = size / slats;
      for (let i = 0; i < slats; i++) {
        const x = i * slatW;
        const grad = mCtx.createLinearGradient(x, 0, x + slatW, 0);
        grad.addColorStop(0.0, "#3A2314");
        grad.addColorStop(0.14, accent);
        grad.addColorStop(0.42, hex);
        grad.addColorStop(0.76, hex);
        grad.addColorStop(0.92, accent);
        grad.addColorStop(1.0, "#2B180D");
        mCtx.fillStyle = grad;
        mCtx.fillRect(x, 0, slatW, size);

        mCtx.strokeStyle = "rgba(58,34,18,0.22)";
        for (let g = 0; g < 6; g++) {
          const gx = x + slatW * (0.18 + g * 0.12);
          mCtx.lineWidth = 1;
          mCtx.beginPath();
          mCtx.moveTo(gx, 0);
          mCtx.bezierCurveTo(gx + 2, size * 0.35, gx - 2, size * 0.7, gx + 1, size);
          mCtx.stroke();
        }

        const bGrad = bCtx.createLinearGradient(x, 0, x + slatW, 0);
        bGrad.addColorStop(0.0, "#101010");
        bGrad.addColorStop(0.15, "#D8D8D8");
        bGrad.addColorStop(0.85, "#F2F2F2");
        bGrad.addColorStop(1.0, "#101010");
        bCtx.fillStyle = bGrad;
        bCtx.fillRect(x, 0, slatW, size);

        rCtx.fillStyle = "#9C9C9C";
        rCtx.fillRect(x + slatW * 0.14, 0, slatW * 0.74, size);
        rCtx.fillStyle = "#E8E8E8";
        rCtx.fillRect(x, 0, slatW * 0.14, size);
      }
    } else if (pattern === "stucco") {
      tileMetersX = 2.0;
      tileMetersY = 2.0;
      bumpScale = 0.032;
      rCtx.fillStyle = "#DFDFDF";
      rCtx.fillRect(0, 0, size, size);
      for (let i = 0; i < 320; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const rx = 22 + rand() * 72;
        const ry = 14 + rand() * 44;
        const rot = rand() * Math.PI;
        mCtx.save();
        mCtx.translate(x, y);
        mCtx.rotate(rot);
        mCtx.fillStyle = i % 2 === 0 ? accent : "#FFFFFF";
        mCtx.globalAlpha = i % 2 === 0 ? 0.11 : 0.07;
        mCtx.beginPath();
        mCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        mCtx.fill();
        mCtx.restore();

        bCtx.fillStyle = i % 2 === 0 ? "rgba(215,215,215,0.16)" : "rgba(70,70,70,0.14)";
        bCtx.beginPath();
        bCtx.arc(x, y, rx * 0.45, 0, Math.PI * 2);
        bCtx.fill();
      }
      for (let i = 0; i < 2000; i++) {
        const x = rand() * size;
        const y = rand() * size;
        bCtx.fillStyle = rand() > 0.5 ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.18)";
        bCtx.fillRect(x, y, 2, 2);
      }
    } else if (pattern === "venetian") {
      tileMetersX = 2.1;
      tileMetersY = 2.1;
      bumpScale = 0.035;
      rCtx.fillStyle = "#B8B8B8";
      rCtx.fillRect(0, 0, size, size);
      for (let i = 0; i < 180; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const w = 45 + rand() * 110;
        const h = 16 + rand() * 38;
        const ang = (rand() - 0.5) * 0.8;
        mCtx.save();
        mCtx.translate(x, y);
        mCtx.rotate(ang);
        mCtx.fillStyle = i % 3 === 0 ? "#8E877E" : accent;
        mCtx.globalAlpha = 0.1;
        mCtx.fillRect(-w / 2, -h / 2, w, h);
        mCtx.restore();

        bCtx.save();
        bCtx.translate(x, y);
        bCtx.rotate(ang);
        bCtx.strokeStyle = "rgba(230,230,230,0.25)";
        bCtx.lineWidth = 2;
        bCtx.strokeRect(-w / 2, -h / 2, w, h);
        bCtx.restore();
      }
      for (let i = 0; i < 600; i++) {
        const x = rand() * size;
        const y = rand() * size;
        mCtx.fillStyle = "rgba(60,56,50,0.18)";
        mCtx.fillRect(x, y, 2, 2);
        bCtx.fillStyle = "rgba(20,20,20,0.45)";
        bCtx.fillRect(x, y, 2, 2);
      }
    } else if (pattern === "linen") {
      tileMetersX = 1.0;
      tileMetersY = 1.0;
      bumpScale = 0.028;
      rCtx.fillStyle = "#E4E4E4";
      rCtx.fillRect(0, 0, size, size);
      for (let i = 0; i < size; i += 5) {
        mCtx.strokeStyle = accent;
        mCtx.globalAlpha = 0.14 + (i % 15 === 0 ? 0.1 : 0);
        mCtx.lineWidth = 1.2;
        mCtx.beginPath();
        mCtx.moveTo(i, 0);
        mCtx.lineTo(i, size);
        mCtx.stroke();
        mCtx.beginPath();
        mCtx.moveTo(0, i);
        mCtx.lineTo(size, i);
        mCtx.stroke();

        bCtx.strokeStyle = i % 10 === 0 ? "rgba(240,240,240,0.45)" : "rgba(50,50,50,0.35)";
        bCtx.lineWidth = 1.5;
        bCtx.beginPath();
        bCtx.moveTo(i, 0);
        bCtx.lineTo(i, size);
        bCtx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(0, i);
        bCtx.lineTo(size, i);
        bCtx.stroke();
      }
      mCtx.globalAlpha = 1;
    } else if (pattern === "panel_moulding") {
      tileMetersX = 1.75;
      tileMetersY = 2.85;
      bumpScale = 0.048;
      rCtx.fillStyle = "#AEAEAE";
      rCtx.fillRect(0, 0, size, size);

      const drawArchFrame = (ctx, x, y, w, h, strokeColor, lw) => {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lw;
        const r = w / 2;
        ctx.beginPath();
        ctx.moveTo(x, y + h);
        ctx.lineTo(x, y + r);
        ctx.arc(x + r, y + r, r, Math.PI, 0, false);
        ctx.lineTo(x + w, y + h);
        ctx.closePath();
        ctx.stroke();
      };

      drawArchFrame(mCtx, 48, 34, 180, 290, accent, 10);
      drawArchFrame(mCtx, 284, 34, 180, 290, accent, 10);
      drawArchFrame(mCtx, 54, 40, 168, 278, "rgba(255,255,255,0.22)", 2);
      drawArchFrame(mCtx, 290, 40, 168, 278, "rgba(255,255,255,0.22)", 2);
      mCtx.fillStyle = accent;
      mCtx.fillRect(0, 346, size, 12);
      mCtx.strokeStyle = accent;
      mCtx.lineWidth = 9;
      mCtx.strokeRect(48, 378, 180, 104);
      mCtx.strokeRect(284, 378, 180, 104);

      drawArchFrame(bCtx, 48, 34, 180, 290, "#FFFFFF", 10);
      drawArchFrame(bCtx, 284, 34, 180, 290, "#FFFFFF", 10);
      bCtx.fillStyle = "#FFFFFF";
      bCtx.fillRect(0, 346, size, 12);
      bCtx.strokeStyle = "#FFFFFF";
      bCtx.lineWidth = 9;
      bCtx.strokeRect(48, 378, 180, 104);
      bCtx.strokeRect(284, 378, 180, 104);
    } else {
      tileMetersX = 1.5;
      tileMetersY = 1.5;
      bumpScale = 0.014;
      rCtx.fillStyle = "#B6B6B6";
      rCtx.fillRect(0, 0, size, size);
      for (let i = 0; i < 2800; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 1 + rand() * 2.2;
        mCtx.fillStyle = i % 2 === 0 ? accent : "#FFFFFF";
        mCtx.globalAlpha = 0.045;
        mCtx.fillRect(x, y, r, r);
        bCtx.fillStyle = i % 2 === 0 ? "rgba(210,210,210,0.28)" : "rgba(75,75,75,0.28)";
        bCtx.fillRect(x, y, r, r);
      }
      mCtx.globalAlpha = 1;
    }

    const base = {
      mapCanvas: cMap,
      bumpCanvas: cBump,
      roughCanvas: cRough,
      tileMetersX,
      tileMetersY,
      bumpScale,
      roughness: meta.roughness ?? 0.82,
      metalness: meta.metalness ?? 0.02,
    };
    this.pbrWallCache.set(cacheKey, base);
    return base;
  }

  /**
   * Creates a BRAND NEW independent MeshStandardMaterial instance for ONE wall segment
   * with UV repeats scaled strictly to that wall's span and height in meters.
   */
  _createClonedWallMaterial(meta, spanMeters, heightMeters) {
    const base = this._getWallPBRBase(meta);
    const repX = Math.max(0.5, spanMeters / base.tileMetersX);
    const repY = Math.max(0.5, heightMeters / base.tileMetersY);

    const makeTex = (canvas, isColor) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repX, repY);
      tex.anisotropy = 4;
      if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    return new THREE.MeshStandardMaterial({
      color: new THREE.Color("#FFFFFF"),
      map: makeTex(base.mapCanvas, true),
      bumpMap: makeTex(base.bumpCanvas, false),
      bumpScale: base.bumpScale,
      roughnessMap: makeTex(base.roughCanvas, false),
      roughness: base.roughness,
      metalness: base.metalness,
    });
  }

  _createCeilingPBRMaterial(style, hex, accent, spanX = 3, spanY = 3) {
    const cacheKey = `ceil|${style}|${hex}|${accent}`;
    let base = this.pbrCeilingCache.get(cacheKey);
    if (!base) {
      const size = 512;
      const cMap = document.createElement("canvas");
      const cBump = document.createElement("canvas");
      const cRough = document.createElement("canvas");
      cMap.width = cBump.width = cRough.width = size;
      cMap.height = cBump.height = cRough.height = size;
      const mCtx = cMap.getContext("2d");
      const bCtx = cBump.getContext("2d");
      const rCtx = cRough.getContext("2d");
      const rand = this._makeDeterministicNoise(cacheKey.length * 113);

      mCtx.fillStyle = hex;
      mCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = "#808080";
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = "#D4D4D4";
      rCtx.fillRect(0, 0, size, size);
      let bumpScale = 0.022;

      if (style === "concrete") {
        bumpScale = 0.036;
        mCtx.fillStyle = "#CFCBC3";
        mCtx.fillRect(0, 0, size, size);
        rCtx.fillStyle = "#C2C2C2";
        rCtx.fillRect(0, 0, size, size);
        for (let i = 0; i < 220; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const w = 36 + rand() * 88;
          const h = 18 + rand() * 44;
          mCtx.fillStyle = i % 2 === 0 ? "#B8B2A8" : "#DFDBD2";
          mCtx.globalAlpha = 0.14;
          mCtx.fillRect(x, y, w, h);
          bCtx.strokeStyle = "rgba(225,225,225,0.22)";
          bCtx.strokeRect(x, y, w, h);
        }
        mCtx.globalAlpha = 1;
      } else if (style === "wood") {
        bumpScale = 0.032;
        mCtx.fillStyle = accent || "#9C6B43";
        mCtx.fillRect(0, 0, size, size);
        rCtx.fillStyle = "#9A9A9A";
        rCtx.fillRect(0, 0, size, size);
        for (let i = 0; i < 95; i++) {
          const x = (i / 95) * size;
          mCtx.strokeStyle = i % 3 === 0 ? "#5B3B21" : "#B88459";
          mCtx.globalAlpha = 0.34;
          mCtx.lineWidth = 1.4;
          mCtx.beginPath();
          mCtx.moveTo(x, 0);
          mCtx.bezierCurveTo(x + 7, 160, x - 7, 340, x + 2, size);
          mCtx.stroke();
        }
        mCtx.globalAlpha = 1;
      } else {
        bumpScale = 0.02;
        for (let i = 0; i < 240; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const r = 24 + rand() * 68;
          mCtx.fillStyle = i % 2 === 0 ? accent || "#EBE5DA" : "#FFFFFF";
          mCtx.globalAlpha = 0.09;
          mCtx.beginPath();
          mCtx.arc(x, y, r, 0, Math.PI * 2);
          mCtx.fill();
        }
        for (let i = 0; i < 2000; i++) {
          const x = rand() * size;
          const y = rand() * size;
          bCtx.fillStyle = rand() > 0.5 ? "rgba(240,240,240,0.25)" : "rgba(50,50,50,0.22)";
          bCtx.fillRect(x, y, 2, 2);
        }
        mCtx.globalAlpha = 1;
      }
      base = { cMap, cBump, cRough, bumpScale };
      this.pbrCeilingCache.set(cacheKey, base);
    }

    const repX = Math.max(1, spanX / 2.2);
    const repY = Math.max(1, spanY / 2.2);
    const mk = (canvas, isColor) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repX, repY);
      tex.anisotropy = 4;
      if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color("#FFFFFF"),
      map: mk(base.cMap, true),
      bumpMap: mk(base.cBump, false),
      bumpScale: base.bumpScale,
      roughnessMap: mk(base.cRough, false),
      roughness: style === "wood" ? 0.58 : 0.86,
      metalness: 0.02,
    });
  }

  _getSurfaceTexture(meta = {}, repeatX = 1, repeatY = 1) {
    const hex = meta.hex || "#E6DEC8";
    const accent = meta.accent || "#C6B89E";
    const pattern = meta.pattern || "suede";
    const key = `surf|${hex}|${accent}|${pattern}|${repeatX}|${repeatY}`;
    if (this.baseTextureCache.has(key)) return this.baseTextureCache.get(key);

    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    const rand = this._makeDeterministicNoise(key.length * 41);

    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, 512, 512);

    if (pattern === "woodgrain") {
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.36;
      for (let i = 0; i < 80; i++) {
        const x = (i / 80) * 512;
        ctx.lineWidth = 1 + (i % 3);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + 9, 170, x - 9, 340, x + 3, 512);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (pattern === "gloss_acrylic") {
      const grad = ctx.createLinearGradient(0, 0, 512, 512);
      grad.addColorStop(0, hex);
      grad.addColorStop(0.42, "#FFFFFF");
      grad.addColorStop(0.56, hex);
      grad.addColorStop(1, accent);
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 512);
      ctx.globalAlpha = 1;
    } else if (pattern === "boucle") {
      for (let i = 0; i < 3200; i++) {
        const x = rand() * 512;
        const y = rand() * 512;
        ctx.strokeStyle = i % 2 === 0 ? accent : "#FFFFFF";
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 2 + rand() * 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (pattern === "velvet") {
      for (let i = 0; i < 160; i++) {
        const x = rand() * 512;
        const y = rand() * 512;
        ctx.fillStyle = i % 2 === 0 ? accent : "#FFFFFF";
        ctx.globalAlpha = 0.08;
        ctx.beginPath();
        ctx.ellipse(x, y, 36, 18, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (pattern === "leather") {
      for (let i = 0; i < 1500; i++) {
        const x = rand() * 512;
        const y = rand() * 512;
        ctx.fillStyle = i % 3 === 0 ? accent : "#C98B5A";
        ctx.globalAlpha = 0.14;
        ctx.fillRect(x, y, 4, 2);
      }
      ctx.globalAlpha = 1;
    } else if (pattern === "linen" || pattern === "rug") {
      ctx.strokeStyle = accent;
      ctx.globalAlpha = pattern === "rug" ? 0.38 : 0.25;
      const step = pattern === "rug" ? 8 : 6;
      for (let i = 0; i < 512; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, 512);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(512, i);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (pattern === "marble") {
      // Cream sintered stone / marble subtle veining
      ctx.fillStyle = hex || "#F2EFE9";
      ctx.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 24; i++) {
        ctx.strokeStyle = i % 3 === 0 ? "#C8B89E" : "#CFCAC0";
        ctx.globalAlpha = 0.24;
        ctx.lineWidth = 1.2 + (i % 3);
        ctx.beginPath();
        const y0 = rand() * 512;
        ctx.moveTo(0, y0);
        ctx.bezierCurveTo(170, y0 + (rand() - 0.5) * 120, 340, y0 + (rand() - 0.5) * 140, 512, rand() * 512);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (pattern === "backsplash") {
      ctx.fillStyle = "#F5F2EC";
      ctx.fillRect(0, 0, 512, 512);
      const rows = 12;
      const cols = 6;
      const rw = 512 / cols;
      const rh = 512 / rows;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (rw / 2);
        for (let c = -1; c <= cols; c++) {
          const shade = 238 + Math.floor(rand() * 14);
          ctx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 10})`;
          ctx.fillRect(c * rw + offset + 2, r * rh + 2, rw - 4, rh - 4);
        }
      }
    } else {
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.08;
      for (let i = 0; i < 800; i++) ctx.fillRect(rand() * 512, rand() * 512, 3, 3);
      ctx.globalAlpha = 1;
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.baseTextureCache.set(key, tex);
    return tex;
  }

  _getFloorTileTexture(roomCode) {
    const isWashroom = roomCode === "WASHROOM";
    const key = `floor|${isWashroom ? "stone" : "vitrified"}`;
    if (this.baseTextureCache.has(key)) return this.baseTextureCache.get(key);

    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = isWashroom ? "#D8D2C6" : "#E8E1D4";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "#C9C0B0";
    ctx.lineWidth = 2.5;
    const step = isWashroom ? 128 : 256;
    for (let x = 0; x <= 512; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    for (let y = 0; y <= 512; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.baseTextureCache.set(key, tex);
    return tex;
  }

  _makeArtCanvasTexture(variant = 0) {
    const key = `decor|art_${variant}`;
    if (this.baseTextureCache.has(key)) return this.baseTextureCache.get(key);

    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 640;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#F5F1E8";
    ctx.fillRect(0, 0, 512, 640);

    if (variant === 1) {
      // Minimal terracotta & charcoal architectural blocks
      ctx.fillStyle = "#B4673A";
      ctx.fillRect(72, 95, 220, 310);
      ctx.fillStyle = "#2D312E";
      ctx.beginPath();
      ctx.arc(325, 390, 110, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#9E7B4F";
      ctx.lineWidth = 8;
      ctx.strokeRect(110, 140, 290, 380);
    } else if (variant === 2) {
      // Botanical sage lines
      ctx.fillStyle = "#D6DDD2";
      ctx.beginPath();
      ctx.arc(256, 320, 170, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#2D312E";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(256, 540);
      ctx.quadraticCurveTo(240, 320, 285, 110);
      ctx.stroke();
      for (const [lx, ly, r] of [
        [200, 240, -0.5],
        [312, 290, 0.6],
        [205, 370, -0.5],
        [305, 420, 0.5],
      ]) {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(r);
        ctx.fillStyle = "#3E5C45";
        ctx.beginPath();
        ctx.ellipse(0, 0, 56, 22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      // Architectural bronze arch
      ctx.fillStyle = "#C9A574";
      ctx.beginPath();
      ctx.arc(256, 260, 140, Math.PI, 0);
      ctx.lineTo(396, 520);
      ctx.lineTo(116, 520);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#2D312E";
      ctx.beginPath();
      ctx.arc(210, 350, 74, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#FAF8F4";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(150, 480);
      ctx.quadraticCurveTo(260, 320, 350, 210);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.baseTextureCache.set(key, tex);
    return tex;
  }

  _makeMarkerLabelSprite(text, isActive) {
    const canvas = document.createElement("canvas");
    canvas.width = 384;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = isActive ? "#2D312E" : "rgba(250, 248, 244, 0.92)";
    ctx.strokeStyle = isActive ? "#9E7B4F" : "#C9C0B1";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(12, 16, 360, 64, 24);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isActive ? "#FAF8F4" : "#1F1D1A";
    ctx.font = "600 26px 'Plus Jakarta Sans', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 192, 50);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    sprite.scale.set(1.25, 0.31, 1);
    return sprite;
  }

  // =========================================================================
  // FLAT BUILDER
  // =========================================================================
  _computeLayoutCenters(rooms) {
    const byCode = new Map(rooms.map((r) => [r.room_code, r]));
    const centers = new Map();

    const hall = byCode.get("HALL");
    const hallL = (hall ? Number(hall.length_ft) : 16) * FT_TO_M;
    const hallW = (hall ? Number(hall.width_ft) : 11) * FT_TO_M;
    const gap = 0.24;

    if (hall) centers.set(hall.id, new THREE.Vector3(0, 0, 0));

    const mainDoor = byCode.get("MAIN_DOOR");
    if (mainDoor) {
      const w = Number(mainDoor.width_ft) * FT_TO_M;
      centers.set(mainDoor.id, new THREE.Vector3(0, 0, hallW / 2 + w / 2 + gap));
    }

    const kitchen = byCode.get("KITCHEN");
    if (kitchen) {
      const l = Number(kitchen.length_ft) * FT_TO_M;
      centers.set(kitchen.id, new THREE.Vector3(-(hallL / 2 + l / 2 + gap), 0, 0));
    }

    const master = byCode.get("MASTER_BEDROOM");
    let masterX = hallL / 2 + 2.2;
    let masterW = 3.3;
    if (master) {
      const l = Number(master.length_ft) * FT_TO_M;
      masterW = Number(master.width_ft) * FT_TO_M;
      masterX = hallL / 2 + l / 2 + gap;
      centers.set(master.id, new THREE.Vector3(masterX, 0, 0));
    }

    const washroom = byCode.get("WASHROOM");
    if (washroom) {
      const w = Number(washroom.width_ft) * FT_TO_M;
      centers.set(washroom.id, new THREE.Vector3(masterX, 0, -(masterW / 2 + w / 2 + gap)));
    }

    let extraIdx = 0;
    for (const room of rooms) {
      if (!centers.has(room.id)) {
        const l = Number(room.length_ft) * FT_TO_M;
        const w = Number(room.width_ft) * FT_TO_M;
        centers.set(
          room.id,
          new THREE.Vector3(-hallL / 2 + extraIdx * (l + 0.8), 0, -(hallW / 2 + w / 2 + gap))
        );
        extraIdx += 1;
      }
    }
    return centers;
  }

  _getSelectedMeta(room, category) {
    const opts = room.slot_options || [];
    const sel = opts.find((o) => o.slot_category === category && o.is_selected);
    return (sel && sel.material_meta) || {};
  }

  _resolveWallMeta(room, wallId, baseWallMeta) {
    const overrides = room.wall_overrides || {};
    const cfg = overrides[wallId];
    if (cfg && cfg.slot_option_id) {
      const found = (room.slot_options || []).find((o) => o.id === cfg.slot_option_id);
      if (found && found.material_meta) return found.material_meta;
    }
    return baseWallMeta;
  }

  buildFlat(rooms, activeRoomId) {
    while (this.flatRoot.children.length > 0) {
      this.flatRoot.remove(this.flatRoot.children[0]);
    }
    this.roomEntries.clear();
    this.walkableBoxes = [];
    this.markerMeshes = [];
    this.interactiveDoorMeshes = [];
    this.interactiveWallMeshes = [];
    this.interactiveFloorMeshes = [];
    this.interactiveDecorMeshes = [];
    this.interactiveFloorFurnitureMeshes = [];
    this.interactiveOpeningMeshes = [];
    this.interactiveWardrobeMeshes = [];
    this.windowGlowMaterials = [];
    this.renderedDoorKeys.clear();
    this.draggingDecor = null;
    this.draggingFloorFurniture = null;
    this.draggingOpening = null;
    this.draggingWardrobe = null;
    this.doorPivot = null;

    const centers = this._computeLayoutCenters(rooms);

    for (const room of rooms) {
      const center = centers.get(room.id) || new THREE.Vector3(0, 0, 0);
      const lenM = Math.max(1.2, Number(room.length_ft) * FT_TO_M);
      const widM = Math.max(1.2, Number(room.width_ft) * FT_TO_M);
      const heiM = Math.max(2.1, Number(room.height_ft) * FT_TO_M);

      const baseWallMeta = this._getSelectedMeta(room, "WALL");
      const popMeta = this._getSelectedMeta(room, "POP_CEILING");
      const lamMeta = this._getSelectedMeta(room, "LAMINATE");

      const roomGroup = new THREE.Group();
      roomGroup.position.copy(center);
      this.flatRoot.add(roomGroup);

      // 1. Floor (clickable for Street-View glide movement!)
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(lenM, widM),
        new THREE.MeshStandardMaterial({
          map: this._getFloorTileTexture(room.room_code),
          roughness: 0.38,
          metalness: 0.04,
        })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      floor.userData = { isFloor: true, roomId: room.id };
      roomGroup.add(floor);
      this.interactiveFloorMeshes.push(floor);

      // Register room's safe walkable AABB (~0.35m inner wall buffer)
      const buf = 0.35;
      this.walkableBoxes.push({
        isCorridor: false,
        roomId: room.id,
        minX: center.x - Math.max(0.25, lenM / 2 - buf),
        maxX: center.x + Math.max(0.25, lenM / 2 - buf),
        minZ: center.z - Math.max(0.25, widM / 2 - buf),
        maxZ: center.z + Math.max(0.25, widM / 2 - buf),
      });

      // 2. Per-Wall Independent Walls (Unique wall_id, cloned materials, highlight border & decor mount)
      const wallsMap = new Map();
      this._buildIndependentRoomWalls(roomGroup, room, lenM, widM, heiM, baseWallMeta, wallsMap);

      // 3. Laminate Carpentry + Interactive Main Entry Door + Modular Kitchen / Resizable Wardrobe Groups
      const lamMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color("#FFFFFF"),
        map: this._getSurfaceTexture(lamMeta, 1, 1),
        roughness: lamMeta.roughness ?? 0.5,
        metalness: lamMeta.metalness ?? 0.05,
      });
      this._buildRoomCarpentry(roomGroup, room.room_code, lenM, widM, heiM, lamMat);

      const kitchenGroup = room.room_code === "KITCHEN" ? new THREE.Group() : null;
      if (kitchenGroup) roomGroup.add(kitchenGroup);
      const isBedroom = room.room_code === "MASTER_BEDROOM" || room.room_code.includes("BEDROOM");
      const wardrobeGroup = isBedroom ? new THREE.Group() : null;
      if (wardrobeGroup) roomGroup.add(wardrobeGroup);

      // 4. Hall Modular Couch Group + Draggable Dining Set & Accent Chair
      let couchGroup = null;
      const floorFurniture = {
        dining: { group: new THREE.Group(), holder: null, dragOutline: null, presetId: "dining_none", u: 0.77, w: 0.3 },
        accent: { group: new THREE.Group(), holder: null, dragOutline: null, presetId: "accent_none", u: 0.18, w: 0.76 },
      };
      roomGroup.add(floorFurniture.dining.group, floorFurniture.accent.group);
      if (room.room_code === "HALL") {
        couchGroup = new THREE.Group();
        roomGroup.add(couchGroup);
        this._buildHallCouchSet(couchGroup, lenM, widM, this.activeCouchPreset);
      }

      // 5. Per-Room Staging Decor
      const decorGroup = new THREE.Group();
      decorGroup.visible = this.showDecor;
      roomGroup.add(decorGroup);
      const accentGlowMeshes = [];
      this._buildRoomDecor(decorGroup, room.room_code, lenM, widM, heiM, accentGlowMeshes);

      // 6. Textured 3D POP Ceiling + Statement Chandelier + Dynamic Lighting
      const popGroup = new THREE.Group();
      const chandelierGroup = new THREE.Group();
      const lightingGroup = new THREE.Group();
      roomGroup.add(popGroup, chandelierGroup, lightingGroup);
      this._populatePopCeiling(popGroup, lenM, widM, heiM, popMeta);

      // 7. Street-View Floor Marker Beacon
      const markerZ = room.room_code === "HALL" ? -widM * 0.2 : 0;
      const markerRing = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.28, 32),
        new THREE.MeshBasicMaterial({
          color: room.id === activeRoomId ? "#9E7B4F" : "#2D312E",
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      markerRing.rotation.x = -Math.PI / 2;
      markerRing.position.set(0, 0.025, markerZ);
      roomGroup.add(markerRing);

      const hitDisc = new THREE.Mesh(
        new THREE.CircleGeometry(0.45, 24),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitDisc.rotation.x = -Math.PI / 2;
      hitDisc.position.set(center.x, 0.04, center.z + markerZ);
      hitDisc.userData = { roomId: room.id };
      this.flatRoot.add(hitDisc);
      this.markerMeshes.push(hitDisc);

      const labelSprite = this._makeMarkerLabelSprite(
        room.display_name,
        room.id === activeRoomId
      );
      labelSprite.position.set(0, 0.38, markerZ);
      roomGroup.add(labelSprite);

      const entryObj = {
        room,
        center,
        lenM,
        widM,
        heiM,
        markerZ,
        roomGroup,
        walls: wallsMap,
        popGroup,
        popMeta,
        chandelierGroup,
        lightingGroup,
        lamMat,
        kitchenGroup,
        wardrobeGroup,
        wardrobeState: null,
        couchGroup,
        floorFurniture,
        decorGroup,
        accentGlowMeshes,
        markerRing,
        labelSprite,
      };
      this.roomEntries.set(room.id, entryObj);

      // Apply any persisted per-wall mounted decor ornaments from MySQL `wall_overrides`
      const overrides = room.wall_overrides || {};
      for (const [wId, cfg] of Object.entries(overrides)) {
        if (wId === "_furniture") continue;
        if (cfg && cfg.decor && cfg.decor.preset_id && cfg.decor.preset_id !== "none") {
          this.applyWallDecor(room.id, wId, cfg.decor.preset_id, {
            u: cfg.decor.u,
            v: cfg.decor.v,
            position: cfg.decor.position || "center",
          });
        }
      }

      // Apply persisted Dining Set & Accent Chair (default FURN-DINING-NONE until chosen so untouched projects keep exact pricing)
      const furnCfg = overrides._furniture || {};
      if (room.room_code === "HALL" || furnCfg.dining_item_code || furnCfg.accent_item_code) {
        const diningPreset = this._furnitureCodeToPreset(
          furnCfg.dining_item_code || "FURN-DINING-NONE"
        );
        const accentPreset = this._furnitureCodeToPreset(
          furnCfg.accent_item_code || "FURN-ACCENT-NONE"
        );
        this.applyFloorFurniture(room.id, "dining", diningPreset, {
          u: typeof furnCfg.dining_u === "number" ? furnCfg.dining_u : 0.77,
          w: typeof furnCfg.dining_w === "number" ? furnCfg.dining_w : 0.3,
        });
        this.applyFloorFurniture(room.id, "accent", accentPreset, {
          u: typeof furnCfg.accent_u === "number" ? furnCfg.accent_u : 0.18,
          w: typeof furnCfg.accent_w === "number" ? furnCfg.accent_w : 0.76,
        });
      }

      // Apply persisted 3D Room Planner state (custom openings, modular kitchen, resizable wardrobe)
      const plannerCfg = overrides._planner || {};
      if (Array.isArray(plannerCfg.openings) && plannerCfg.openings.length > 0) {
        this.applyRoomOpenings(room.id, plannerCfg.openings);
      }
      if (kitchenGroup) {
        this.applyKitchenPlanner(room.id, plannerCfg.kitchen || {
          layout: "l_shaped",
          counter_length_ft: Math.max(5.5, Math.min(Number(room.length_ft) - 1.2, 8.5)),
          return_leg_ft: Math.max(3.5, Math.min(Number(room.width_ft) - 2.0, 5.5)),
          include_loft: true,
        });
      }
      if (wardrobeGroup) {
        this.applyWardrobePlanner(room.id, plannerCfg.wardrobe || {
          wall_side: "east",
          u: 0.5,
          width_ft: Math.min(7.5, Math.max(4.5, Number(room.width_ft) - 3.0)),
          height_ft: Math.min(8.2, Math.max(6.5, Number(room.height_ft) - 1.0)),
          depth_ft: 2.0,
          door_style: "hinged",
        });
      }
    }

    this.setLightingMode(this.activeLightingMode);
    this.setLightingMood(this.activeLightingMood);
    this.focusRoom(activeRoomId || (rooms[0] && rooms[0].id), true);
    if (this.selectedWallId && this.activeRoomId) {
      this.highlightWall(this.activeRoomId, this.selectedWallId);
    }
  }

  // =========================================================================
  // PER-WALL INDEPENDENT BUILDER (Unique wall_id, Cloned PBR Mat, Normal Anchor)
  // =========================================================================
  _buildIndependentRoomWalls(group, room, L, W, H, baseWallMeta, wallsMap) {
    const t = 0.08;
    const roomCode = room.room_code;
    const doorW = Math.min(1.06, Math.min(L, W) * 0.48);
    const doorH = Math.min(2.15, H - 0.35);

    const hasDoor = {
      north: roomCode === "MASTER_BEDROOM" || roomCode === "MAIN_DOOR",
      south: roomCode === "HALL" || roomCode === "WASHROOM" || roomCode === "MAIN_DOOR",
      west: roomCode === "HALL" || roomCode === "MASTER_BEDROOM",
      east: roomCode === "HALL" || roomCode === "KITCHEN",
    };

    // Single-owner doorway frame rule (ZERO duplicate frames across shared walls!):
    // - MAIN_DOOR South (exterior opening) owns the detailed Main Entry Door (built in _buildDetailedMainEntryDoor).
    // - HALL owns all 3 shared openings touching Hall (South->Main Door, West->Kitchen, East->Master Bedroom).
    // - MASTER_BEDROOM North owns Bedroom<->Washroom opening.
    const ownsSharedFrame = {
      north: roomCode === "MASTER_BEDROOM",
      south: roomCode === "HALL",
      west: roomCode === "HALL",
      east: roomCode === "HALL",
    };

    const specs = getRoomWallSpecs(room);

    for (const spec of specs) {
      const side = spec.side;
      const wallId = spec.wallId;
      const openDoor = Boolean(hasDoor[side]);
      const wallMeta = this._resolveWallMeta(room, wallId, baseWallMeta);

      const isZ = side === "north" || side === "south";
      const span = isZ ? L : W;
      const posVal =
        side === "north" ? -W / 2 : side === "south" ? W / 2 : side === "west" ? -L / 2 : L / 2;

      const segments = [];
      const addWallSeg = (geom, segSpanM, segHeightM, pos) => {
        const mat = this._createClonedWallMaterial(wallMeta, segSpanM, segHeightM);
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(pos[0], pos[1], pos[2]);
        mesh.receiveShadow = true;
        mesh.userData = { roomId: room.id, wallId, isWall: true };
        group.add(mesh);
        segments.push({ mesh, spanM: segSpanM, heightM: segHeightM });
        this.interactiveWallMeshes.push(mesh);
      };

      if (!openDoor) {
        const geom = isZ ? new THREE.BoxGeometry(span, H, t) : new THREE.BoxGeometry(t, H, span);
        addWallSeg(geom, span, H, [isZ ? 0 : posVal, H / 2, isZ ? posVal : 0]);
      } else {
        const sideSpan = Math.max(0.24, (span - doorW) / 2);
        const lintelH = Math.max(0.2, H - doorH);
        [-1, 1].forEach((dir) => {
          const offset = dir * (doorW / 2 + sideSpan / 2);
          const geom = isZ
            ? new THREE.BoxGeometry(sideSpan, H, t)
            : new THREE.BoxGeometry(t, H, sideSpan);
          addWallSeg(geom, sideSpan, H, [isZ ? offset : posVal, H / 2, isZ ? posVal : offset]);
        });
        const lintelGeom = isZ
          ? new THREE.BoxGeometry(doorW, lintelH, t)
          : new THREE.BoxGeometry(t, lintelH, doorW);
        addWallSeg(lintelGeom, doorW, lintelH, [
          isZ ? 0 : posVal,
          doorH + lintelH / 2,
          isZ ? posVal : 0,
        ]);

        // Render EXACTLY ONE clean wooden frame spanning full shared wall thickness per opening
        // Deduplicated by owner room AND canonical rounded world (x, z) doorway key
        if (ownsSharedFrame[side]) {
          const halfGap = SHARED_WALL_GAP / 2;
          const localCenterX = side === "west" ? posVal - halfGap : side === "east" ? posVal + halfGap : 0;
          const localCenterZ = side === "north" ? posVal - halfGap : side === "south" ? posVal + halfGap : 0;
          const worldX = group.position.x + localCenterX;
          const worldZ = group.position.z + localCenterZ;
          const doorKey = `${Math.round(worldX * 2) / 2}_${Math.round(worldZ * 2) / 2}`;

          if (!this.renderedDoorKeys.has(doorKey)) {
            this.renderedDoorKeys.add(doorKey);
            const fullDepth = SHARED_WALL_GAP + t + 0.04;
            const frameMat = new THREE.MeshStandardMaterial({ color: "#694B30", roughness: 0.44 });

            // Register walkable doorway passage corridor so user can walk freely between rooms
            const passHalfW = Math.max(0.32, doorW / 2 - 0.14);
            const passHalfD = fullDepth / 2 + 0.38;
            this.walkableBoxes.push({
              isCorridor: true,
              minX: worldX - (isZ ? passHalfW : passHalfD),
              maxX: worldX + (isZ ? passHalfW : passHalfD),
              minZ: worldZ - (isZ ? passHalfD : passHalfW),
              maxZ: worldZ + (isZ ? passHalfD : passHalfW),
            });

            const header = new THREE.Mesh(
              isZ
                ? new THREE.BoxGeometry(doorW + 0.14, 0.075, fullDepth)
                : new THREE.BoxGeometry(fullDepth, 0.075, doorW + 0.14),
              frameMat
            );
            header.position.set(localCenterX, doorH + 0.025, localCenterZ);
            group.add(header);

            [-1, 1].forEach((dir) => {
              const jamb = new THREE.Mesh(
                isZ
                  ? new THREE.BoxGeometry(0.068, doorH, fullDepth)
                  : new THREE.BoxGeometry(fullDepth, doorH, 0.068),
                frameMat
              );
              jamb.position.set(
                isZ ? dir * (doorW / 2 + 0.026) : localCenterX,
                doorH / 2,
                isZ ? localCenterZ : dir * (doorW / 2 + 0.026)
              );
              group.add(jamb);
            });
          }
        }
      }

      // Wall-local anchor transform (local +Z points INWARD into the room, local +X runs along wall!)
      // Positioned cleanly at inward surface face (+0.042m from wall center = flush with inner face)
      const wallAnchor = new THREE.Group();
      const inwardOffset = t / 2 + 0.004;
      if (side === "north") {
        wallAnchor.position.set(0, 0, -W / 2 + inwardOffset);
        wallAnchor.rotation.y = 0; // local +Z -> +Z (inward)
      } else if (side === "south") {
        wallAnchor.position.set(0, 0, W / 2 - inwardOffset);
        wallAnchor.rotation.y = Math.PI; // local +Z -> -Z (inward)
      } else if (side === "west") {
        wallAnchor.position.set(-L / 2 + inwardOffset, 0, 0);
        wallAnchor.rotation.y = Math.PI / 2; // local +Z -> +X (inward)
      } else {
        wallAnchor.position.set(L / 2 - inwardOffset, 0, 0);
        wallAnchor.rotation.y = -Math.PI / 2; // local +Z -> -X (inward)
      }
      group.add(wallAnchor);

      // Subtle Matte Aged-Bronze Selection Outline Frame (never harsh neon!)
      const insetW = Math.max(0.4, span - 0.14);
      const insetH = Math.max(0.8, H - 0.22);
      const borderMat = new THREE.MeshBasicMaterial({
        color: "#9E7B4F",
        transparent: true,
        opacity: 0.72,
      });
      const highlightMesh = new THREE.Group();
      highlightMesh.visible = false;
      const bw = 0.022;
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(insetW, bw, 0.008), borderMat);
      topBar.position.set(0, H - 0.11, 0.015);
      const botBar = topBar.clone();
      botBar.position.y = 0.11;
      const leftBar = new THREE.Mesh(new THREE.BoxGeometry(bw, insetH, 0.008), borderMat);
      leftBar.position.set(-insetW / 2, H / 2, 0.015);
      const rightBar = leftBar.clone();
      rightBar.position.x = insetW / 2;
      highlightMesh.add(topBar, botBar, leftBar, rightBar);
      wallAnchor.add(highlightMesh);

      // Dedicated Flush-Mounted Wall Decor & Custom Openings Containers
      const decorMountGroup = new THREE.Group();
      const openingsGroup = new THREE.Group();
      wallAnchor.add(decorMountGroup, openingsGroup);

      wallsMap.set(wallId, {
        wallId,
        label: spec.label,
        side,
        spanM: span,
        heightM: H,
        hasDoor: openDoor,
        doorSpanHalfM: openDoor ? doorW / 2 : 0,
        segments,
        wallAnchor,
        highlightMesh,
        highlightMat: borderMat,
        decorMountGroup,
        openingsGroup,
        openings: [],
        decorHolder: null,
        decorDragOutline: null,
        decorPreset: "none",
        decorU: 0.5,
        decorV: 0.56,
      });
    }

    // Architectural skirting along solid North/South walls
    const skirtMat = new THREE.MeshStandardMaterial({ color: "#DBD3C5", roughness: 0.58 });
    const skirtH = 0.09;
    if (!hasDoor.north) {
      const sNorth = new THREE.Mesh(new THREE.BoxGeometry(L, skirtH, 0.018), skirtMat);
      sNorth.position.set(0, skirtH / 2, -W / 2 + 0.045);
      group.add(sNorth);
    }
    if (!hasDoor.south) {
      const sSouth = new THREE.Mesh(new THREE.BoxGeometry(L, skirtH, 0.018), skirtMat);
      sSouth.position.set(0, skirtH / 2, W / 2 - 0.045);
      group.add(sSouth);
    }
  }

  /**
   * Swap material on ONE specific wall ONLY (leaves every other wall & room untouched!).
   */
  applyWallMaterial(roomId, wallId, materialMeta = {}) {
    const entry = this.roomEntries.get(roomId);
    if (!entry) return;
    const wall = entry.walls.get(wallId);
    if (!wall) return;

    for (const seg of wall.segments) {
      seg.mesh.material.dispose();
      seg.mesh.material = this._createClonedWallMaterial(materialMeta, seg.spanM, seg.heightM);
    }
  }

  /**
   * Apply a wall material to all 4 walls of THIS room ONLY (never touches other rooms!).
   */
  applyRoomAllWallsMaterial(roomId, materialMeta = {}) {
    const entry = this.roomEntries.get(roomId);
    if (!entry) return;
    for (const wallId of entry.walls.keys()) {
      this.applyWallMaterial(roomId, wallId, materialMeta);
    }
  }

  _rebuildInteractiveDecorList() {
    this.interactiveDecorMeshes = [];
    for (const entry of this.roomEntries.values()) {
      for (const wall of entry.walls.values()) {
        if (!wall.decorHolder) continue;
        wall.decorHolder.traverse((obj) => {
          if (obj.isMesh && !obj.userData.isDragOutline) {
            this.interactiveDecorMeshes.push(obj);
          }
        });
      }
    }
  }

  // =========================================================================
  // 7 FLUSH-MOUNTED PROCEDURAL WALL ORNAMENTS (DRAGGABLE IN 3D, ZERO Z-FIGHTING)
  // =========================================================================
  applyWallDecor(roomId, wallId, presetId = "none", placement = {}) {
    const entry = this.roomEntries.get(roomId);
    if (!entry) return;
    const wall = entry.walls.get(wallId);
    if (!wall) return;

    const mount = wall.decorMountGroup;
    while (mount.children.length > 0) mount.remove(mount.children[0]);
    wall.decorHolder = null;
    wall.decorDragOutline = null;
    wall.decorPreset = presetId || "none";

    if (!presetId || presetId === "none") {
      this._rebuildInteractiveDecorList();
      return;
    }

    const span = wall.spanM;
    const H = wall.heightM;

    // Resolve normalized (u, v) from explicit coordinates or backwards-compatible position label
    let targetU = typeof placement === "object" && placement !== null && typeof placement.u === "number"
      ? placement.u
      : null;
    let targetV = typeof placement === "object" && placement !== null && typeof placement.v === "number"
      ? placement.v
      : null;

    if (targetU === null || targetV === null) {
      const legacyPos =
        typeof placement === "string" ? placement : (placement && placement.position) || "center";
      if (legacyPos === "left") {
        targetU = 0.22;
        targetV = 0.56;
      } else if (legacyPos === "right") {
        targetU = 0.78;
        targetV = 0.56;
      } else if (legacyPos === "corner") {
        targetU = 0.85;
        targetV = 0.52;
      } else {
        targetU = 0.5;
        targetV = 0.56;
      }
    }

    const rawX = (targetU - 0.5) * span;
    const rawY = targetV * H;
    const clamped = this._clampWallLocalXY(wall, presetId, rawX, rawY);
    wall.decorU = clamped.u;
    wall.decorV = clamped.v;

    const holder = new THREE.Group();
    // +0.03m inward along wall surface normal => ZERO Z-fighting!
    holder.position.set(clamped.x, clamped.y, 0.03);
    mount.add(holder);
    wall.decorHolder = holder;

    // Subtle aged-bronze selection box displayed only while dragging this ornament
    const bounds = WALL_DECOR_BOUNDS[presetId] || WALL_DECOR_BOUNDS.none;
    const outlineMat = new THREE.MeshBasicMaterial({
      color: "#9E7B4F",
      transparent: true,
      opacity: 0.78,
    });
    const dragOutline = new THREE.Group();
    dragOutline.visible = false;
    const ow = bounds.halfW * 2 + 0.06;
    const oh = bounds.halfH * 2 + 0.06;
    const ob = 0.014;
    const oTop = new THREE.Mesh(new THREE.BoxGeometry(ow, ob, 0.008), outlineMat);
    oTop.position.set(0, oh / 2, 0.005);
    const oBot = oTop.clone();
    oBot.position.y = -oh / 2;
    const oLeft = new THREE.Mesh(new THREE.BoxGeometry(ob, oh, 0.008), outlineMat);
    oLeft.position.set(-ow / 2, 0, 0.005);
    const oRight = oLeft.clone();
    oRight.position.x = ow / 2;
    for (const seg of [oTop, oBot, oLeft, oRight]) {
      seg.userData = { isDragOutline: true };
      dragOutline.add(seg);
    }
    holder.add(dragOutline);
    wall.decorDragOutline = dragOutline;

    // Invisible generous hit plane behind ornament so clicking/dragging thin shapes (guitar, shelf, sconces) feels effortless
    const hitCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(bounds.halfW * 2 + 0.08, bounds.halfH * 2 + 0.08),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitCatcher.position.set(0, 0, 0.012);
    holder.add(hitCatcher);

    const walnutMat = new THREE.MeshStandardMaterial({ color: "#5C3D26", roughness: 0.45 });
    const oakMat = new THREE.MeshStandardMaterial({ color: "#B88758", roughness: 0.48 });
    const brassMat = new THREE.MeshStandardMaterial({
      color: "#B48D57",
      roughness: 0.25,
      metalness: 0.82,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: "#232524", roughness: 0.38, metalness: 0.65 });

    if (presetId === "guitar_mount") {
      // 1. Acoustic Guitar Wall Mount (figure-8 body, soundhole, fretboard, tuning pegs, hanger)
      const g = new THREE.Group();
      g.rotation.z = -0.06; // subtle artistic tilt

      // Wall hanger bracket + wooden mount block
      const mountBlock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.03), walnutMat);
      mountBlock.position.set(0, 0.44, 0.015);
      const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.008, 8, 16, Math.PI), darkMat);
      yoke.position.set(0, 0.43, 0.055);
      yoke.rotation.x = Math.PI / 2;
      g.add(mountBlock, yoke);

      const spruceMat = new THREE.MeshStandardMaterial({ color: "#CFA069", roughness: 0.38 });
      const sideWoodMat = new THREE.MeshStandardMaterial({ color: "#7B4A27", roughness: 0.46 });

      // Lower & upper acoustic bouts (layered cylinders forming classic dreadnought figure-8)
      const lowerBout = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.085, 28), sideWoodMat);
      lowerBout.rotation.x = Math.PI / 2;
      lowerBout.scale.set(1.0, 1.0, 1.06);
      lowerBout.position.set(0, -0.26, 0.055);

      const lowerTop = new THREE.Mesh(new THREE.CircleGeometry(0.184, 28), spruceMat);
      lowerTop.position.set(0, -0.26, 0.099);

      const upperBout = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.142, 0.082, 24), sideWoodMat);
      upperBout.rotation.x = Math.PI / 2;
      upperBout.position.set(0, -0.04, 0.055);

      const upperTop = new THREE.Mesh(new THREE.CircleGeometry(0.138, 24), spruceMat);
      upperTop.position.set(0, -0.04, 0.098);

      // Soundhole + rosette ring + rosewood bridge
      const hole = new THREE.Mesh(
        new THREE.CircleGeometry(0.048, 20),
        new THREE.MeshBasicMaterial({ color: "#1A120B" })
      );
      hole.position.set(0, -0.1, 0.103);
      const rosette = new THREE.Mesh(new THREE.RingGeometry(0.048, 0.058, 22), walnutMat);
      rosette.position.set(0, -0.1, 0.104);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.028, 0.014), walnutMat);
      bridge.position.set(0, -0.28, 0.104);

      // Mahogany neck + rosewood fretboard + headstock + 6 brass tuning pegs
      const neck = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.44, 0.024), walnutMat);
      neck.position.set(0, 0.24, 0.08);
      const headstock = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.12, 0.022), sideWoodMat);
      headstock.position.set(0, 0.51, 0.078);
      g.add(lowerBout, lowerTop, upperBout, upperTop, hole, rosette, bridge, neck, headstock);

      // Fret lines & tuning pegs
      for (let f = 0; f < 6; f++) {
        const fret = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.004, 0.004), brassMat);
        fret.position.set(0, 0.08 + f * 0.055, 0.094);
        g.add(fret);
      }
      for (const side of [-1, 1]) {
        for (const py of [0.47, 0.51, 0.55]) {
          const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.024, 8), brassMat);
          peg.rotation.z = Math.PI / 2;
          peg.position.set(side * 0.046, py, 0.078);
          g.add(peg);
        }
      }
      holder.add(g);
    } else if (presetId === "gallery_trio") {
      // 2. Gallery Photo Frame Trio (3 asymmetric minimal frames with passe-partout borders)
      const frames = [
        { x: -0.44, y: 0.06, w: 0.34, h: 0.44, art: 0 },
        { x: 0.0, y: -0.02, w: 0.42, h: 0.54, art: 1 },
        { x: 0.44, y: 0.08, w: 0.32, h: 0.42, art: 2 },
      ];
      const matteMat = new THREE.MeshStandardMaterial({ color: "#FAF8F4", roughness: 0.9 });
      for (const fr of frames) {
        const outer = new THREE.Mesh(new THREE.BoxGeometry(fr.w, fr.h, 0.028), walnutMat);
        outer.position.set(fr.x, fr.y, 0.014);
        const passe = new THREE.Mesh(new THREE.PlaneGeometry(fr.w - 0.04, fr.h - 0.04), matteMat);
        passe.position.set(fr.x, fr.y, 0.03);
        const art = new THREE.Mesh(
          new THREE.PlaneGeometry(fr.w - 0.1, fr.h - 0.12),
          new THREE.MeshStandardMaterial({ map: this._makeArtCanvasTexture(fr.art), roughness: 0.85 })
        );
        art.position.set(fr.x, fr.y, 0.033);
        holder.add(outer, passe, art);
      }
    } else if (presetId === "statement_print") {
      // 3. Large Statement Framed Print
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.12, 0.034), brassMat);
      frame.position.set(0, 0, 0.017);
      const canvasMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.76, 1.04),
        new THREE.MeshStandardMaterial({ map: this._makeArtCanvasTexture(0), roughness: 0.84 })
      );
      canvasMesh.position.set(0, 0, 0.037);
      holder.add(frame, canvasMesh);
    } else if (presetId === "floating_shelf") {
      // 4. Floating Wooden Shelf + Ceramic Vases + Trailing Plant
      const shelfW = Math.min(1.18, span * 0.52);
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(shelfW, 0.042, 0.22), walnutMat);
      shelf.position.set(0, -0.08, 0.11);
      shelf.castShadow = true;
      holder.add(shelf);

      // 3 sculpted ceramic / terracotta vases
      const vase1 = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.068, 0.24, 18),
        new THREE.MeshStandardMaterial({ color: "#E8E1D4", roughness: 0.55 })
      );
      vase1.position.set(-shelfW * 0.28, 0.06, 0.11);

      const vase2 = new THREE.Mesh(
        new THREE.SphereGeometry(0.078, 18, 14),
        new THREE.MeshStandardMaterial({ color: "#B86B43", roughness: 0.65 })
      );
      vase2.scale.set(1, 1.2, 1);
      vase2.position.set(-shelfW * 0.06, 0.035, 0.12);

      const planter = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.052, 0.11, 16),
        new THREE.MeshStandardMaterial({ color: "#D6CEC0", roughness: 0.7 })
      );
      planter.position.set(shelfW * 0.28, -0.005, 0.12);

      // Trailing vine leaves draping delicately over shelf edge
      const leafMat = new THREE.MeshStandardMaterial({
        color: "#3F6746",
        roughness: 0.55,
        side: THREE.DoubleSide,
      });
      for (let i = 0; i < 6; i++) {
        const lf = new THREE.Mesh(new THREE.CircleGeometry(0.035, 10), leafMat);
        lf.position.set(shelfW * 0.28 + (i % 2 ? 0.03 : -0.025), 0.05 - i * 0.055, 0.18 + i * 0.006);
        lf.rotation.set(0.25, 0, i * 0.35);
        holder.add(lf);
      }
      holder.add(vase1, vase2, planter);
    } else if (presetId === "round_mirror") {
      // 5. Round Brass Wall Mirror (beveled circular glass + aged-bronze frame + stud)
      const r = 0.42;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.024, 14, 42), brassMat);
      rim.position.set(0, 0, 0.025);
      const glass = new THREE.Mesh(
        new THREE.CircleGeometry(r - 0.015, 36),
        new THREE.MeshStandardMaterial({ color: "#DDE4E8", roughness: 0.05, metalness: 0.9 })
      );
      glass.position.set(0, 0, 0.02);
      const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 14), brassMat);
      stud.rotation.x = Math.PI / 2;
      stud.position.set(0, r + 0.12, 0.015);
      const strapL = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.22, 0.008), walnutMat);
      strapL.position.set(-0.08, r + 0.04, 0.014);
      strapL.rotation.z = -0.36;
      const strapR = strapL.clone();
      strapR.position.x = 0.08;
      strapR.rotation.z = 0.36;
      holder.add(rim, glass, stud, strapL, strapR);
    } else if (presetId === "sconce_pair") {
      // 6. Minimal Wall Sconce Pair (warm glowing architectural up/down lights)
      const pairSpan = Math.min(0.95, span * 0.32);
      const bulbMat = new THREE.MeshStandardMaterial({
        color: "#FFF4DC",
        emissive: new THREE.Color("#FFCB77"),
        emissiveIntensity: this.activeLightingMode === "evening" ? 1.8 : 1.0,
        roughness: 0.2,
      });
      for (const dir of [-1, 1]) {
        const sx = dir * (pairSpan / 2);
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.02, 16), brassMat);
        plate.rotation.x = Math.PI / 2;
        plate.position.set(sx, 0, 0.01);
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.28, 16), brassMat);
        cyl.position.set(sx, 0, 0.055);
        const topGlow = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), bulbMat);
        topGlow.position.set(sx, 0.15, 0.055);
        const botGlow = topGlow.clone();
        botGlow.position.y = -0.15;
        holder.add(plate, cyl, topGlow, botGlow);
      }
    }

    // Tag all ornament meshes for direct 3D click-and-drag raycasting
    holder.traverse((obj) => {
      if (obj.isMesh && !obj.userData.isDragOutline) {
        obj.userData = { ...obj.userData, isWallDecor: true, roomId, wallId };
      }
    });
    this._rebuildInteractiveDecorList();
  }

  // =========================================================================
  // MAIN ENTRY DOOR, CARPENTRY, COUCHES, DECOR, POP CEILINGS & CHANDELIERS
  // =========================================================================
  _buildDetailedMainEntryDoor(group, L, W, H, lamMat) {
    // Strictly on MAIN_DOOR exterior opening (South wall), single architrave frame + swinging leaf
    const doorW = Math.min(1.04, Math.min(L, W) * 0.46);
    const doorH = Math.min(2.12, H - 0.36);
    const zPos = W / 2;

    const frameMat = new THREE.MeshStandardMaterial({ color: "#523823", roughness: 0.42 });
    const brassMat = new THREE.MeshStandardMaterial({ color: "#B5905B", roughness: 0.25, metalness: 0.82 });
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: "#222423", roughness: 0.32, metalness: 0.72 });

    const sill = new THREE.Mesh(
      new THREE.BoxGeometry(doorW + 0.14, 0.022, 0.18),
      new THREE.MeshStandardMaterial({ color: "#C8C1B4", roughness: 0.3 })
    );
    sill.position.set(0, 0.011, zPos);
    group.add(sill);

    const topTrim = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.22, 0.09, 0.15), frameMat);
    topTrim.position.set(0, doorH + 0.045, zPos);
    group.add(topTrim);
    [-1, 1].forEach((dir) => {
      const sideTrim = new THREE.Mesh(new THREE.BoxGeometry(0.085, doorH + 0.04, 0.15), frameMat);
      sideTrim.position.set(dir * (doorW / 2 + 0.045), doorH / 2, zPos);
      group.add(sideTrim);
    });

    // Hinged on right jamb when facing South so door swings cleanly inward into Foyer (-Z)
    const pivot = new THREE.Group();
    pivot.position.set(-doorW / 2, 0, zPos);
    group.add(pivot);
    this.doorPivot = pivot;
    pivot.rotation.y = this.doorAngle;

    const leafThickness = 0.052;
    const leaf = new THREE.Mesh(
      new THREE.BoxGeometry(doorW - 0.015, doorH - 0.015, leafThickness),
      lamMat
    );
    leaf.position.set(doorW / 2, doorH / 2, 0);
    leaf.castShadow = true;
    leaf.userData = { isMainDoor: true };
    pivot.add(leaf);
    this.interactiveDoorMeshes.push(leaf);

    const panelFrameMat = new THREE.MeshStandardMaterial({ color: "#4B3320", roughness: 0.5 });
    for (const p of [
      { y: 1.62, h: 0.58 },
      { y: 1.0, h: 0.48 },
      { y: 0.42, h: 0.48 },
    ]) {
      for (const side of [-1, 1]) {
        const zFace = side * (leafThickness / 2 + 0.008);
        const bezel = new THREE.Mesh(new THREE.BoxGeometry(doorW * 0.68, p.h, 0.014), panelFrameMat);
        bezel.position.set(doorW / 2, p.y, zFace);
        bezel.userData = { isMainDoor: true };
        pivot.add(bezel);
        this.interactiveDoorMeshes.push(bezel);

        const inset = new THREE.Mesh(new THREE.BoxGeometry(doorW * 0.58, p.h - 0.07, 0.016), lamMat);
        inset.position.set(doorW / 2, p.y, zFace + side * 0.004);
        inset.userData = { isMainDoor: true };
        pivot.add(inset);
        this.interactiveDoorMeshes.push(inset);
      }
    }

    for (const side of [-1, 1]) {
      const zFace = side * (leafThickness / 2 + 0.01);
      const escutcheon = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.22, 0.012), darkMetalMat);
      escutcheon.position.set(doorW - 0.11, 0.98, zFace);
      const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.04, 12), brassMat);
      spindle.rotation.x = Math.PI / 2;
      spindle.position.set(doorW - 0.11, 1.02, zFace + side * 0.02);
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.02, 0.016), brassMat);
      lever.position.set(doorW - 0.165, 1.02, zFace + side * 0.042);
      lever.userData = { isMainDoor: true };
      pivot.add(escutcheon, spindle, lever);
      this.interactiveDoorMeshes.push(lever);
    }

    const peepRing = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.068, 16), brassMat);
    peepRing.rotation.x = Math.PI / 2;
    peepRing.position.set(doorW / 2, 1.54, 0);
    const peepLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, 0.072, 14),
      new THREE.MeshStandardMaterial({ color: "#15191C", roughness: 0.08, metalness: 0.9 })
    );
    peepLens.rotation.x = Math.PI / 2;
    peepLens.position.set(doorW / 2, 1.54, 0);
    pivot.add(peepRing, peepLens);

    for (const hy of [0.35, 1.06, 1.78]) {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 10), brassMat);
      hinge.position.set(0.005, hy, 0.028);
      pivot.add(hinge);
    }
  }

  _buildRoomCarpentry(group, roomCode, L, W, H, lamMat) {
    const stoneMat = new THREE.MeshStandardMaterial({ color: "#312F2C", roughness: 0.25, metalness: 0.14 });
    const brassMat = new THREE.MeshStandardMaterial({ color: "#9E7B4F", roughness: 0.32, metalness: 0.72 });

    if (roomCode === "MAIN_DOOR") {
      this._buildDetailedMainEntryDoor(group, L, W, H, lamMat);
      const shoeCab = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.92, Math.min(1.15, W * 0.62)), lamMat);
      shoeCab.position.set(L / 2 - 0.24, 0.46, 0.05);
      const shoeTop = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.03, Math.min(1.17, W * 0.64)),
        new THREE.MeshStandardMaterial({ color: "#ECE6DC", roughness: 0.28 })
      );
      shoeTop.position.set(L / 2 - 0.24, 0.935, 0.05);
      group.add(shoeCab, shoeTop);
    } else if (roomCode === "HALL") {
      const consoleW = Math.min(2.5, L * 0.56);
      const tvUnit = new THREE.Mesh(new THREE.BoxGeometry(consoleW, 0.38, 0.42), lamMat);
      tvUnit.position.set(0, 0.42, -W / 2 + 0.26);
      group.add(tvUnit);
      for (const dx of [-consoleW * 0.3, 0, consoleW * 0.3]) {
        const pull = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.02), brassMat);
        pull.position.set(dx, 0.48, -W / 2 + 0.48);
        group.add(pull);
      }
      const tvPanel = new THREE.Mesh(new THREE.BoxGeometry(consoleW * 0.94, 1.52, 0.045), lamMat);
      tvPanel.position.set(0, 1.44, -W / 2 + 0.07);
      group.add(tvPanel);
    } else if (roomCode === "KITCHEN") {
      // Built dynamically by `applyKitchenPlanner(...)` (Straight / Parallel / L-Shaped Modular)
    } else if (roomCode === "MASTER_BEDROOM" || roomCode.includes("BEDROOM")) {
      // Wardrobe built dynamically by `applyWardrobePlanner(...)`; keep headboard fixed to bed wall
      const headboard = new THREE.Mesh(new THREE.BoxGeometry(1.92, 1.12, 0.08), lamMat);
      headboard.position.set(-0.28, 0.56, W / 2 - 0.1);
      headboard.castShadow = true;
      group.add(headboard);
    } else {
      const vanW = Math.min(1.06, L * 0.54);
      const vanity = new THREE.Mesh(new THREE.BoxGeometry(vanW, 0.48, 0.46), lamMat);
      vanity.position.set(-L * 0.16, 0.62, -W / 2 + 0.28);
      const counter = new THREE.Mesh(
        new THREE.BoxGeometry(vanW + 0.04, 0.04, 0.49),
        new THREE.MeshStandardMaterial({ color: "#F1ECE3", roughness: 0.22 })
      );
      counter.position.set(-L * 0.16, 0.88, -W / 2 + 0.28);
      group.add(vanity, counter);
    }
  }

  setCouchPreset(presetId) {
    this.activeCouchPreset = presetId;
    for (const entry of this.roomEntries.values()) {
      if (entry.couchGroup) this._buildHallCouchSet(entry.couchGroup, entry.lenM, entry.widM, presetId);
    }
  }

  _buildHallCouchSet(group, L, W, presetId) {
    while (group.children.length > 0) group.remove(group.children[0]);
    const preset = COUCH_PRESETS.find((p) => p.id === presetId) || COUCH_PRESETS[0];

    const fabricMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#FFFFFF"),
      map: this._getSurfaceTexture(
        { hex: preset.color, accent: preset.accent, pattern: preset.fabric },
        2,
        2
      ),
      roughness: preset.fabric === "leather" ? 0.38 : preset.fabric === "velvet" ? 0.72 : 0.9,
      metalness: preset.fabric === "leather" ? 0.08 : 0.0,
    });
    const pillowMat = new THREE.MeshStandardMaterial({ color: preset.pillowColor, roughness: 0.88 });
    const pillowAltMat = new THREE.MeshStandardMaterial({ color: "#EFEAE1", roughness: 0.9 });
    const legMat = new THREE.MeshStandardMaterial({ color: preset.frameColor, roughness: 0.45, metalness: 0.1 });

    const sofaZ = Math.min(W * 0.2, W / 2 - 0.62);
    const sofaX = -L * 0.08;
    const sofaW = Math.min(2.15, L * 0.48);
    const depth = 0.84;

    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(L * 0.68, sofaW + 0.95), Math.min(W * 0.56, 2.05)),
      new THREE.MeshStandardMaterial({
        map: this._getSurfaceTexture({ hex: "#DFD7C8", accent: "#B8AC97", pattern: "rug" }, 3, 3),
        roughness: 0.96,
      })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(sofaX, 0.012, sofaZ - 0.44);
    group.add(rug);

    const addLegs = (cx, cz, spanX, spanZ, h = 0.14) => {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.015, h, 8), legMat);
          leg.position.set(cx + sx * (spanX / 2 - 0.08), h / 2, cz + sz * (spanZ / 2 - 0.08));
          group.add(leg);
        }
      }
    };

    const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(sofaW, 0.14, depth), legMat);
    basePlinth.position.set(sofaX, 0.21, sofaZ);
    group.add(basePlinth);
    addLegs(sofaX, sofaZ, sofaW, depth, 0.14);

    const innerW = sofaW - 0.28;
    const cw = innerW / 3 - 0.018;
    for (let i = 0; i < 3; i++) {
      const cx = sofaX - innerW / 2 + (i + 0.5) * (innerW / 3);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.17, depth - 0.16), fabricMat);
      seat.position.set(cx, 0.365, sofaZ - 0.03);
      const backCush = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.38, 0.16), fabricMat);
      backCush.position.set(cx, 0.62, sofaZ + depth / 2 - 0.18);
      backCush.rotation.x = -0.14;
      group.add(seat, backCush);
    }

    const backShell = new THREE.Mesh(new THREE.BoxGeometry(sofaW, 0.54, 0.11), fabricMat);
    backShell.position.set(sofaX, 0.54, sofaZ + depth / 2 - 0.055);
    group.add(backShell);

    const armW = preset.id === "walnut_velvet" ? 0.09 : 0.14;
    const armMat = preset.id === "walnut_velvet" ? legMat : fabricMat;
    for (const dir of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(armW, 0.42, depth), armMat);
      arm.position.set(sofaX + dir * (sofaW / 2 - armW / 2), 0.48, sofaZ);
      group.add(arm);
    }

    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 0.11), pillowMat);
    p1.position.set(sofaX - sofaW / 2 + 0.32, 0.58, sofaZ + 0.12);
    p1.rotation.set(-0.18, 0.28, 0.06);
    const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.28, 0.11), pillowAltMat);
    p2.position.set(sofaX + sofaW / 2 - 0.32, 0.58, sofaZ + 0.12);
    p2.rotation.set(-0.18, -0.26, -0.05);
    group.add(p1, p2);

    if (preset.id === "l_boucle") {
      const chaiseW = 0.8;
      const chaiseD = 1.02;
      const chaiseX = sofaX - sofaW / 2 + chaiseW / 2;
      const chaiseZ = sofaZ - depth / 2 - chaiseD / 2 + 0.06;
      const chaiseBase = new THREE.Mesh(new THREE.BoxGeometry(chaiseW, 0.14, chaiseD), legMat);
      chaiseBase.position.set(chaiseX, 0.21, chaiseZ);
      const chaiseCush = new THREE.Mesh(
        new THREE.BoxGeometry(chaiseW - 0.04, 0.18, chaiseD - 0.04),
        fabricMat
      );
      chaiseCush.position.set(chaiseX, 0.37, chaiseZ);
      addLegs(chaiseX, chaiseZ, chaiseW, chaiseD, 0.14);
      group.add(chaiseBase, chaiseCush);
    } else if (preset.id === "walnut_velvet") {
      const chair = new THREE.Group();
      chair.position.set(sofaX - sofaW / 2 - 0.42, 0, sofaZ - 0.72);
      chair.rotation.y = 0.65;
      const cSeat = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.14, 0.64), fabricMat);
      cSeat.position.y = 0.38;
      const cBack = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.4, 0.12), fabricMat);
      cBack.position.set(0, 0.62, 0.26);
      cBack.rotation.x = -0.15;
      const cFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.54, 0.66), legMat);
      cFrameL.position.set(-0.33, 0.27, 0);
      const cFrameR = cFrameL.clone();
      cFrameR.position.x = 0.33;
      chair.add(cSeat, cBack, cFrameL, cFrameR);
      group.add(chair);
    } else if (preset.id === "tan_leather") {
      const ott = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.24, 0.54), fabricMat);
      ott.position.set(sofaX + sofaW * 0.35, 0.28, sofaZ - 0.9);
      addLegs(sofaX + sofaW * 0.35, sofaZ - 0.9, 0.66, 0.54, 0.16);
      group.add(ott);
    }

    const tableZ = sofaZ - 0.92;
    const tableX = sofaX + (preset.id === "l_boucle" ? 0.28 : 0);
    const topMat =
      preset.id === "l_boucle" || preset.id === "tan_leather"
        ? new THREE.MeshStandardMaterial({ color: "#EAE3D7", roughness: 0.24, metalness: 0.05 })
        : new THREE.MeshStandardMaterial({ color: "#7B5738", roughness: 0.42 });

    if (preset.id === "l_boucle") {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.41, 0.34, 28), topMat);
      drum.position.set(tableX, 0.17, tableZ);
      group.add(drum);
    } else {
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.045, 0.54), topMat);
      top.position.set(tableX, 0.36, tableZ);
      group.add(top);
      addLegs(tableX, tableZ, 0.94, 0.46, 0.34);
    }
    const book = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.032, 0.18),
      new THREE.MeshStandardMaterial({ color: "#2D312E", roughness: 0.7 })
    );
    book.position.set(tableX - 0.15, 0.398, tableZ + 0.03);
    book.rotation.y = 0.15;
    const tray = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.085, 0.045, 20),
      new THREE.MeshStandardMaterial({ color: "#9E7B4F", roughness: 0.32, metalness: 0.55 })
    );
    tray.position.set(tableX + 0.17, 0.402, tableZ - 0.03);
    group.add(book, tray);

    // Soft architectural contact shadows under sofa & coffee table + real shadow casting
    const sofaShadow = this._makeContactShadow(sofaW + 0.35, depth + 0.32, 0.44);
    sofaShadow.position.set(sofaX, 0.015, sofaZ);
    const tableShadow = this._makeContactShadow(1.25, 0.78, 0.36);
    tableShadow.position.set(tableX, 0.016, tableZ);
    group.add(sofaShadow, tableShadow);

    group.traverse((obj) => {
      if (obj.isMesh && !obj.userData.isContactShadow && obj !== rug) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }

  _furnitureCodeToPreset(itemCode) {
    const map = {
      "FURN-DINING-4SEATER": "dining_4_rect",
      "FURN-DINING-6MARBLE": "dining_6_marble",
      "FURN-DINING-ROUND": "dining_round_bistro",
      "FURN-DINING-NONE": "dining_none",
      "FURN-ACCENT-CHAIR": "accent_chair",
      "FURN-ACCENT-NONE": "accent_none",
    };
    return map[itemCode] || itemCode || "dining_none";
  }

  _rebuildInteractiveFloorFurnitureList() {
    this.interactiveFloorFurnitureMeshes = [];
    for (const entry of this.roomEntries.values()) {
      if (!entry.floorFurniture) continue;
      for (const slot of Object.values(entry.floorFurniture)) {
        if (!slot.holder) continue;
        slot.holder.traverse((obj) => {
          if (obj.isMesh && !obj.userData.isDragOutline) {
            this.interactiveFloorFurnitureMeshes.push(obj);
          }
        });
      }
    }
  }

  /**
   * Build procedural Dining Table & Chairs or Sculptural Accent Chair on the floor
   * with full click-and-drag support and safe wall-boundary clamping.
   */
  applyFloorFurniture(roomId, furnitureKey, presetId, placement = {}) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !entry.floorFurniture || !entry.floorFurniture[furnitureKey]) return;
    const slot = entry.floorFurniture[furnitureKey];

    while (slot.group.children.length > 0) slot.group.remove(slot.group.children[0]);
    slot.holder = null;
    slot.dragOutline = null;
    slot.presetId = presetId || (furnitureKey === "dining" ? "dining_none" : "accent_none");

    if (
      !presetId ||
      presetId === "dining_none" ||
      presetId === "accent_none" ||
      presetId === "none"
    ) {
      this._rebuildInteractiveFloorFurnitureList();
      return;
    }

    const defaultU = furnitureKey === "dining" ? 0.77 : 0.18;
    const defaultW = furnitureKey === "dining" ? 0.3 : 0.76;
    const u = typeof placement.u === "number" ? placement.u : slot.u ?? defaultU;
    const w = typeof placement.w === "number" ? placement.w : slot.w ?? defaultW;

    const rawX = (u - 0.5) * entry.lenM;
    const rawZ = (w - 0.5) * entry.widM;
    const clamped = this._clampFloorFurnitureXZ(entry, presetId, rawX, rawZ);
    slot.u = clamped.u;
    slot.w = clamped.w;

    const holder = new THREE.Group();
    holder.position.set(clamped.x, 0, clamped.z);
    slot.group.add(holder);
    slot.holder = holder;

    const bounds = FLOOR_FURNITURE_BOUNDS[presetId] || { halfX: 0.5, halfZ: 0.5 };
    // Subtle aged-bronze floor footprint shown while dragging
    const outlineMat = new THREE.MeshBasicMaterial({
      color: "#9E7B4F",
      transparent: true,
      opacity: 0.75,
    });
    const dragOutline = new THREE.Group();
    dragOutline.visible = false;
    const ow = bounds.halfX * 2 + 0.08;
    const oz = bounds.halfZ * 2 + 0.08;
    const barN = new THREE.Mesh(new THREE.BoxGeometry(ow, 0.012, 0.025), outlineMat);
    barN.position.set(0, 0.018, -oz / 2);
    const barS = barN.clone();
    barS.position.z = oz / 2;
    const barW = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.012, oz), outlineMat);
    barW.position.set(-ow / 2, 0.018, 0);
    const barE = barW.clone();
    barE.position.x = ow / 2;
    for (const seg of [barN, barS, barW, barE]) {
      seg.userData = { isDragOutline: true };
      dragOutline.add(seg);
    }
    holder.add(dragOutline);
    slot.dragOutline = dragOutline;

    const walnutMat = new THREE.MeshStandardMaterial({
      color: "#FFFFFF",
      map: this._getSurfaceTexture({ hex: "#7A5233", accent: "#4E321C", pattern: "woodgrain" }, 1, 1),
      roughness: 0.44,
    });
    const oakMat = new THREE.MeshStandardMaterial({
      color: "#FFFFFF",
      map: this._getSurfaceTexture({ hex: "#C09260", accent: "#94683B", pattern: "woodgrain" }, 1, 1),
      roughness: 0.48,
    });
    const marbleMat = new THREE.MeshStandardMaterial({
      color: "#FFFFFF",
      map: this._getSurfaceTexture({ hex: "#F2EFE9", accent: "#C8B89E", pattern: "marble" }, 1, 1),
      roughness: 0.2,
      metalness: 0.06,
    });
    const blackMetalMat = new THREE.MeshStandardMaterial({ color: "#232524", roughness: 0.35, metalness: 0.72 });
    const brassMat = new THREE.MeshStandardMaterial({ color: "#AD8651", roughness: 0.28, metalness: 0.78 });
    const linenCushMat = new THREE.MeshStandardMaterial({
      color: "#FFFFFF",
      map: this._getSurfaceTexture({ hex: "#E2DACD", accent: "#C4B9A6", pattern: "linen" }, 2, 2),
      roughness: 0.88,
    });
    const boucleMat = new THREE.MeshStandardMaterial({
      color: "#FFFFFF",
      map: this._getSurfaceTexture({ hex: "#EEE9E0", accent: "#CFC7B8", pattern: "boucle" }, 2, 2),
      roughness: 0.92,
    });

    const addDiningChair = (cx, cz, rotY, frameMat, seatMat) => {
      const ch = new THREE.Group();
      ch.position.set(cx, 0, cz);
      ch.rotation.y = rotY;
      // 4 slim tapered legs
      for (const lx of [-0.18, 0.18]) {
        for (const lz of [-0.18, 0.18]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.012, 0.45, 8), frameMat);
          leg.position.set(lx, 0.225, lz);
          ch.add(leg);
        }
      }
      // Cushioned seat
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.42), seatMat);
      seat.position.set(0, 0.46, 0);
      // Curved backrest uprights + cushioned back pad
      for (const lx of [-0.17, 0.17]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.014, 0.4, 8), frameMat);
        post.position.set(lx, 0.66, -0.19);
        post.rotation.x = -0.08;
        ch.add(post);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.05), seatMat);
      back.position.set(0, 0.74, -0.2);
      back.rotation.x = -0.08;
      ch.add(seat, back);
      holder.add(ch);
    };

    if (presetId === "dining_4_rect") {
      // 1. 4-Seater Compact Rectangular (warm walnut top, tapered legs, 4 upholstered chairs)
      const tw = 1.2;
      const td = 0.76;
      const top = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.045, td), walnutMat);
      top.position.y = 0.75;
      top.castShadow = true;
      holder.add(top);

      for (const lx of [-tw / 2 + 0.09, tw / 2 - 0.09]) {
        for (const lz of [-td / 2 + 0.08, td / 2 - 0.08]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.018, 0.73, 10), walnutMat);
          leg.position.set(lx, 0.365, lz);
          holder.add(leg);
        }
      }
      // Subtle linen runner & stoneware bowl
      const runner = new THREE.Mesh(new THREE.BoxGeometry(tw * 0.86, 0.006, 0.22), linenCushMat);
      runner.position.y = 0.776;
      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.075, 0.065, 20),
        new THREE.MeshStandardMaterial({ color: "#DFD7C8", roughness: 0.55 })
      );
      bowl.position.y = 0.81;
      holder.add(runner, bowl);

      addDiningChair(-0.3, -td / 2 - 0.16, 0, walnutMat, linenCushMat);
      addDiningChair(0.3, -td / 2 - 0.16, 0, walnutMat, linenCushMat);
      addDiningChair(-0.3, td / 2 + 0.16, Math.PI, walnutMat, linenCushMat);
      addDiningChair(0.3, td / 2 + 0.16, Math.PI, walnutMat, linenCushMat);
    } else if (presetId === "dining_6_marble") {
      // 2. 6-Seater Marble / Sintered Stone (veined top, matte-black/bronze pedestal, 6 cushioned chairs)
      const tw = 1.62;
      const td = 0.86;
      const top = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.042, td), marbleMat);
      top.position.y = 0.75;
      top.castShadow = true;
      const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.04, 0.44), blackMetalMat);
      basePlinth.position.y = 0.02;
      const colL = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.71, 20), blackMetalMat);
      colL.position.set(-0.34, 0.38, 0);
      const colR = colL.clone();
      colR.position.x = 0.34;
      const brassBandL = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.06, 20), brassMat);
      brassBandL.position.set(-0.34, 0.12, 0);
      const brassBandR = brassBandL.clone();
      brassBandR.position.x = 0.34;
      const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.03, 22), brassMat);
      tray.position.y = 0.785;
      holder.add(top, basePlinth, colL, colR, brassBandL, brassBandR, tray);

      addDiningChair(-0.42, -td / 2 - 0.16, 0, blackMetalMat, boucleMat);
      addDiningChair(0.42, -td / 2 - 0.16, 0, blackMetalMat, boucleMat);
      addDiningChair(-0.42, td / 2 + 0.16, Math.PI, blackMetalMat, boucleMat);
      addDiningChair(0.42, td / 2 + 0.16, Math.PI, blackMetalMat, boucleMat);
      addDiningChair(-tw / 2 - 0.16, 0, Math.PI / 2, blackMetalMat, boucleMat);
      addDiningChair(tw / 2 + 0.16, 0, -Math.PI / 2, blackMetalMat, boucleMat);
    } else if (presetId === "dining_round_bistro") {
      // 3. Round Pedestal Bistro Table (4-seater round oak + fluted pedestal + radial curved chairs)
      const r = 0.54;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.042, 36), oakMat);
      top.position.y = 0.75;
      top.castShadow = true;
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.71, 20), oakMat);
      ped.position.y = 0.37;
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.29, 0.04, 24), brassMat);
      foot.position.y = 0.02;
      const vase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.065, 0.18, 16),
        new THREE.MeshStandardMaterial({ color: "#C5A068", roughness: 0.35, metalness: 0.5 })
      );
      vase.position.y = 0.86;
      holder.add(top, ped, foot, vase);

      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const dist = r + 0.18;
        addDiningChair(
          Math.cos(ang) * dist,
          Math.sin(ang) * dist,
          -ang - Math.PI / 2,
          oakMat,
          boucleMat
        );
      }
    } else if (presetId === "accent_chair") {
      // Sculptural Lounge Accent Chair (walnut frame + bouclé cushion + brass ferrules)
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 0.64), boucleMat);
      seat.position.set(0, 0.39, 0);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.42, 0.13), boucleMat);
      back.position.set(0, 0.64, -0.25);
      back.rotation.x = -0.18;
      const pillow = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.26, 0.1),
        new THREE.MeshStandardMaterial({ color: "#9E7B4F", roughness: 0.88 })
      );
      pillow.position.set(0.04, 0.58, -0.13);
      pillow.rotation.set(-0.2, 0.14, 0.06);
      holder.add(seat, back, pillow);

      for (const dir of [-1, 1]) {
        const sideArm = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, 0.68), walnutMat);
        sideArm.position.set(dir * 0.355, 0.56, -0.02);
        const legF = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.015, 0.56, 8), walnutMat);
        legF.position.set(dir * 0.355, 0.28, 0.28);
        const legB = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.015, 0.56, 8), walnutMat);
        legB.position.set(dir * 0.355, 0.28, -0.3);
        const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.015, 0.06, 8), brassMat);
        ferrule.position.set(dir * 0.355, 0.03, 0.28);
        holder.add(sideArm, legF, legB, ferrule);
      }
      holder.rotation.y = 0.55;
    }

    // Soft contact shadow under dining set / accent chair + real shadow casting
    const furnShadow = this._makeContactShadow(bounds.halfX * 2.1, bounds.halfZ * 2.1, 0.4);
    holder.add(furnShadow);

    // Tag all child meshes for direct floor click-and-drag raycasting
    holder.traverse((obj) => {
      if (obj.isMesh && !obj.userData.isDragOutline && !obj.userData.isContactShadow) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.userData = { ...obj.userData, isFloorFurniture: true, roomId, furnitureKey };
      }
    });
    this._rebuildInteractiveFloorFurnitureList();
  }

  // =========================================================================
  // 1. CUSTOM WINDOW & DOOR PLACEMENT ON ANY WALL (0.3m DOOR CLEARANCE GUARD)
  // =========================================================================
  _rebuildInteractiveOpeningsList() {
    this.interactiveOpeningMeshes = [];
    this.windowGlowMaterials = [];
    for (const entry of this.roomEntries.values()) {
      for (const wall of entry.walls.values()) {
        for (const op of wall.openings || []) {
          if (!op.holder) continue;
          op.holder.traverse((obj) => {
            if (obj.isMesh && obj.userData.isWindowDaylight) {
              this.windowGlowMaterials.push(obj.material);
            }
            if (obj.isMesh && !obj.userData.isDragOutline) {
              this.interactiveOpeningMeshes.push(obj);
            }
          });
        }
      }
    }
    this._syncWindowDaylightGlow();
  }

  _syncWindowDaylightGlow() {
    const mood = this.activeLightingMood;
    const isEve = mood === "evening_mood" || this.activeLightingMode === "evening";
    const col = isEve ? "#2C3546" : mood === "golden" ? "#FFE4B3" : "#EFF7FF";
    const em = isEve ? "#1A2233" : mood === "golden" ? "#FFC978" : "#DCEEFF";
    const ei = isEve ? 0.25 : mood === "golden" ? 0.72 : 0.65;
    for (const mat of this.windowGlowMaterials) {
      mat.color.set(col);
      if (mat.emissive) {
        mat.emissive.set(em);
        mat.emissiveIntensity = ei;
      }
    }
  }

  applyRoomOpenings(roomId, openingsList = []) {
    const entry = this.roomEntries.get(roomId);
    if (!entry) return;

    // Clear existing custom openings across this room's walls
    for (const wall of entry.walls.values()) {
      while (wall.openingsGroup.children.length > 0) {
        wall.openingsGroup.remove(wall.openingsGroup.children[0]);
      }
      wall.openings = [];
    }

    const frameBronzeMat = new THREE.MeshStandardMaterial({
      color: "#2C2B29",
      roughness: 0.34,
      metalness: 0.65,
    });
    const woodDoorFrameMat = new THREE.MeshStandardMaterial({
      color: "#6A4A2E",
      roughness: 0.44,
    });
    const plasterArchMat = new THREE.MeshStandardMaterial({
      color: "#EDE7DC",
      roughness: 0.78,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: "#B48D57",
      roughness: 0.26,
      metalness: 0.82,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: "#DCEAF0",
      roughness: 0.06,
      metalness: 0.08,
      reflectivity: 0.92,
      transparent: true,
      opacity: 0.42,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });

    for (const rawOp of openingsList || []) {
      const wall = entry.walls.get(rawOp.wall_id);
      if (!wall) continue;

      const isDoor = rawOp.kind === "door";
      const widthM = Math.min(wall.spanM - 0.28, Math.max(0.45, Number(rawOp.width_ft || 4.5) * FT_TO_M));
      const maxH = wall.heightM - 0.14;
      const heightM = Math.min(maxH, Math.max(0.45, Number(rawOp.height_ft || 4.5) * FT_TO_M));
      const sillM = isDoor
        ? 0
        : Math.max(0, Math.min(wall.heightM - heightM - 0.1, Number(rawOp.sill_ft ?? 2.5) * FT_TO_M));

      const rawX = ((typeof rawOp.u === "number" ? rawOp.u : 0.5) - 0.5) * wall.spanM;
      const clamped = this.clampOpeningAlongWall(wall, rawX, widthM, DOOR_CLEARANCE_M);
      if (!clamped.valid) continue; // Strict overlap guard — never render across a doorway!

      const holder = new THREE.Group();
      const centerY = sillM + heightM / 2;
      holder.position.set(clamped.x, centerY, 0.014);
      wall.openingsGroup.add(holder);

      // Aged-bronze drag outline (visible only while dragging horizontally along wall)
      const outlineMat = new THREE.MeshBasicMaterial({
        color: "#9E7B4F",
        transparent: true,
        opacity: 0.85,
      });
      const dragOutline = new THREE.Group();
      dragOutline.visible = false;
      const ow = widthM + 0.08;
      const oh = heightM + 0.08;
      const ob = 0.02;
      const oTop = new THREE.Mesh(new THREE.BoxGeometry(ow, ob, 0.012), outlineMat);
      oTop.position.set(0, oh / 2, 0.075);
      const oBot = oTop.clone();
      oBot.position.y = -oh / 2;
      const oLeft = new THREE.Mesh(new THREE.BoxGeometry(ob, oh, 0.012), outlineMat);
      oLeft.position.set(-ow / 2, 0, 0.075);
      const oRight = oLeft.clone();
      oRight.position.x = ow / 2;
      for (const seg of [oTop, oBot, oLeft, oRight]) {
        seg.userData = { isDragOutline: true };
        dragOutline.add(seg);
      }
      holder.add(dragOutline);

      const frameDepth = 0.11;
      const barT = 0.055;
      const preset = rawOp.preset || (isDoor ? "hinged_flush" : "sliding_3panel");

      if (!isDoor) {
        // Exterior daylight recessed glow backing plane (tracks Morning / Golden / Evening mood!)
        const daylightMat = new THREE.MeshStandardMaterial({
          color: "#EFF7FF",
          emissive: new THREE.Color("#DCEEFF"),
          emissiveIntensity: 0.65,
          roughness: 0.25,
        });
        const backing = new THREE.Mesh(
          new THREE.PlaneGeometry(Math.max(0.2, widthM - barT * 1.4), Math.max(0.2, heightM - barT * 1.4)),
          daylightMat
        );
        backing.position.set(0, 0, 0.008);
        backing.userData = { isWindowDaylight: true };
        holder.add(backing);

        // Recessed perimeter frame casing (4 sides for genuine architectural depth)
        const topF = new THREE.Mesh(new THREE.BoxGeometry(widthM, barT, frameDepth), frameBronzeMat);
        topF.position.set(0, heightM / 2 - barT / 2, frameDepth / 2 - 0.01);
        const botF = new THREE.Mesh(new THREE.BoxGeometry(widthM + 0.06, barT * 1.15, frameDepth + 0.05), frameBronzeMat);
        botF.position.set(0, -heightM / 2 + barT / 2, frameDepth / 2 + 0.015); // marble/aluminium sill ledge
        const leftF = new THREE.Mesh(new THREE.BoxGeometry(barT, heightM, frameDepth), frameBronzeMat);
        leftF.position.set(-widthM / 2 + barT / 2, 0, frameDepth / 2 - 0.01);
        const rightF = leftF.clone();
        rightF.position.x = widthM / 2 - barT / 2;
        holder.add(topF, botF, leftF, rightF);

        // Reflective physical glass plane
        const pane = new THREE.Mesh(
          new THREE.PlaneGeometry(Math.max(0.2, widthM - barT * 2), Math.max(0.2, heightM - barT * 2)),
          glassMat
        );
        pane.position.set(0, 0, 0.042);
        holder.add(pane);

        if (preset === "sliding_3panel") {
          // Mumbai 3-track sliding mullions (2 vertical dividers + slim handle pulls)
          for (const frac of [-1 / 6, 1 / 6]) {
            const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.032, heightM - barT * 2, 0.05), frameBronzeMat);
            mullion.position.set(frac * widthM, 0, 0.045);
            holder.add(mullion);
          }
          const lockHandle = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.14, 0.025), brassMat);
          lockHandle.position.set(-widthM * 0.16 + 0.035, -0.05, 0.072);
          holder.add(lockHandle);
        } else if (preset === "full_balcony") {
          // Full-height sliding French balcony (center interlock stile + subtle framed side drapes inside opening width)
          const centerMullion = new THREE.Mesh(new THREE.BoxGeometry(0.038, heightM - barT * 2, 0.055), frameBronzeMat);
          centerMullion.position.set(0, 0, 0.046);
          const pull = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.24, 0.03), brassMat);
          pull.position.set(0.045, -0.1, 0.078);
          holder.add(centerMullion, pull);

          // Sheer side curtains STRICTLY inside opening width (never bleeding into any doorway!)
          const sheerMat = new THREE.MeshStandardMaterial({
            color: "#FAF6EE",
            roughness: 0.92,
            transparent: true,
            opacity: 0.7,
            side: THREE.DoubleSide,
          });
          const drapeW = Math.min(0.24, widthM * 0.16);
          for (const side of [-1, 1]) {
            const drape = new THREE.Mesh(new THREE.BoxGeometry(drapeW, heightM - 0.06, 0.045), sheerMat);
            drape.position.set(side * (widthM / 2 - drapeW / 2 - 0.02), 0, 0.085);
            holder.add(drape);
          }
        } else {
          // Fixed Corner / Ventilator (horizontal glass louver ribs)
          const ribs = Math.max(2, Math.round(heightM / 0.24));
          for (let i = 1; i < ribs; i++) {
            const ry = -heightM / 2 + (i / ribs) * heightM;
            const rib = new THREE.Mesh(new THREE.BoxGeometry(widthM - barT * 2, 0.018, 0.04), frameBronzeMat);
            rib.position.set(0, ry, 0.045);
            holder.add(rib);
          }
        }
      } else {
        // Custom Door Presets (`hinged_flush`, `sliding_glass`, `open_archway`)
        const jambMat = preset === "open_archway" ? plasterArchMat : preset === "sliding_glass" ? frameBronzeMat : woodDoorFrameMat;
        const jW = preset === "open_archway" ? 0.08 : 0.062;
        const topF = new THREE.Mesh(new THREE.BoxGeometry(widthM, jW, frameDepth), jambMat);
        topF.position.set(0, heightM / 2 - jW / 2, frameDepth / 2 - 0.01);
        const leftF = new THREE.Mesh(new THREE.BoxGeometry(jW, heightM, frameDepth), jambMat);
        leftF.position.set(-widthM / 2 + jW / 2, 0, frameDepth / 2 - 0.01);
        const rightF = leftF.clone();
        rightF.position.x = widthM / 2 - jW / 2;
        holder.add(topF, leftF, rightF);

        if (preset === "hinged_flush") {
          const leaf = new THREE.Mesh(
            new THREE.BoxGeometry(widthM - jW * 2, heightM - jW, 0.045),
            entry.lamMat
          );
          leaf.position.set(0, -jW / 2, 0.036);
          leaf.castShadow = true;
          const lever = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.035), brassMat);
          lever.position.set(widthM / 2 - jW - 0.12, -heightM / 2 + 1.0, 0.072);
          holder.add(leaf, lever);
        } else if (preset === "sliding_glass") {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(widthM + 0.18, 0.045, 0.06), frameBronzeMat);
          rail.position.set(0, heightM / 2 + 0.02, 0.065);
          const backShadow = new THREE.Mesh(
            new THREE.PlaneGeometry(widthM - jW * 2, heightM - jW),
            new THREE.MeshStandardMaterial({ color: "#3A3733", roughness: 0.9 })
          );
          backShadow.position.set(0, -jW / 2, 0.01);
          const glassLeaf = new THREE.Mesh(
            new THREE.BoxGeometry(widthM - jW * 2, heightM - jW, 0.022),
            glassMat
          );
          glassLeaf.position.set(0, -jW / 2, 0.048);
          const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.03, heightM - jW, 0.034), frameBronzeMat);
          midBar.position.set(0, -jW / 2, 0.05);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.36, 0.03), brassMat);
          handle.position.set(0.06, -heightM / 2 + 1.05, 0.072);
          holder.add(rail, backShadow, glassLeaf, midBar, handle);
        } else {
          // Open Archway (sculpted arch recess)
          const recess = new THREE.Mesh(
            new THREE.PlaneGeometry(widthM - jW * 2, heightM - jW),
            new THREE.MeshStandardMaterial({ color: "#2D2A27", roughness: 0.95 })
          );
          recess.position.set(0, -jW / 2, 0.012);
          const archRim = new THREE.Mesh(
            new THREE.TorusGeometry((widthM - jW * 2) / 2, jW * 0.55, 10, 24, Math.PI),
            plasterArchMat
          );
          archRim.position.set(0, heightM / 2 - (widthM - jW * 2) / 2 - jW * 0.5, 0.045);
          holder.add(recess, archRim);
        }
      }

      // Generous invisible hit catcher for effortless horizontal drag on wall
      const hitPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(widthM, heightM),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      );
      hitPlane.position.set(0, 0, 0.092);
      holder.add(hitPlane);

      holder.traverse((obj) => {
        if (obj.isMesh && !obj.userData.isDragOutline) {
          obj.userData = {
            ...obj.userData,
            isCustomOpening: true,
            roomId,
            wallId: wall.wallId,
            openingId: rawOp.id,
          };
        }
      });

      wall.openings.push({
        id: rawOp.id,
        holder,
        dragOutline,
        widthM,
        heightM,
        u: clamped.u,
      });
    }

    this._rebuildInteractiveOpeningsList();
  }

  // =========================================================================
  // 2. MODULAR L-SHAPED / PARALLEL / STRAIGHT KITCHEN PLANNER
  // =========================================================================
  applyKitchenPlanner(roomId, kitchenCfg = {}) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !entry.kitchenGroup) return;

    const grp = entry.kitchenGroup;
    while (grp.children.length > 0) grp.remove(grp.children[0]);

    const { lenM: L, widM: W, heiM: H, lamMat } = entry;
    const layout = kitchenCfg.layout || "l_shaped";
    const includeLoft = kitchenCfg.include_loft !== false;

    const maxMainM = Math.max(1.2, L - 0.16);
    const mainLenM = Math.min(maxMainM, Math.max(1.2, Number(kitchenCfg.counter_length_ft || 8.0) * FT_TO_M));
    const maxRetM = layout === "parallel" ? Math.max(1.2, L - 0.35) : Math.max(0.9, W - 0.85);
    const retLenM = Math.min(maxRetM, Math.max(0.9, Number(kitchenCfg.return_leg_ft || 5.5) * FT_TO_M));

    const depth = 0.6;
    const baseH = 0.84;
    const wallCabY = 1.54;
    const wallCabH = 0.72;
    const loftH = Math.max(0.26, H - (wallCabY + wallCabH) - 0.08);

    const quartzMat = new THREE.MeshStandardMaterial({
      color: "#FFFFFF",
      map: this._getSurfaceTexture({ hex: "#F2EFE8", accent: "#CFC5B4", pattern: "marble" }, 2, 1),
      roughness: 0.15,
      metalness: 0.08,
    });
    const darkPlinthMat = new THREE.MeshStandardMaterial({ color: "#272624", roughness: 0.55 });
    const steelMat = new THREE.MeshStandardMaterial({ color: "#BFC4C8", roughness: 0.22, metalness: 0.85 });
    const blackGlassMat = new THREE.MeshStandardMaterial({ color: "#15171A", roughness: 0.1, metalness: 0.35 });
    const brassMat = new THREE.MeshStandardMaterial({ color: "#A48052", roughness: 0.28, metalness: 0.78 });
    const backsplashMat = new THREE.MeshStandardMaterial({
      map: this._getSurfaceTexture({ pattern: "backsplash" }, 3, 1),
      roughness: 0.22,
      metalness: 0.06,
    });
    const ledMat = new THREE.MeshBasicMaterial({ color: "#FFE3A6", transparent: true, opacity: 0.78 });

    // Helper: build a clean modular counter run aligned along X in local runGroup
    const buildCounterRun = (runLen, { withHob = false, withSink = false, withUpper = true, withChimney = false } = {}) => {
      const run = new THREE.Group();
      // Recessed dark toe-kick plinth + contact shadow
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(runLen - 0.04, 0.1, depth - 0.08), darkPlinthMat);
      plinth.position.set(0, 0.05, -0.02);
      const shadow = this._makeContactShadow(runLen + 0.14, depth + 0.25, 0.42);
      shadow.position.set(0, 0.009, 0.04);
      run.add(plinth, shadow);

      // Base cabinet body using room's live LAMINATE material
      const baseBody = new THREE.Mesh(new THREE.BoxGeometry(runLen, baseH - 0.1, depth), lamMat);
      baseBody.position.set(0, 0.1 + (baseH - 0.1) / 2, 0);
      baseBody.castShadow = true;
      baseBody.receiveShadow = true;
      run.add(baseBody);

      // Flush shutter seams & brushed brass handles
      const numDoors = Math.max(2, Math.round(runLen / 0.56));
      const doorW = runLen / numDoors;
      for (let i = 0; i < numDoors; i++) {
        const cx = -runLen / 2 + (i + 0.5) * doorW;
        if (i > 0) {
          const seam = new THREE.Mesh(new THREE.BoxGeometry(0.008, baseH - 0.12, 0.012), darkPlinthMat);
          seam.position.set(-runLen / 2 + i * doorW, 0.47, depth / 2 + 0.002);
          run.add(seam);
        }
        const pull = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.18, doorW * 0.42), 0.016, 0.022), brassMat);
        pull.position.set(cx, baseH - 0.1, depth / 2 + 0.014);
        run.add(pull);
      }

      // Quartz countertop with subtle front overhang
      const counter = new THREE.Mesh(new THREE.BoxGeometry(runLen + 0.03, 0.04, depth + 0.04), quartzMat);
      counter.position.set(0, baseH + 0.02, 0.015);
      counter.castShadow = true;
      counter.receiveShadow = true;
      run.add(counter);

      // Tiled backsplash + warm under-cabinet LED strip
      const splash = new THREE.Mesh(new THREE.PlaneGeometry(runLen, 0.68), backsplashMat);
      splash.position.set(0, baseH + 0.38, -depth / 2 + 0.012);
      run.add(splash);

      // Recessed Stainless Sink + Gooseneck Tap
      if (withSink) {
        const sinkX = withHob ? -runLen * 0.27 : 0;
        const sinkRim = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.012, 0.42), steelMat);
        sinkRim.position.set(sinkX, baseH + 0.045, 0.01);
        const sinkBasin = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.016, 0.34), darkPlinthMat);
        sinkBasin.position.set(sinkX, baseH + 0.044, 0.01);
        const tapStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.26, 10), steelMat);
        tapStem.position.set(sinkX, baseH + 0.17, -0.18);
        const tapArc = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.011, 8, 14, Math.PI), steelMat);
        tapArc.rotation.y = Math.PI / 2;
        tapArc.position.set(sinkX, baseH + 0.3, -0.105);
        run.add(sinkRim, sinkBasin, tapStem, tapArc);
      }

      // Flush Black Glass 3-Burner Hob + Chimney Hood
      const hobX = withSink ? runLen * 0.24 : 0;
      if (withHob) {
        const hobGlass = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.018, 0.48), blackGlassMat);
        hobGlass.position.set(hobX, baseH + 0.049, 0.02);
        run.add(hobGlass);
        for (const [bx, bz, r] of [
          [-0.2, 0.04, 0.068],
          [0.0, -0.07, 0.052],
          [0.2, 0.04, 0.068],
        ]) {
          const burner = new THREE.Mesh(new THREE.TorusGeometry(r, 0.008, 8, 16), darkPlinthMat);
          burner.rotation.x = Math.PI / 2;
          burner.position.set(hobX + bx, baseH + 0.064, 0.02 + bz);
          run.add(burner);
        }
      }

      if (withChimney && withHob) {
        const hoodW = 0.76;
        const hoodBase = new THREE.Mesh(new THREE.BoxGeometry(hoodW, 0.08, 0.46), blackGlassMat);
        hoodBase.position.set(hobX, wallCabY + 0.08, -0.06);
        const hoodSlope = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.38, 0.28, 4), steelMat);
        hoodSlope.rotation.y = Math.PI / 4;
        hoodSlope.position.set(hobX, wallCabY + 0.26, -0.1);
        const ductH = Math.max(0.25, H - (wallCabY + 0.4));
        const duct = new THREE.Mesh(new THREE.BoxGeometry(0.24, ductH, 0.22), steelMat);
        duct.position.set(hobX, wallCabY + 0.4 + ductH / 2, -0.16);
        run.add(hoodBase, hoodSlope, duct);
      }

      // Upper Wall Cabinets + Optional Ceiling Loft Storage
      if (withUpper) {
        const upperD = 0.36;
        const led = new THREE.Mesh(new THREE.BoxGeometry(runLen - 0.1, 0.018, 0.03), ledMat);
        led.position.set(0, wallCabY - 0.01, -depth / 2 + upperD * 0.65);
        run.add(led);

        if (withChimney && withHob) {
          // Split upper cabinets neatly around chimney hood
          const leftW = Math.max(0, hobX - 0.42 - -runLen / 2);
          const rightW = Math.max(0, runLen / 2 - (hobX + 0.42));
          if (leftW > 0.28) {
            const uL = new THREE.Mesh(new THREE.BoxGeometry(leftW, wallCabH, upperD), lamMat);
            uL.position.set(-runLen / 2 + leftW / 2, wallCabY + wallCabH / 2, -depth / 2 + upperD / 2);
            uL.castShadow = true;
            run.add(uL);
          }
          if (rightW > 0.28) {
            const uR = new THREE.Mesh(new THREE.BoxGeometry(rightW, wallCabH, upperD), lamMat);
            uR.position.set(runLen / 2 - rightW / 2, wallCabY + wallCabH / 2, -depth / 2 + upperD / 2);
            uR.castShadow = true;
            run.add(uR);
          }
        } else {
          const upper = new THREE.Mesh(new THREE.BoxGeometry(runLen, wallCabH, upperD), lamMat);
          upper.position.set(0, wallCabY + wallCabH / 2, -depth / 2 + upperD / 2);
          upper.castShadow = true;
          run.add(upper);
        }

        if (includeLoft && loftH > 0.18) {
          const loft = new THREE.Mesh(new THREE.BoxGeometry(runLen, loftH, upperD + 0.04), lamMat);
          loft.position.set(0, wallCabY + wallCabH + 0.02 + loftH / 2, -depth / 2 + (upperD + 0.04) / 2);
          const gapLine = new THREE.Mesh(new THREE.BoxGeometry(runLen, 0.016, upperD + 0.05), darkPlinthMat);
          gapLine.position.set(0, wallCabY + wallCabH + 0.01, -depth / 2 + (upperD + 0.04) / 2);
          run.add(loft, gapLine);
        }
      }

      return run;
    };

    // Primary North Wall Counter (aligned cleanly from West corner so East doorway stays 100% unobstructed!)
    const mainStartX = -L / 2 + 0.06 + mainLenM / 2;
    const northRun = buildCounterRun(mainLenM, {
      withHob: true,
      withSink: layout === "straight",
      withUpper: true,
      withChimney: true,
    });
    northRun.position.set(mainStartX, 0, -W / 2 + depth / 2 + 0.05);
    grp.add(northRun);

    if (layout === "l_shaped") {
      // Perpendicular West Return Leg starting right behind North counter (with recessed sink!)
      const legActual = Math.min(retLenM, Math.max(0.85, W - depth - 0.18));
      const westRun = buildCounterRun(legActual, {
        withHob: false,
        withSink: true,
        withUpper: true,
        withChimney: false,
      });
      westRun.rotation.y = Math.PI / 2;
      westRun.position.set(-L / 2 + depth / 2 + 0.05, 0, -W / 2 + 0.05 + depth + legActual / 2);
      grp.add(westRun);
    } else if (layout === "parallel") {
      // Opposing South Galley Counter (with recessed sink!)
      const southLen = Math.min(retLenM, maxMainM);
      const southRun = buildCounterRun(southLen, {
        withHob: false,
        withSink: true,
        withUpper: true,
        withChimney: false,
      });
      southRun.rotation.y = Math.PI;
      southRun.position.set(-L / 2 + 0.06 + southLen / 2, 0, W / 2 - depth / 2 - 0.05);
      grp.add(southRun);
    }
  }

  // =========================================================================
  // 3. RESIZABLE & WALL-SNAPPABLE BEDROOM WARDROBE BUILDER
  // =========================================================================
  _rebuildInteractiveWardrobeList() {
    this.interactiveWardrobeMeshes = [];
    for (const entry of this.roomEntries.values()) {
      if (!entry.wardrobeGroup) continue;
      entry.wardrobeGroup.traverse((obj) => {
        if (obj.isMesh && !obj.userData.isDragOutline && !obj.userData.isContactShadow) {
          this.interactiveWardrobeMeshes.push(obj);
        }
      });
    }
  }

  applyWardrobePlanner(roomId, wardrobeCfg = {}, { showDragOutline = false } = {}) {
    const entry = this.roomEntries.get(roomId);
    if (!entry || !entry.wardrobeGroup) return;

    const grp = entry.wardrobeGroup;
    while (grp.children.length > 0) grp.remove(grp.children[0]);

    const { lenM: L, widM: W, heiM: H, lamMat } = entry;
    const cfg = {
      wall_side: wardrobeCfg.wall_side || "east",
      u: typeof wardrobeCfg.u === "number" ? wardrobeCfg.u : 0.5,
      width_ft: Number(wardrobeCfg.width_ft || 7.0),
      height_ft: Number(wardrobeCfg.height_ft || 8.0),
      depth_ft: Number(wardrobeCfg.depth_ft || 2.0),
      door_style: wardrobeCfg.door_style || "hinged",
    };

    const targetWall =
      Array.from(entry.walls.values()).find((w) => w.side === cfg.wall_side) ||
      Array.from(entry.walls.values()).find((w) => w.side === "east") ||
      entry.walls.values().next().value;
    if (!targetWall) return;

    const maxSpan = Math.max(0.95, targetWall.spanM - 0.24);
    const wM = Math.min(maxSpan, Math.max(0.9, cfg.width_ft * FT_TO_M));
    const hM =
      cfg.door_style === "loft_ceiling"
        ? Math.max(1.85, H - 0.14)
        : Math.min(H - 0.14, Math.max(1.8, cfg.height_ft * FT_TO_M));
    const dM = Math.min(0.8, Math.max(0.45, cfg.depth_ft * FT_TO_M));

    // Clamp cleanly along snapped wall respecting 0.22m doorway buffer
    const rawAlong = (cfg.u - 0.5) * targetWall.spanM;
    const clamped = this.clampOpeningAlongWall(targetWall, rawAlong, wM, 0.22);
    const alongX = clamped.valid ? clamped.x : 0;
    cfg.u = clamped.valid ? clamped.u : 0.5;

    const holder = new THREE.Group();
    const inset = 0.05 + dM / 2;
    if (targetWall.side === "east") {
      holder.position.set(L / 2 - inset, 0, alongX);
      holder.rotation.y = -Math.PI / 2;
    } else if (targetWall.side === "west") {
      holder.position.set(-L / 2 + inset, 0, -alongX);
      holder.rotation.y = Math.PI / 2;
    } else if (targetWall.side === "north") {
      holder.position.set(alongX, 0, -W / 2 + inset);
      holder.rotation.y = 0;
    } else {
      holder.position.set(-alongX, 0, W / 2 - inset);
      holder.rotation.y = Math.PI;
    }
    grp.add(holder);

    // Subtle aged-bronze floor drag outline (shown while dragging to snap against walls)
    const outlineMat = new THREE.MeshBasicMaterial({ color: "#9E7B4F", transparent: true, opacity: 0.8 });
    const dragOutline = new THREE.Group();
    dragOutline.visible = showDragOutline;
    const ow = wM + 0.1;
    const od = dM + 0.1;
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(ow, 0.015, 0.025), outlineMat);
    b1.position.set(0, 0.02, od / 2);
    const b2 = b1.clone();
    b2.position.z = -od / 2;
    const b3 = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.015, od), outlineMat);
    b3.position.set(-ow / 2, 0.02, 0);
    const b4 = b3.clone();
    b4.position.x = ow / 2;
    for (const seg of [b1, b2, b3, b4]) {
      seg.userData = { isDragOutline: true };
      dragOutline.add(seg);
    }
    holder.add(dragOutline);

    // Contact shadow + carcass box
    const shadow = this._makeContactShadow(wM + 0.22, dM + 0.3, 0.45);
    shadow.position.set(0, 0.009, 0.06);
    holder.add(shadow);

    const carcass = new THREE.Mesh(new THREE.BoxGeometry(wM, hM, dM), lamMat);
    carcass.position.set(0, hM / 2, 0);
    carcass.castShadow = true;
    carcass.receiveShadow = true;
    holder.add(carcass);

    const seamMat = new THREE.MeshStandardMaterial({ color: "#272928", roughness: 0.42 });
    const brassMat = new THREE.MeshStandardMaterial({ color: "#B48D57", roughness: 0.26, metalness: 0.82 });
    const frameMat = new THREE.MeshStandardMaterial({ color: "#3D3833", roughness: 0.3, metalness: 0.72 });
    const mirrorMat = new THREE.MeshPhysicalMaterial({
      color: "#DCE3E6",
      roughness: 0.05,
      metalness: 0.92,
      reflectivity: 1.0,
      clearcoat: 1.0,
    });

    const frontZ = dM / 2 + 0.006;

    if (cfg.door_style === "sliding_mirror") {
      const panels = cfg.width_ft >= 7.5 ? 3 : 2;
      const pW = (wM - 0.04) / panels;
      // Top & bottom anodized sliding tracks
      const trackTop = new THREE.Mesh(new THREE.BoxGeometry(wM, 0.036, 0.03), frameMat);
      trackTop.position.set(0, hM - 0.018, frontZ);
      const trackBot = trackTop.clone();
      trackBot.position.y = 0.018;
      holder.add(trackTop, trackBot);

      for (let i = 0; i < panels; i++) {
        const cx = -wM / 2 + 0.02 + (i + 0.5) * pW;
        const zOff = frontZ + (i % 2 === 0 ? 0.004 : 0.016);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(pW - 0.01, hM - 0.06, 0.016), frameMat);
        frame.position.set(cx, hM / 2, zOff);
        const mirror = new THREE.Mesh(new THREE.PlaneGeometry(pW - 0.065, hM - 0.12), mirrorMat);
        mirror.position.set(cx, hM / 2, zOff + 0.01);
        const grip = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.55, 0.018), brassMat);
        grip.position.set(cx + (i % 2 === 0 ? pW * 0.42 : -pW * 0.42), 1.15, zOff + 0.014);
        holder.add(frame, mirror, grip);
      }
    } else {
      // Hinged 2/3/4-Shutter OR Floor-to-Ceiling with Top Loft
      const doors = cfg.width_ft <= 4.5 ? 2 : cfg.width_ft <= 7.2 ? 3 : 4;
      const mainH = cfg.door_style === "loft_ceiling" ? Math.min(2.12, hM - 0.45) : hM;
      const loftH = cfg.door_style === "loft_ceiling" ? Math.max(0.32, hM - mainH) : 0;
      const dW = wM / doors;

      for (let i = 1; i < doors; i++) {
        const sx = -wM / 2 + i * dW;
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.01, hM - 0.04, 0.012), seamMat);
        seam.position.set(sx, hM / 2, frontZ);
        holder.add(seam);
      }

      // Long architectural vertical brass handles
      for (let i = 0; i < doors; i++) {
        const cx = -wM / 2 + (i + 0.5) * dW;
        const sideShift = i % 2 === 0 ? dW * 0.36 : -dW * 0.36;
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.78, 0.024), brassMat);
        handle.position.set(cx + sideShift, Math.min(1.18, mainH * 0.55), frontZ + 0.012);
        holder.add(handle);
      }

      if (loftH > 0.25) {
        // Horizontal reveal separating main shutters from overhead loft storage
        const hSeam = new THREE.Mesh(new THREE.BoxGeometry(wM, 0.022, 0.016), seamMat);
        hSeam.position.set(0, mainH, frontZ + 0.002);
        holder.add(hSeam);
        for (let i = 0; i < doors; i++) {
          const cx = -wM / 2 + (i + 0.5) * dW;
          const loftPull = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.016, 0.022), brassMat);
          loftPull.position.set(cx, mainH + 0.1, frontZ + 0.012);
          holder.add(loftPull);
        }
      }
    }

    holder.traverse((obj) => {
      if (obj.isMesh && !obj.userData.isDragOutline && !obj.userData.isContactShadow) {
        obj.userData = { ...obj.userData, isWardrobe: true, roomId };
      }
    });

    entry.wardrobeState = {
      config: cfg,
      holder,
      dragOutline,
    };
    this._rebuildInteractiveWardrobeList();
  }

  setShowDecor(visible) {
    this.showDecor = Boolean(visible);
    for (const entry of this.roomEntries.values()) {
      entry.decorGroup.visible = this.showDecor;
    }
  }

  _buildIndoorPlant(x, z) {
    const plant = new THREE.Group();
    plant.position.set(x, 0, z);
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.14, 0.38, 20),
      new THREE.MeshStandardMaterial({ color: "#C6B9A6", roughness: 0.78 })
    );
    pot.position.y = 0.19;
    plant.add(pot);

    const stemMat = new THREE.MeshStandardMaterial({ color: "#355138", roughness: 0.75 });
    const leafMat = new THREE.MeshStandardMaterial({ color: "#3F6746", roughness: 0.52, side: THREE.DoubleSide });
    for (const s of [
      { h: 0.85, rx: 0.18, rz: 0.12, ry: 0.2 },
      { h: 1.05, rx: -0.15, rz: 0.2, ry: 1.4 },
      { h: 0.92, rx: 0.2, rz: -0.18, ry: 2.8 },
      { h: 0.72, rx: -0.22, rz: -0.14, ry: 4.1 },
      { h: 1.12, rx: 0.06, rz: 0.08, ry: 5.2 },
    ]) {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, s.h, 6), stemMat);
      stem.position.set(s.rx * 0.35, 0.36 + s.h / 2, s.rz * 0.35);
      stem.rotation.set(s.rz * 0.9, 0, -s.rx * 0.9);
      const leaf = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), leafMat);
      leaf.scale.set(1.0, 1.32, 1);
      leaf.position.set(s.rx * 0.95, 0.38 + s.h * 0.92, s.rz * 0.95);
      leaf.rotation.set(-0.65 + s.rz, s.ry, s.rx);
      plant.add(stem, leaf);
    }
    return plant;
  }

  _buildRoomDecor(decorGroup, roomCode, L, W, H, accentGlowMeshes) {
    const brassMat = new THREE.MeshStandardMaterial({ color: "#A48052", roughness: 0.3, metalness: 0.75 });
    const blackMat = new THREE.MeshStandardMaterial({ color: "#222423", roughness: 0.35, metalness: 0.65 });

    if (roomCode === "HALL") {
      const consoleW = Math.min(2.5, L * 0.56);
      const tvW = Math.min(1.4, consoleW * 0.6);
      const tvScreen = new THREE.Mesh(
        new THREE.BoxGeometry(tvW, 0.78, 0.025),
        new THREE.MeshStandardMaterial({ color: "#15171A", roughness: 0.14, metalness: 0.35 })
      );
      tvScreen.position.set(0, 1.44, -W / 2 + 0.11);
      decorGroup.add(tvScreen);

      const tvBackGlowMat = new THREE.MeshBasicMaterial({ color: "#FFD494", transparent: true, opacity: 0.22 });
      const tvGlow = new THREE.Mesh(new THREE.PlaneGeometry(tvW + 0.14, 0.88), tvBackGlowMat);
      tvGlow.position.set(0, 1.44, -W / 2 + 0.095);
      decorGroup.add(tvGlow);
      accentGlowMeshes.push({ mat: tvBackGlowMat, dayOpacity: 0.18, eveningOpacity: 0.85 });

      const vase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.075, 0.22, 16),
        new THREE.MeshStandardMaterial({ color: "#E9E2D4", roughness: 0.6 })
      );
      vase.position.set(consoleW * 0.38, 0.72, -W / 2 + 0.26);
      decorGroup.add(vase);

      decorGroup.add(this._buildIndoorPlant(-L / 2 + 0.42, -W / 2 + 0.45));

      const lampX = L / 2 - 0.46;
      const lampZ = -W / 2 + 0.48;
      const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.04, 20), blackMat);
      lampBase.position.set(lampX, 0.02, lampZ);
      const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.55, 10), brassMat);
      lampPole.position.set(lampX, 0.79, lampZ);
      const shadeMat = new THREE.MeshStandardMaterial({
        color: "#F7F1E4",
        emissive: new THREE.Color("#FFCC7A"),
        emissiveIntensity: 0.25,
        roughness: 0.85,
        side: THREE.DoubleSide,
      });
      const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.21, 0.28, 22, 1, true), shadeMat);
      lampShade.position.set(lampX, 1.58, lampZ);
      decorGroup.add(lampBase, lampPole, lampShade);
      accentGlowMeshes.push({ emissiveMat: shadeMat, dayIntensity: 0.22, eveningIntensity: 1.25 });
      // Bug Fix 0: Removed stray overlapping window/curtain on Hall's West Kitchen doorway wall!
      // Custom windows & doors can now be placed cleanly on any wall with a 0.3m door-clearance guard.
    } else if (roomCode === "MASTER_BEDROOM") {
      const bedX = -0.28;
      const bedZ = W / 2 - 1.1;
      const bedBase = new THREE.Mesh(
        new THREE.BoxGeometry(1.74, 0.26, 2.02),
        new THREE.MeshStandardMaterial({ color: "#CFC6B8", roughness: 0.85 })
      );
      bedBase.position.set(bedX, 0.16, bedZ);
      const mattress = new THREE.Mesh(
        new THREE.BoxGeometry(1.66, 0.2, 1.94),
        new THREE.MeshStandardMaterial({ color: "#F6F3EC", roughness: 0.9 })
      );
      mattress.position.set(bedX, 0.38, bedZ);
      const duvet = new THREE.Mesh(
        new THREE.BoxGeometry(1.72, 0.23, 1.38),
        new THREE.MeshStandardMaterial({ color: "#C6CBBF", roughness: 0.92 })
      );
      duvet.position.set(bedX, 0.4, bedZ - 0.28);
      const runner = new THREE.Mesh(
        new THREE.BoxGeometry(1.74, 0.24, 0.36),
        new THREE.MeshStandardMaterial({ color: "#9E7B4F", roughness: 0.88 })
      );
      runner.position.set(bedX, 0.405, bedZ - 0.72);
      const bedShadow = this._makeContactShadow(2.05, 2.3, 0.48);
      bedShadow.position.set(bedX, 0.009, bedZ);
      [bedBase, mattress, duvet, runner].forEach((m) => {
        m.castShadow = true;
        m.receiveShadow = true;
      });
      decorGroup.add(bedShadow, bedBase, mattress, duvet, runner);

      const pillowWhite = new THREE.MeshStandardMaterial({ color: "#FAF8F4", roughness: 0.9 });
      const pillowAccent = new THREE.MeshStandardMaterial({ color: "#9E7B4F", roughness: 0.88 });
      for (const px of [-0.42, 0.42]) {
        const backP = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.24, 0.18), pillowWhite);
        backP.position.set(bedX + px, 0.56, W / 2 - 0.26);
        backP.rotation.x = 0.2;
        const frontP = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.14), pillowAccent);
        frontP.position.set(bedX + px * 0.88, 0.55, W / 2 - 0.42);
        frontP.rotation.x = 0.15;
        decorGroup.add(backP, frontP);
      }

      const tableMat = new THREE.MeshStandardMaterial({ color: "#6E4F35", roughness: 0.48 });
      const lampShadeMat = new THREE.MeshStandardMaterial({
        color: "#FFF7E8",
        emissive: new THREE.Color("#FFCC7A"),
        emissiveIntensity: 0.3,
        roughness: 0.8,
      });
      accentGlowMeshes.push({ emissiveMat: lampShadeMat, dayIntensity: 0.25, eveningIntensity: 1.3 });
      for (const side of [-1, 1]) {
        const nx = bedX + side * 1.15;
        if (Math.abs(nx) < L / 2 - 0.25) {
          const ns = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.38), tableMat);
          ns.position.set(nx, 0.23, W / 2 - 0.25);
          const globe = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 14), lampShadeMat);
          globe.position.set(nx, 0.58, W / 2 - 0.25);
          decorGroup.add(ns, globe);
        }
      }
    } else if (roomCode === "KITCHEN") {
      // Modular kitchen backsplash, sink, hob, chimney & under-cabinet LED are built dynamically
      // by `applyKitchenPlanner(...)` so Straight / Parallel / L-Shaped layouts stay 100% aligned.
    } else if (roomCode === "WASHROOM") {
      const vanX = -L * 0.16;
      const mirrorHaloMat = new THREE.MeshBasicMaterial({ color: "#FFE7B8", transparent: true, opacity: 0.72 });
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.94), mirrorHaloMat);
      halo.position.set(vanX, 1.54, -W / 2 + 0.052);
      accentGlowMeshes.push({ mat: mirrorHaloMat, dayOpacity: 0.55, eveningOpacity: 1.0 });
      const mirror = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.84, 0.02),
        new THREE.MeshStandardMaterial({ color: "#E0E6E9", roughness: 0.06, metalness: 0.88 })
      );
      mirror.position.set(vanX, 1.54, -W / 2 + 0.068);
      const basin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.19, 0.15, 0.13, 20),
        new THREE.MeshStandardMaterial({ color: "#FAF8F4", roughness: 0.18 })
      );
      basin.position.set(vanX, 0.96, -W / 2 + 0.28);
      const faucet = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.2, 10), blackMat);
      faucet.position.set(vanX, 0.99, -W / 2 + 0.14);

      const glassX = L * 0.2;
      const glassPane = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 2.05, W * 0.58),
        new THREE.MeshStandardMaterial({ color: "#DCE8EC", roughness: 0.08, transparent: true, opacity: 0.32 })
      );
      glassPane.position.set(glassX, 1.025, -W * 0.18);
      const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, W * 0.58), blackMat);
      frameTop.position.set(glassX, 2.05, -W * 0.18);
      const frameEdge = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.05, 0.035), blackMat);
      frameEdge.position.set(glassX, 1.025, -W * 0.18 + (W * 0.58) / 2);

      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.52, 10), blackMat);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(-L / 2 + 0.1, 1.12, 0.15);
      const towel = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.44, 0.34),
        new THREE.MeshStandardMaterial({ color: "#DFD7C8", roughness: 0.92 })
      );
      towel.position.set(-L / 2 + 0.11, 0.95, 0.15);
      decorGroup.add(halo, mirror, basin, faucet, glassPane, frameTop, frameEdge, rail, towel);
    } else if (roomCode === "MAIN_DOOR") {
      const fMirror = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 0.9, 0.54),
        new THREE.MeshStandardMaterial({ color: "#DFE6E8", roughness: 0.08, metalness: 0.85 })
      );
      fMirror.position.set(L / 2 - 0.06, 1.56, 0.05);
      const mat = new THREE.Mesh(
        new THREE.PlaneGeometry(0.85, 0.48),
        new THREE.MeshStandardMaterial({
          map: this._getSurfaceTexture({ hex: "#A79781", accent: "#7E6F5C", pattern: "rug" }, 2, 2),
          roughness: 0.96,
        })
      );
      mat.rotation.x = -Math.PI / 2;
      mat.position.set(0, 0.015, W / 2 - 0.42);
      decorGroup.add(fMirror, mat);
    }
  }

  _populatePopCeiling(popGroup, L, W, H, popMeta = {}) {
    while (popGroup.children.length > 0) popGroup.remove(popGroup.children[0]);

    const hex = popMeta.hex || "#F6F3EC";
    const accent = popMeta.accent || "#E2DACB";
    const pattern = popMeta.pattern || "cove_pop";
    const plasterMat = this._createCeilingPBRMaterial("plaster", hex, accent, L, W);

    const topSlab = new THREE.Mesh(new THREE.PlaneGeometry(L, W), plasterMat);
    topSlab.rotation.x = Math.PI / 2;
    topSlab.position.y = H;
    popGroup.add(topSlab);

    const borderW = Math.min(0.46, Math.min(L, W) * 0.19);

    if (pattern === "plain_pop") {
      const insetPanel = new THREE.Mesh(new THREE.BoxGeometry(L - 0.16, 0.06, W - 0.16), plasterMat);
      insetPanel.position.set(0, H - 0.03, 0);
      const gapStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(L, W),
        new THREE.MeshStandardMaterial({ color: "#44403B", roughness: 0.9 })
      );
      gapStrip.rotation.x = Math.PI / 2;
      gapStrip.position.y = H - 0.002;
      popGroup.add(gapStrip, insetPanel);
    } else if (pattern === "cove_pop") {
      const step1H = 0.14;
      const step2H = 0.09;
      const trayMat = this._createCeilingPBRMaterial("plaster", "#F4EFE6", "#DFD6C5", L, W);
      const addPerimeterTray = (bw, yCenter, h, mat) => {
        const n = new THREE.Mesh(new THREE.BoxGeometry(L, h, bw), mat);
        n.position.set(0, yCenter, -W / 2 + bw / 2);
        const s = n.clone();
        s.position.z = W / 2 - bw / 2;
        const wM = new THREE.Mesh(new THREE.BoxGeometry(bw, h, Math.max(0.2, W - bw * 2)), mat);
        wM.position.set(-L / 2 + bw / 2, yCenter, 0);
        const eM = wM.clone();
        eM.position.x = L / 2 - bw / 2;
        popGroup.add(n, s, wM, eM);
      };
      addPerimeterTray(borderW, H - step1H / 2, step1H, trayMat);
      addPerimeterTray(borderW * 1.38, H - step2H / 2, step2H, plasterMat);

      const ledMat = new THREE.MeshBasicMaterial({ color: "#FFD584" });
      const gN = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.35, L - borderW * 2), 0.025, 0.03), ledMat);
      gN.position.set(0, H - step1H + 0.02, -W / 2 + borderW);
      const gS = gN.clone();
      gS.position.z = W / 2 - borderW;
      const gW = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, Math.max(0.35, W - borderW * 2)), ledMat);
      gW.position.set(-L / 2 + borderW, H - step1H + 0.02, 0);
      const gE = gW.clone();
      gE.position.x = L / 2 - borderW;
      popGroup.add(gN, gS, gW, gE);
    } else if (pattern === "wood_rafter") {
      const backing = new THREE.Mesh(
        new THREE.BoxGeometry(L * 0.84, 0.04, W * 0.82),
        new THREE.MeshStandardMaterial({ color: "#34322E", roughness: 0.92 })
      );
      backing.position.set(0, H - 0.02, 0);
      popGroup.add(backing);
      const woodMat = this._createCeilingPBRMaterial("wood", "#A77449", "#8E5C35", L, W);
      const slatCount = Math.max(6, Math.round(L * 2.4));
      for (let i = 0; i < slatCount; i++) {
        const norm = slatCount > 1 ? i / (slatCount - 1) - 0.5 : 0;
        const baffle = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.13, W * 0.8), woodMat);
        baffle.position.set(norm * L * 0.78, H - 0.08, 0);
        popGroup.add(baffle);
      }
    } else if (pattern === "coffered_pop") {
      const concreteMat = this._createCeilingPBRMaterial("concrete", "#CCC7BE", "#B4AEA3", L, W);
      const slab = new THREE.Mesh(new THREE.PlaneGeometry(L, W), concreteMat);
      slab.rotation.x = Math.PI / 2;
      slab.position.y = H - 0.005;
      popGroup.add(slab);
      for (const f of [-0.36, 0, 0.36]) {
        const bx = new THREE.Mesh(new THREE.BoxGeometry(L, 0.16, 0.18), concreteMat);
        bx.position.set(0, H - 0.08, f * W);
        const bz = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, W), concreteMat);
        bz.position.set(f * L, H - 0.08, 0);
        popGroup.add(bx, bz);
      }
    } else if (pattern === "profile_pop") {
      const rx = (L * 0.74) / 2;
      const rz = (W * 0.72) / 2;
      const r = Math.min(rx, rz) * 0.42;
      const shape = new THREE.Shape();
      shape.moveTo(-rx + r, -rz);
      shape.lineTo(rx - r, -rz);
      shape.quadraticCurveTo(rx, -rz, rx, -rz + r);
      shape.lineTo(rx, rz - r);
      shape.quadraticCurveTo(rx, rz, rx - r, rz);
      shape.lineTo(-rx + r, rz);
      shape.quadraticCurveTo(-rx, rz, -rx, rz - r);
      shape.lineTo(-rx, -rz + r);
      shape.quadraticCurveTo(-rx, -rz, -rx + r, -rz);

      const cloudMesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(shape, { depth: 0.11, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3 }),
        plasterMat
      );
      cloudMesh.rotation.x = Math.PI / 2;
      cloudMesh.position.set(0, H - 0.05, 0);

      const haloMesh = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        new THREE.MeshBasicMaterial({ color: "#FFDA99", transparent: true, opacity: 0.78, side: THREE.DoubleSide })
      );
      haloMesh.rotation.x = Math.PI / 2;
      haloMesh.scale.set(1.06, 1.06, 1);
      haloMesh.position.set(0, H - 0.025, 0);
      popGroup.add(cloudMesh, haloMesh);
    } else {
      const cornMat = this._createCeilingPBRMaterial("plaster", "#F6F2EA", "#DFD6C7", L, W);
      const addBorder = (bw, dropY, h) => {
        const n = new THREE.Mesh(new THREE.BoxGeometry(L, h, bw), cornMat);
        n.position.set(0, dropY, -W / 2 + bw / 2);
        const s = n.clone();
        s.position.z = W / 2 - bw / 2;
        const wM = new THREE.Mesh(new THREE.BoxGeometry(bw, h, Math.max(0.2, W - bw * 2)), cornMat);
        wM.position.set(-L / 2 + bw / 2, dropY, 0);
        const eM = wM.clone();
        eM.position.x = L / 2 - bw / 2;
        popGroup.add(n, s, wM, eM);
      };
      addBorder(0.26, H - 0.04, 0.08);
      addBorder(0.14, H - 0.1, 0.06);

      const medOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.58, 0.04, 32), cornMat);
      medOuter.position.set(0, H - 0.02, 0);
      const medRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.026, 10, 32), cornMat);
      medRing.rotation.x = Math.PI / 2;
      medRing.position.set(0, H - 0.042, 0);
      const medInner = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.05, 24), cornMat);
      medInner.position.set(0, H - 0.03, 0);
      popGroup.add(medOuter, medRing, medInner);
    }
  }

  setChandelierPreset(chandelierId) {
    this.activeChandelierId = chandelierId;
    for (const entry of this.roomEntries.values()) {
      this._buildChandelier(entry, chandelierId, this.activeLightingMode);
    }
  }

  _buildChandelier(entry, chandelierId, modeId) {
    const { chandelierGroup, heiM: H, room } = entry;
    while (chandelierGroup.children.length > 0) chandelierGroup.remove(chandelierGroup.children[0]);
    if (room.room_code === "WASHROOM") return;

    const scale = room.room_code === "HALL" ? 1.0 : room.room_code === "MASTER_BEDROOM" ? 0.78 : 0.55;
    const glowIntensity = modeId === "pendant" || modeId === "evening" ? 1.5 : 0.65;
    const brassMat = new THREE.MeshStandardMaterial({ color: "#BC955C", roughness: 0.24, metalness: 0.85 });
    const darkCordMat = new THREE.MeshStandardMaterial({ color: "#222423", roughness: 0.4, metalness: 0.6 });
    const bulbGlowMat = new THREE.MeshStandardMaterial({
      color: "#FFF6E3",
      emissive: new THREE.Color("#FFD17A"),
      emissiveIntensity: glowIntensity,
      roughness: 0.18,
    });

    const fixture = new THREE.Group();
    fixture.position.set(0, H, 0);
    fixture.scale.setScalar(scale);
    chandelierGroup.add(fixture);

    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 20), brassMat);
    canopy.position.y = -0.015;
    fixture.add(canopy);

    if (chandelierId === "modern_ring") {
      for (const rg of [
        { r: 0.52, y: -0.44, tiltX: 0.08, tiltZ: -0.06 },
        { r: 0.36, y: -0.62, tiltX: -0.1, tiltZ: 0.08 },
        { r: 0.2, y: -0.78, tiltX: 0.05, tiltZ: 0.04 },
      ]) {
        const ringG = new THREE.Group();
        ringG.position.y = rg.y;
        ringG.rotation.set(rg.tiltX, 0, rg.tiltZ);
        const outer = new THREE.Mesh(new THREE.TorusGeometry(rg.r, 0.018, 12, 42), brassMat);
        outer.rotation.x = Math.PI / 2;
        const led = new THREE.Mesh(new THREE.TorusGeometry(rg.r - 0.012, 0.01, 10, 42), bulbGlowMat);
        led.rotation.x = Math.PI / 2;
        ringG.add(outer, led);
        fixture.add(ringG);
        for (let c = 0; c < 3; c++) {
          const ang = (c / 3) * Math.PI * 2;
          const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, Math.abs(rg.y), 6), darkCordMat);
          wire.position.set(Math.cos(ang) * rg.r * 0.85, rg.y / 2, Math.sin(ang) * rg.r * 0.85);
          fixture.add(wire);
        }
      }
    } else if (chandelierId === "cluster_glass") {
      const amberMat = new THREE.MeshStandardMaterial({
        color: "#F7DFB9",
        emissive: new THREE.Color("#FFC46B"),
        emissiveIntensity: glowIntensity,
        roughness: 0.16,
        transparent: true,
        opacity: 0.9,
      });
      for (const gl of [
        { x: 0, z: 0, drop: 0.78, r: 0.11 },
        { x: 0.24, z: 0.14, drop: 0.56, r: 0.095 },
        { x: -0.22, z: 0.18, drop: 0.66, r: 0.1 },
        { x: 0.18, z: -0.22, drop: 0.62, r: 0.09 },
        { x: -0.24, z: -0.16, drop: 0.48, r: 0.085 },
        { x: 0.04, z: 0.28, drop: 0.44, r: 0.08 },
      ]) {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, gl.drop, 6), darkCordMat);
        cord.position.set(gl.x, -gl.drop / 2, gl.z);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.04, 10), brassMat);
        cap.position.set(gl.x, -gl.drop + 0.08, gl.z);
        const sphere = new THREE.Mesh(new THREE.SphereGeometry(gl.r, 16, 14), amberMat);
        sphere.position.set(gl.x, -gl.drop, gl.z);
        fixture.add(cord, cap, sphere);
      }
    } else if (chandelierId === "linear_bar") {
      const barLen = 1.28;
      const drop = 0.58;
      for (const rx of [-barLen * 0.34, barLen * 0.34]) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, drop, 8), brassMat);
        rod.position.set(rx, -drop / 2, 0);
        fixture.add(rod);
      }
      const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, barLen, 16), brassMat);
      housing.rotation.z = Math.PI / 2;
      housing.position.set(0, -drop, 0);
      const diffuser = new THREE.Mesh(new THREE.BoxGeometry(barLen - 0.08, 0.016, 0.028), bulbGlowMat);
      diffuser.position.set(0, -drop - 0.022, 0);
      fixture.add(housing, diffuser);
    } else {
      const crystalMat = new THREE.MeshStandardMaterial({
        color: "#F9F7F2",
        emissive: new THREE.Color("#FFE4B2"),
        emissiveIntensity: glowIntensity * 0.7,
        roughness: 0.08,
        metalness: 0.25,
        transparent: true,
        opacity: 0.82,
      });
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.56, 10), brassMat);
      stem.position.y = -0.28;
      fixture.add(stem);
      for (const t of [
        { r: 0.44, y: -0.46, prisms: 16, ph: 0.14 },
        { r: 0.26, y: -0.62, prisms: 10, ph: 0.12 },
      ]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(t.r, 0.014, 10, 36), brassMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = t.y;
        fixture.add(ring);
        for (let i = 0; i < t.prisms; i++) {
          const ang = (i / t.prisms) * Math.PI * 2;
          const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), crystalMat);
          prism.scale.set(0.65, t.ph / 0.05, 0.65);
          prism.position.set(Math.cos(ang) * t.r, t.y - t.ph * 0.45, Math.sin(ang) * t.r);
          fixture.add(prism);
          if (i % 3 === 0) {
            const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), bulbGlowMat);
            bulb.position.set(Math.cos(ang) * (t.r - 0.04), t.y + 0.045, Math.sin(ang) * (t.r - 0.04));
            fixture.add(bulb);
          }
        }
      }
    }
  }

  /**
   * Real-Time Architectural Lighting Moods:
   *  - `morning`      : Crisp morning daylight streaming through windows (5500K sun)
   *  - `golden`       : Warm slanted late-afternoon golden-hour shafts (3800K sun)
   *  - `evening_mood` : Cozy 3000K night interior (cove LEDs + chandelier + wall sconces)
   */
  setLightingMood(moodId) {
    this.activeLightingMood = moodId || "morning";
    if (this.activeLightingMood === "evening_mood") {
      this.sunLight.position.set(4, 9, 5);
      this.sunLight.color.set("#8CA8D4");
      this.sunLight.intensity = 0.12;
      this.fillSunLight.intensity = 0.05;
      this.setLightingMode("evening");
    } else if (this.activeLightingMood === "golden") {
      this.scene.background.set("#E9D9C3");
      this.scene.fog.color.set("#E9D9C3");
      this.hemiLight.color.set("#FFE8C6");
      this.hemiLight.groundColor.set("#BEA789");
      this.hemiLight.intensity = 0.78;
      this.sunLight.position.set(-10, 6.2, 8.5);
      this.sunLight.color.set("#FFC982");
      this.sunLight.intensity = 1.38;
      this.fillSunLight.color.set("#FFD6A3");
      this.fillSunLight.intensity = 0.36;
      this.renderer.toneMappingExposure = 1.07;
      const mode = this.activeLightingMode === "evening" ? "cove" : this.activeLightingMode;
      this.activeLightingMode = mode;
      for (const entry of this.roomEntries.values()) {
        this._buildChandelier(entry, this.activeChandelierId, mode);
        this._rebuildRoomLighting(entry, mode);
      }
    } else {
      // Morning Daylight
      this.scene.background.set("#EAE6DE");
      this.scene.fog.color.set("#EAE6DE");
      this.hemiLight.color.set("#F2F7FF");
      this.hemiLight.groundColor.set("#D6CEC0");
      this.hemiLight.intensity = 0.96;
      this.sunLight.position.set(8, 12.5, 7);
      this.sunLight.color.set("#FFFDF7");
      this.sunLight.intensity = 1.15;
      this.fillSunLight.color.set("#EEF5FF");
      this.fillSunLight.intensity = 0.32;
      this.renderer.toneMappingExposure = 1.09;
      const mode = this.activeLightingMode === "evening" ? "cove" : this.activeLightingMode;
      this.activeLightingMode = mode;
      for (const entry of this.roomEntries.values()) {
        this._buildChandelier(entry, this.activeChandelierId, mode);
        this._rebuildRoomLighting(entry, mode);
      }
    }
    this._syncWindowDaylightGlow();
  }

  setLightingMode(modeId) {
    this.activeLightingMode = modeId;
    if (modeId === "evening") {
      this.activeLightingMood = "evening_mood";
      this.scene.background.set("#22211F");
      this.scene.fog.color.set("#22211F");
      this.hemiLight.intensity = 0.26;
      this.hemiLight.color.set("#D9B68C");
      this.sunLight.intensity = 0.12;
      this.fillSunLight.intensity = 0.05;
      this.renderer.toneMappingExposure = 1.04;
    } else if (modeId === "spotlights") {
      this.scene.background.set("#ECEAE5");
      this.scene.fog.color.set("#ECEAE5");
      this.hemiLight.intensity = 0.88;
      this.hemiLight.color.set("#F7FAFF");
      this.sunLight.intensity = 0.92;
      this.fillSunLight.intensity = 0.28;
      this.renderer.toneMappingExposure = 1.07;
    } else if (modeId === "pendant") {
      this.scene.background.set("#E5DFD3");
      this.scene.fog.color.set("#E5DFD3");
      this.hemiLight.intensity = 0.8;
      this.hemiLight.color.set("#FFF5E4");
      this.sunLight.intensity = 0.78;
      this.fillSunLight.intensity = 0.25;
      this.renderer.toneMappingExposure = 1.08;
    } else {
      this.scene.background.set("#EAE4D8");
      this.scene.fog.color.set("#EAE4D8");
      this.hemiLight.intensity = 0.96;
      this.hemiLight.color.set("#F5F8FF");
      this.sunLight.intensity = 1.08;
      this.fillSunLight.intensity = 0.32;
      this.renderer.toneMappingExposure = 1.08;
    }

    for (const entry of this.roomEntries.values()) {
      this._buildChandelier(entry, this.activeChandelierId, modeId);
      this._rebuildRoomLighting(entry, modeId);
    }
    this._syncWindowDaylightGlow();
  }

  _rebuildRoomLighting(entry, modeId) {
    const { lightingGroup, lenM: L, widM: W, heiM: H, accentGlowMeshes } = entry;
    while (lightingGroup.children.length > 0) lightingGroup.remove(lightingGroup.children[0]);

    const isEvening = modeId === "evening";
    for (const glow of accentGlowMeshes) {
      if (glow.mat) glow.mat.opacity = isEvening ? glow.eveningOpacity : glow.dayOpacity;
      if (glow.emissiveMat) {
        glow.emissiveMat.emissiveIntensity = isEvening ? glow.eveningIntensity : glow.dayIntensity;
      }
    }

    if (modeId === "cove") {
      const coveLight = new THREE.PointLight(0xffdfb0, 1.4, Math.max(L, W) * 2.2, 1.5);
      coveLight.position.set(0, H - 0.32, 0);
      lightingGroup.add(coveLight);
    } else if (modeId === "spotlights") {
      const bezelMat = new THREE.MeshStandardMaterial({ color: "#2D312E", roughness: 0.4 });
      const bulbMat = new THREE.MeshBasicMaterial({ color: "#F6FAFF" });
      for (const [sx, sz] of [
        [-L * 0.26, -W * 0.26],
        [L * 0.26, -W * 0.26],
        [-L * 0.26, W * 0.26],
        [L * 0.26, W * 0.26],
      ]) {
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 14), bezelMat);
        bezel.position.set(sx, H - 0.02, sz);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.04, 14), bulbMat);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(sx, H - 0.032, sz);
        lightingGroup.add(bezel, lens);
      }
      const spot = new THREE.SpotLight(0xf6faff, 3.1, H * 2.8, Math.PI * 0.44, 0.55, 1.4);
      spot.position.set(0, H - 0.08, 0);
      const target = new THREE.Object3D();
      target.position.set(0, 0, 0);
      lightingGroup.add(target);
      spot.target = target;
      lightingGroup.add(spot);
      const fill = new THREE.PointLight(0xf2f7ff, 0.72, Math.max(L, W) * 1.9, 1.7);
      fill.position.set(0, H - 0.4, 0);
      lightingGroup.add(fill);
    } else if (modeId === "pendant") {
      const pendantLight = new THREE.PointLight(0xffd796, 2.05, Math.max(L, W) * 2.4, 1.35);
      pendantLight.position.set(0, H - 0.72, 0);
      lightingGroup.add(pendantLight);
    } else if (modeId === "evening") {
      const sconceMat = new THREE.MeshStandardMaterial({
        color: "#FFE0A3",
        emissive: new THREE.Color("#FFB85C"),
        emissiveIntensity: 1.5,
      });
      const sconceHousing = new THREE.MeshStandardMaterial({ color: "#9E7B4F", roughness: 0.3, metalness: 0.78 });
      for (const sx of [-L * 0.28, L * 0.28]) {
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.24, 12), sconceHousing);
        body.position.set(sx, 1.72, -W / 2 + 0.09);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), sconceMat);
        bulb.position.set(sx, 1.85, -W / 2 + 0.09);
        lightingGroup.add(body, bulb);
      }
      const moodLight = new THREE.PointLight(0xffbe6b, 1.2, Math.max(L, W) * 2.1, 1.6);
      moodLight.position.set(0, H - 0.8, 0);
      lightingGroup.add(moodLight);
    }
  }

  applySlotSwap(roomId, slotCategory, materialMeta = {}) {
    const entry = this.roomEntries.get(roomId);
    if (!entry) return;
    if (slotCategory === "WALL") {
      this.applyRoomAllWallsMaterial(roomId, materialMeta);
    } else if (slotCategory === "POP_CEILING") {
      entry.popMeta = materialMeta;
      this._populatePopCeiling(entry.popGroup, entry.lenM, entry.widM, entry.heiM, materialMeta);
      this._buildChandelier(entry, this.activeChandelierId, this.activeLightingMode);
      this._rebuildRoomLighting(entry, this.activeLightingMode);
    } else if (slotCategory === "LAMINATE") {
      entry.lamMat.map = this._getSurfaceTexture(materialMeta, 1, 1);
      entry.lamMat.roughness = materialMeta.roughness ?? 0.5;
      entry.lamMat.metalness = materialMeta.metalness ?? 0.05;
      entry.lamMat.needsUpdate = true;
    }
  }

  focusRoom(roomId, instant = false) {
    const prevEntry = this.roomEntries.get(this.activeRoomId);
    const entry = this.roomEntries.get(roomId);
    if (!entry) return;

    if (
      prevEntry &&
      ((prevEntry.room.room_code === "MAIN_DOOR" && entry.room.room_code === "HALL") ||
        (prevEntry.room.room_code === "HALL" && entry.room.room_code === "MAIN_DOOR"))
    ) {
      this.toggleMainDoor(true);
    }

    this.activeRoomId = roomId;
    this.isLookingAtCeiling = false;
    if (this.onCeilingViewChange) this.onCeilingViewChange(false);

    const pose = this._getRoomCameraPose(entry);
    this.targetCameraPos.copy(pose.pos);
    this.targetYaw = pose.yaw;
    this.targetPitch = pose.pitch;

    if (instant) {
      this.cameraPos.copy(pose.pos);
      this.yaw = pose.yaw;
      this.pitch = pose.pitch;
    }

    for (const [id, item] of this.roomEntries.entries()) {
      const isAct = id === roomId;
      item.markerRing.material.color.set(isAct ? "#9E7B4F" : "#2D312E");
      item.roomGroup.remove(item.labelSprite);
      item.labelSprite = this._makeMarkerLabelSprite(item.room.display_name, isAct);
      item.labelSprite.position.set(0, 0.38, item.markerZ);
      item.roomGroup.add(item.labelSprite);
    }
  }

  _animate() {
    requestAnimationFrame(() => this._animate());

    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    // Smooth WASD / Arrow keyboard walking at eye height (paused while dragging any 3D element)
    if (
      !this.draggingDecor &&
      !this.draggingFloorFurniture &&
      !this.draggingOpening &&
      !this.draggingWardrobe &&
      this.keysPressed.size > 0
    ) {
      let forwardInput = 0;
      let strafeInput = 0;
      if (this.keysPressed.has("w") || this.keysPressed.has("arrowup")) forwardInput += 1;
      if (this.keysPressed.has("s") || this.keysPressed.has("arrowdown")) forwardInput -= 1;
      if (this.keysPressed.has("d") || this.keysPressed.has("arrowright")) strafeInput += 1;
      if (this.keysPressed.has("a") || this.keysPressed.has("arrowleft")) strafeInput -= 1;

      if (forwardInput !== 0 || strafeInput !== 0) {
        const len = Math.hypot(forwardInput, strafeInput);
        const fNorm = forwardInput / len;
        const sNorm = strafeInput / len;
        const speed = 2.45 * dt;

        const fwdX = Math.sin(this.yaw);
        const fwdZ = -Math.cos(this.yaw);
        const rightX = Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);

        this.targetCameraPos.x += (fwdX * fNorm + rightX * sNorm) * speed;
        this.targetCameraPos.z += (fwdZ * fNorm + rightZ * sNorm) * speed;
        this._clampToFlatBounds(this.targetCameraPos);
      }
    }

    this.cameraPos.lerp(this.targetCameraPos, 0.11);
    this.camera.position.copy(this.cameraPos);

    if (!this.isDragging) {
      // Shortest-angle yaw lerp so alignment presets never spin the long way around
      let dYaw = this.targetYaw - this.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.yaw += dYaw * 0.1;
      this.pitch += (this.targetPitch - this.pitch) * 0.1;
    }

    const lookX = this.cameraPos.x + Math.sin(this.yaw) * Math.cos(this.pitch);
    const lookY = this.cameraPos.y + Math.sin(this.pitch);
    const lookZ = this.cameraPos.z - Math.cos(this.yaw) * Math.cos(this.pitch);
    this.camera.lookAt(lookX, lookY, lookZ);

    if (this.doorPivot) {
      this.doorAngle += (this.doorTargetAngle - this.doorAngle) * 0.1;
      this.doorPivot.rotation.y = this.doorAngle;
    }

    // Subtle floor step ripple fade when clicking floor to glide
    if (this.floorStepRing && this.floorStepAlpha > 0) {
      this.floorStepAlpha = Math.max(0, this.floorStepAlpha - dt * 1.6);
      this.floorStepRing.material.opacity = this.floorStepAlpha;
      const sc = 0.75 + (1 - this.floorStepAlpha) * 0.7;
      this.floorStepRing.scale.set(sc, sc, 1);
      if (this.floorStepAlpha <= 0.01) this.floorStepRing.visible = false;
    }

    // Subtle matte aged-bronze pulse on selected wall highlight outline
    const wallPulse = 0.52 + Math.sin(elapsed * 3.0) * 0.24;
    for (const entry of this.roomEntries.values()) {
      entry.markerRing.scale.set(1 + Math.sin(elapsed * 2.5) * 0.05, 1 + Math.sin(elapsed * 2.5) * 0.05, 1);
      for (const wall of entry.walls.values()) {
        if (wall.highlightMesh.visible) {
          wall.highlightMat.opacity = wallPulse;
        }
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
