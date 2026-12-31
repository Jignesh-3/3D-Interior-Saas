/**
 * InteriorSaaS Frontend API Client
 *
 * Uses relative `/api/...` URLs when served directly by FastAPI at `/`,
 * or an optional `window.INTERIOR_SAAS_API_BASE` override.
 */

const API_BASE = (window.INTERIOR_SAAS_API_BASE || "").replace(/\/$/, "");
const DEFAULT_STUDIO_ID = "1";

export class APIError extends Error {
  constructor(status, message, detail = null) {
    super(message);
    this.name = "APIError";
    this.status = status;
    this.detail = detail;
  }
}

async function request(path, options = {}) {
  const studioId = options.studioId || DEFAULT_STUDIO_ID;
  const headers = {
    "X-Studio-Id": String(studioId),
    ...(options.headers || {}),
  };

  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
  });

  if (response.status === 204) {
    return null;
  }

  let data = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    data = await response.json();
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    const detail = data && typeof data === "object" ? data.detail : data;
    const message =
      typeof detail === "string"
        ? detail
        : detail && typeof detail === "object" && detail.message
          ? detail.message
          : `Request failed with HTTP ${response.status}`;
    throw new APIError(response.status, message, detail);
  }

  return data;
}

export const api = {
  getStudio() {
    return request("/api/studios/current");
  },

  getRateCard() {
    return request("/api/rate-card");
  },

  listProjects() {
    return request("/api/projects");
  },

  createManualProject(payload) {
    return request("/api/projects/manual", {
      method: "POST",
      json: payload,
    });
  },

  updateRoomFurniture(roomId, payload) {
    return request(`/api/rooms/${roomId}/furniture`, {
      method: "PATCH",
      json: payload,
    });
  },

  updateRoomPlanner(roomId, payload) {
    return request(`/api/rooms/${roomId}/planner`, {
      method: "PATCH",
      json: payload,
    });
  },

  getVersion(versionId) {
    return request(`/api/versions/${versionId}`);
  },

  getHud(versionId) {
    return request(`/api/versions/${versionId}/hud`);
  },

  swapOption(versionId, slotOptionId) {
    return request(`/api/versions/${versionId}/swap`, {
      method: "POST",
      json: { slot_option_id: slotOptionId },
    });
  },

  updateRoomDimensions(roomId, payload) {
    return request(`/api/rooms/${roomId}/dimensions`, {
      method: "PATCH",
      json: payload,
    });
  },

  verifyRoom(roomId, isVerified, siteNotes = null) {
    return request(`/api/rooms/${roomId}/verify`, {
      method: "PATCH",
      json: { is_verified: isVerified, site_notes: siteNotes },
    });
  },

  customizeWall(roomId, wallId, payload) {
    return request(`/api/rooms/${roomId}/walls/${encodeURIComponent(wallId)}`, {
      method: "PATCH",
      json: payload,
    });
  },

  uploadRoomPhoto(roomId, formData) {
    return request(`/api/rooms/${roomId}/photos`, {
      method: "POST",
      body: formData,
    });
  },

  deleteRoomPhoto(roomId, photoId) {
    return request(`/api/rooms/${roomId}/photos/${photoId}`, {
      method: "DELETE",
    });
  },

  requestLockOtp(versionId) {
    return request(`/api/versions/${versionId}/request-otp`, {
      method: "POST",
    });
  },

  lockVersion(versionId, otpCode, docType = "INVOICE") {
    return request(`/api/versions/${versionId}/lock`, {
      method: "POST",
      json: { otp_code: otpCode, doc_type: docType },
    });
  },

  cloneRevision(versionId, revisionFee, remarks = null) {
    return request(`/api/versions/${versionId}/clone-revision`, {
      method: "POST",
      json: { revision_fee: String(revisionFee), remarks },
    });
  },

  createProjectFromCall(formData) {
    return request("/api/projects/from-call", {
      method: "POST",
      body: formData,
    });
  },

  createProjectFromPhotos(formData) {
    return request("/api/projects/from-photos", {
      method: "POST",
      body: formData,
    });
  },

  analyzeProjectPhotos(projectId, formData) {
    return request(`/api/projects/${projectId}/rooms/analyze-photos`, {
      method: "POST",
      body: formData,
    });
  },
};
