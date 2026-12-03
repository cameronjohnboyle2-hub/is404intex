// The staff/field JavaScript adapter separates same-origin cookie-authenticated HTTP services from explicitly enabled IndexedDB demo workflows.
import {
  initializeDemoStore, readDemoSnapshot, saveContentItem, saveFieldEntry,
  setDemoOffline, setNextSyncFailure, simulateSync, updateContentItem,
  updateFieldEntry, updateInquiry,
} from "./store.js";

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";

export class ServiceUnavailableError extends Error {
  // Initialize the typed adapter error with its message and any HTTP status/details for callers.
  constructor(message = "The requested staff service is not configured.") {
    super(message);
    this.name = "ServiceUnavailableError";
  }
}

export class ApiError extends Error {
  // Initialize the typed adapter error with its message and any HTTP status/details for callers.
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
// Read the named Vite endpoint setting, returning empty when it is not configured.
const endpoint = (name) => import.meta.env[name] || "";
const endpoints = {
  session: endpoint("VITE_STAFF_SESSION_ENDPOINT") || "/auth/me",
  fieldEntries: endpoint("VITE_STAFF_FIELD_ENTRIES_ENDPOINT"),
  fieldSync: endpoint("VITE_STAFF_FIELD_SYNC_ENDPOINT"),
  inquiries: endpoint("VITE_STAFF_INQUIRIES_ENDPOINT"),
  content: endpoint("VITE_STAFF_CONTENT_ENDPOINT"),
  publicResults: endpoint("VITE_STAFF_PUBLIC_RESULTS_ENDPOINT") || (import.meta.env.VITE_LOCAL_FIELD_TEST === "true" ? "/api/staff/public-results" : ""),
};

// Build a same-origin API path and reject redirects, control characters or foreign-origin configuration.
function endpointUrl(value, includeApiBase = true) {
  if (!value) return "";
  const path = includeApiBase && apiBase && value.startsWith("/") ? apiBase + value : value;
  // Reject ambiguous or foreign-origin paths before sending cookie-authenticated staff requests.
  if (!path.startsWith("/") || path.startsWith("//") || /[\\\u0000-\u0020\u007f?#]/.test(path)) {
    throw new ServiceUnavailableError("Staff API endpoints must be same-origin paths beginning with a single slash.");
  }
  return path;
}

// Send a same-origin cookie-authenticated JSON request, propagate server errors and announce expired sessions to clear protected UI.
export async function request(url, { method = "GET", body, signal } = {}) {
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
  // A session failure is global: notify the provider so protected content disappears across all staff screens.
  if (response.status === 401) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("srnc:staff-session-expired", {
        detail: { message: "Your staff session has expired. Sign in again to continue." },
      }));
    }
    throw new ApiError("Your staff session has expired. Sign in again to continue.", 401, payload);
  }
  // Permission denial is distinct from expiry: retain the signed-in session while reporting the forbidden action.
  if (response.status === 403) {
    const message = 'Your staff account does not have permission for this action.';
    throw new ApiError(payload?.error ? message + ' ' + payload.error : message, 403, payload);
  }
  if (!response.ok) throw new ApiError(payload?.error || payload?.message || `Staff service returned ${response.status}.`, response.status, payload);
  return payload;
}

// A successful write remains successful even if refreshing its list fails.
// Refresh after a confirmed write, preserving the success message if only the subsequent list refresh fails.
export async function refreshAfterSave(refresh, notify, message) {
  try { await refresh(); notify(message); }
  catch { notify(message + ' The record list could not refresh. Reload it before making another change.'); }
}

// Resolve the configured same-origin collection endpoint for the requested resource.
const collection = (name) => endpointUrl(endpoints[name]);
// Append an encoded record ID to its configured collection endpoint.
const recordUrl = (name, id) => {
  const base = collection(name);
  if (!base) return "";
  return `${base.replace(/\/$/, "")}/${encodeURIComponent(id)}`;
};
// Normalize an array or items response and reject malformed collection payloads.
function readItems(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.items)) return result.items;
  throw new ApiError("Staff service did not return a collection.");
}
// Send record changes with PATCH through the shared request/error boundary.
const patchRecord = (name, id, changes) => request(recordUrl(name, id), { method: "PATCH", body: changes });

export const productionPort = Object.freeze({
  // Load the cookie-authenticated session and require an identified user before exposing capabilities.
  async readSession(options) {
    const session = await request(endpointUrl(endpoints.session, false), options);
    const user = session?.user || (session?.email ? { id: session.staffId, name: session.name || session.email, email: session.email, role: session.role } : null);
    if (!user) throw new ApiError("The session response is missing its authenticated user.");
    return { user, capabilities: session.capabilities || {} };
  },
  // POST logout to the connected service and return its acknowledgment.
  signOut() { return request("/auth/logout", { method: "POST" }); },
  // Load permitted connected collections and report each feed's availability separately from an empty result.
  async snapshot({ capabilities = {}, ...options } = {}) {
    // Check whether the session explicitly grants the requested read capability.
    const canRead = (capability) => capabilities[capability] === true;
    const readFields = DEMO_MODE || canRead("field.read");
    const readInquiries = DEMO_MODE || canRead("inquiry.read");
    const readContent = DEMO_MODE || canRead("content.read");
    const readPublicResults = DEMO_MODE || canRead("results.read");
    // Skip unavailable or forbidden feeds and retain per-feed errors; propagate session expiration globally.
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
    // Fetch independent authorized collections together while preserving a separate availability/error result for each one.
    const [fieldEntries, inquiries, content, publicResults] = await Promise.all([
      loadCollection("fieldEntries", readFields),
      loadCollection("inquiries", readInquiries),
      loadCollection("content", readContent),
      loadCollection("publicResults", readPublicResults),
    ]);
    return {
      fieldEntries: fieldEntries.value ?? [], inquiries: inquiries.value ?? [], content: content.value ?? [],
      publicResults: publicResults.value ?? [],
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
  // Reject evidence requiring an unconfigured secure-upload service, then require a saved record ID from the connected service.
  async saveFieldEntry(entry) {
    // Do not serialize a private file blob as if secure persistent upload storage were already connected.
    if (entry.privateEvidence?.some((file) => file.blob)) {
      throw new ServiceUnavailableError("Private evidence is attached, but the secure upload contract is not configured. The entry remains in this form and has not been sent. Ask Lex to connect private media upload.");
    }
    const result = await request(collection("fieldEntries"), { method: "POST", body: entry });
    const saved = result?.item ?? result;
    if (!saved?.id) throw new ApiError("The field service did not confirm a saved record.");
    return saved;
  },
  // PATCH the field record by encoded ID through the configured collection endpoint.
  updateFieldEntry(id, changes) { return patchRecord("fieldEntries", id, changes); },
  // PATCH inquiry changes through the shared authenticated adapter.
  updateInquiry(id, changes) { return patchRecord("inquiries", id, changes); },
  // POST a draft and require the service to confirm its saved record identity.
  async saveContentItem(item) {
    const result = await request(collection("content"), { method: "POST", body: item });
    const saved = result?.item ?? result;
    if (!saved?.id) throw new ApiError("The content service did not confirm a saved draft.");
    return saved;
  },
  // PATCH draft/publication changes through the shared authenticated adapter.
  updateContentItem(id, changes) { return patchRecord("content", id, changes); },
  // Send the field entry only when a sync endpoint is configured; otherwise retain a visible unconnected state.
  async sync(entry) {
    if (!endpoints.fieldSync) throw new ServiceUnavailableError("Field sync is not configured yet. Saved local work has not been sent.");
    return request(endpointUrl(endpoints.fieldSync), { method: "POST", body: entry });
  },
});

export const demoPort = Object.freeze({
  initialize: initializeDemoStore,
  // Read the explicitly selected IndexedDB demo snapshot and derive its fictional approved-results list.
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
  signOut: /* Return a demo-only sign-out acknowledgment without claiming to close a backend session. */ async () => ({ signedOut: true }),
  setOffline: setDemoOffline,
  failNextSync: setNextSyncFailure,
  sync: simulateSync,
});

export const appPort = DEMO_MODE ? demoPort : productionPort;
