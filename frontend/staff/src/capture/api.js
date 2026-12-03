// IS 403: Same-origin React client for private capture endpoints; keeps 503 readiness failures out of Website session expiry.
import { ApiError } from '../api.js';

const BASE = '/api/staff/capture';

async function captureRequest(path, { method = 'GET', body, headers = {}, signal } = {}) {
  let response;
  try {
    const reqHeaders = { Accept: 'application/json', 'Cache-Control': 'no-store', ...headers };
    if (body !== undefined && !(body instanceof Blob) && typeof body !== 'string') {
      reqHeaders['Content-Type'] = 'application/json';
    }
    response = await fetch(`${BASE}${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: reqHeaders,
      body: body === undefined || body instanceof Blob || typeof body === 'string'
        ? body
        : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Could not reach the staff server. Saved work stays on this device.', 0, { networkError: true });
  }

  let payload = null;
  if (response.status !== 204) {
    try {
      payload = await response.json();
    } catch {
      if (response.ok) throw new ApiError('Server returned an unreadable response.', response.status);
    }
  }

  if (response.status === 401) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('srnc:staff-session-expired', {
        detail: { message: 'Your staff session has expired. Sign in again to sync.' },
      }));
    }
    throw new ApiError(payload?.error || 'Sign in required.', 401, payload);
  }
  if (response.status === 403 && typeof window !== 'undefined') {
    // A fresh server denial invalidates cached capture capabilities, while 503 leaves them intact.
    window.dispatchEvent(new CustomEvent('srnc:capture-capability-revoked'));
  }
  if (response.status === 404
    && payload?.error === 'The requested staff service or page was not found.'
    && typeof window !== 'undefined') {
    // A stale open tab learns that the server flag was removed only on its next online request.
    window.dispatchEvent(new CustomEvent('srnc:capture-capability-revoked'));
  }
  if (!response.ok) {
    const err = new ApiError(payload?.error || `Request failed (${response.status}).`, response.status, payload);
    err.retryAfterSeconds = Number(response.headers.get('Retry-After') || 0) || 0;
    throw err;
  }
  return payload;
}

export const captureApi = {
  getCatalog: () => captureRequest('/catalog'),
  submitRecord: (payload) => captureRequest('/records', { method: 'POST', body: payload }),

  listTemplates: () => captureRequest('/templates'),
  getTemplate: (id, versionId) => captureRequest(`/templates/${encodeURIComponent(id)}${versionId ? `?versionId=${encodeURIComponent(versionId)}` : ''}`),
  createTemplate: (body) => captureRequest('/templates', { method: 'POST', body }),
  saveDraft: (id, body) => captureRequest(`/templates/${encodeURIComponent(id)}/draft`, { method: 'PUT', body }),
  publishTemplate: (id, body) => captureRequest(`/templates/${encodeURIComponent(id)}/publish`, { method: 'POST', body }),
  archiveTemplate: (id) => captureRequest(`/templates/${encodeURIComponent(id)}/archive`, { method: 'POST', body: {} }),

  listRecords: (params = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
    }
    const qs = q.toString();
    return captureRequest(`/records${qs ? `?${qs}` : ''}`);
  },
  getRecord: (id) => captureRequest(`/records/${encodeURIComponent(id)}`),
  reviewRecord: (id, body) => captureRequest(`/records/${encodeURIComponent(id)}/review`, { method: 'POST', body }),

  listMetrics: (includeArchived = false) => captureRequest(`/metrics${includeArchived ? '?includeArchived=true' : ''}`),
  previewMetric: (body) => captureRequest('/metrics/preview', { method: 'POST', body }),
  createMetric: (body) => captureRequest('/metrics', { method: 'POST', body }),
  updateMetric: (id, body) => captureRequest(`/metrics/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  archiveMetric: (id) => captureRequest(`/metrics/${encodeURIComponent(id)}/archive`, { method: 'POST', body: {} }),
  getMetricResults: (id, params = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, String(v));
    const qs = q.toString();
    return captureRequest(`/metrics/${encodeURIComponent(id)}/results${qs ? `?${qs}` : ''}`);
  },
  getMetricRecords: (id, params = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, String(v));
    const qs = q.toString();
    return captureRequest(`/metrics/${encodeURIComponent(id)}/records${qs ? `?${qs}` : ''}`);
  },

  getVoiceStatus: (signal) => captureRequest('/voice/status', { signal }),
  transcribeClip: (versionId, blob, { signal, fixtureHint } = {}) => captureRequest(
    `/voice/${encodeURIComponent(versionId)}`,
    {
      method: 'POST',
      body: blob,
      headers: {
        'Content-Type': blob.type || 'audio/webm',
        ...(fixtureHint ? { 'X-Capture-Voice-Fixture': fixtureHint } : {}),
      },
      signal,
    },
  ),
  reextractTranscript: (versionId, transcript, signal) => captureRequest(
    `/voice/${encodeURIComponent(versionId)}`,
    {
      method: 'POST',
      body: { transcript },
      signal,
    },
  ),
};
