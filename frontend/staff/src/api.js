// Staff data adapter: separates fictional IndexedDB demo behavior from same-origin production APIs.
import {
  initializeDemoStore, readDemoSnapshot, saveContentItem, saveFieldEntry,
  setDemoOffline, setNextSyncFailure, simulateSync, updateContentItem,
  updateFieldEntry, updateInquiry,
} from "./store.js";

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";

export class ServiceUnavailableError extends Error {
  constructor(message = "The requested staff service is not configured.") {
    super(message);
    this.name = "ServiceUnavailableError";
  }
}

export class ApiError extends Error {
  constructor(message, status = 0, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

/*
 * Backend integration boundary for Lex (authentication/session/media) and Nolan
 * (database/review/inquiries/content). Endpoint values are supplied at build
 * time. No route is assumed, and an unset endpoint fails visibly.
 *
 * Config keys: VITE_STAFF_SESSION_ENDPOINT, VITE_STAFF_FIELD_ENTRIES_ENDPOINT,
 * VITE_STAFF_FIELD_SYNC_ENDPOINT, VITE_STAFF_INQUIRIES_ENDPOINT,
 * VITE_STAFF_CONTENT_ENDPOINT and VITE_STAFF_PUBLIC_RESULTS_ENDPOINT. A collection
 * endpoint serves GET and accepts POST for a new record. Existing records use
 * PATCH at `${collectionEndpoint}/${encodeURIComponent(id)}`. The server must
 * authenticate the cookie session, authorize every operation, validate data,
 * audit decisions, and return JSON. Session JSON is {user:{id,name,email},
 * capabilities:{"field.read":true,...}}. Collections return arrays or
 * {items:[...]}. These are an adapter contract for implementers, not deployed
 * backend routes. VITE_STAFF_API_BASE_URL can set a shared same-origin path.
 */
const apiBase = (import.meta.env.VITE_STAFF_API_BASE_URL || "").replace(/\/$/, "");
const endpoint = (name) => import.meta.env[name] || "";
const endpoints = {
  session: endpoint("VITE_STAFF_SESSION_ENDPOINT") || "/auth/me",
  fieldEntries: endpoint("VITE_STAFF_FIELD_ENTRIES_ENDPOINT"),
  fieldSync: endpoint("VITE_STAFF_FIELD_SYNC_ENDPOINT"),
  inquiries: endpoint("VITE_STAFF_INQUIRIES_ENDPOINT"),
  content: endpoint("VITE_STAFF_CONTENT_ENDPOINT"),
  publicResults: endpoint("VITE_STAFF_PUBLIC_RESULTS_ENDPOINT") || (import.meta.env.VITE_LOCAL_FIELD_TEST === "true" ? "/api/staff/public-results" : ""),
};

function endpointUrl(value, includeApiBase = true) {
  // Reject non-local paths so configured staff endpoints cannot redirect requests off-origin.
  if (!value) return "";
  const path = includeApiBase && apiBase && value.startsWith("/") ? apiBase + value : value;
  if (!path.startsWith("/") || path.startsWith("//") || /[\\\u0000-\u0020\u007f?#]/.test(path)) {
    throw new ServiceUnavailableError("Staff API endpoints must be same-origin paths beginning with a single slash.");
  }
  return path;
}

export async function request(url, { method = "GET", body, signal } = {}) {
  // Send session cookies only to same-origin endpoints and turn transport/auth failures into visible UI errors.
  if (!url) throw new ServiceUnavailableError();
  let response;
  try {
    response = await fetch(url, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      redirect: "error",
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(method === 'GET'
      ? 'Could not reach the staff service. Check your connection and try again.'
      : 'The save could not be confirmed. Your entries are still here. Check the record before submitting again.');
  }

  let payload = null;
  if (response.status !== 204) {
    try {
      payload = await response.json();
    } catch {
      if (response.ok) throw new ApiError("Staff service returned an unreadable response. Your change was not confirmed.", response.status);
    }
  }
  if (response.status === 401) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("srnc:staff-session-expired", {
        detail: { message: "Your staff session has expired. Sign in again to continue." },
      }));
    }
    throw new ApiError("Your staff session has expired. Sign in again to continue.", 401, payload);
  }
  if (response.status === 403) {
    const message = 'Your staff account does not have permission for this action.';
    throw new ApiError(payload?.error ? message + ' ' + payload.error : message, 403, payload);
  }
  if (!response.ok) throw new ApiError(payload?.error || payload?.message || `Staff service returned ${response.status}.`, response.status, payload);
  return payload;
}

// A successful write remains successful even if refreshing its list fails.
export async function refreshAfterSave(refresh, notify, message) {
  try { await refresh(); notify(message); }
  catch { notify(message + ' The record list could not refresh. Reload it before making another change.'); }
}

const collection = (name) => endpointUrl(endpoints[name]);
const recordUrl = (name, id) => {
  const base = collection(name);
  if (!base) return "";
  return `${base.replace(/\/$/, "")}/${encodeURIComponent(id)}`;
};
function readItems(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.items)) return result.items;
  throw new ApiError("Staff service did not return a collection.");
}
const patchRecord = (name, id, changes) => request(recordUrl(name, id), { method: "PATCH", body: changes });

export const productionPort = Object.freeze({
  // Capability-gated reads and explicit writes; the server must recheck every permission.
  async readSession(options) {
    const session = await request(endpointUrl(endpoints.session, false), options);
    const user = session?.user || (session?.email ? { id: session.staffId, name: session.name || session.email, email: session.email, role: session.role } : null);
    if (!user) throw new ApiError("The session response is missing its authenticated user.");
    return { user, capabilities: session.capabilities || {} };
  },
  signOut() { return request("/auth/logout", { method: "POST" }); },
  async snapshot({ capabilities = {}, ...options } = {}) {
    const canRead = (capability) => capabilities[capability] === true;
    const readFields = DEMO_MODE || canRead("field.read");
    const readInquiries = DEMO_MODE || canRead("inquiry.read");
    const readContent = DEMO_MODE || canRead("content.read");
    const readPublicResults = DEMO_MODE || canRead("results.read");
    const loadCollection = async (name, canRead) => {
      if (!canRead || !endpoints[name]) return { value: null, available: false, error: null };
      try {
        const response = await request(collection(name), options);
        return { value: readItems(response), summary: response?.summary || null, available: true, error: null };
      } catch (error) {
        if (error.status === 401) throw error;
        return { value: null, available: false, error: error.message };
      }
    };
    // Server-calculated totals for the whole set (not the visible page). Null means unavailable, never zero.
    const fieldTotals = readFields && import.meta.env.VITE_LOCAL_FIELD_TEST === "true"
      ? request("/api/staff/field-summary", options).catch((error) => { if (error.status === 401) throw error; return null; })
      : Promise.resolve(null);
    const [fieldEntries, inquiries, content, publicResults, fieldSummary] = await Promise.all([
      loadCollection("fieldEntries", readFields),
      loadCollection("inquiries", readInquiries),
      loadCollection("content", readContent),
      loadCollection("publicResults", readPublicResults),
      fieldTotals,
    ]);
    return {
      fieldEntries: fieldEntries.value ?? [], inquiries: inquiries.value ?? [], content: content.value ?? [],
      publicResults: publicResults.value ?? [],
      fieldSummary,
      inquirySummary: inquiries.summary || null,
      available: {
        fieldEntries: fieldEntries.available,
        fieldSync: (DEMO_MODE || canRead("field.sync")) && Boolean(endpoints.fieldSync),
        inquiries: inquiries.available,
        content: content.available,
        publicResults: publicResults.available,
      },
      errors: { fieldEntries: fieldEntries.error, inquiries: inquiries.error, content: content.error, publicResults: publicResults.error },
      offlineOverride: false, failNextSync: false,
    };
  },
  async saveFieldEntry(entry) {
    if (entry.privateEvidence?.some((file) => file.blob)) {
      throw new ServiceUnavailableError("Private evidence is attached, but the secure upload contract is not configured. The entry remains in this form and has not been sent. Ask Lex to connect private media upload.");
    }
    const result = await request(collection("fieldEntries"), { method: "POST", body: entry });
    const saved = result?.item ?? result;
    if (!saved?.id) throw new ApiError("The field service did not confirm a saved record.");
    return saved;
  },
  updateFieldEntry(id, changes) { return patchRecord("fieldEntries", id, changes); },
  updateInquiry(id, changes) { return patchRecord("inquiries", id, changes); },
  async saveContentItem(item) {
    const result = await request(collection("content"), { method: "POST", body: item });
    const saved = result?.item ?? result;
    if (!saved?.id) throw new ApiError("The content service did not confirm a saved draft.");
    return saved;
  },
  updateContentItem(id, changes) { return patchRecord("content", id, changes); },
  async sync(entry) {
    if (!endpoints.fieldSync) throw new ServiceUnavailableError("Field sync is not configured yet. Saved local work has not been sent.");
    return request(endpointUrl(endpoints.fieldSync), { method: "POST", body: entry });
  },
});

export const demoPort = Object.freeze({
  // Local fictional workflow; simulated sync never represents a production server acknowledgment.
  initialize: initializeDemoStore,
  async snapshot() {
    const snapshot = await readDemoSnapshot();
    return {
      ...snapshot,
      publicResults: snapshot.fieldEntries.filter((entry) => entry.status === "approved" && entry.approvedPublicly),
      available: { fieldEntries: true, fieldSync: true, inquiries: true, content: true, publicResults: true },
    };
  },
  saveFieldEntry,
  updateFieldEntry,
  updateInquiry,
  saveContentItem,
  updateContentItem,
  signOut: async () => ({ signedOut: true }),
  setOffline: setDemoOffline,
  failNextSync: setNextSyncFailure,
  sync: simulateSync,
});

export const appPort = DEMO_MODE ? demoPort : productionPort;
