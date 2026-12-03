// In-memory HTTP fixture for staff API UI tests; it does not connect to a database.
import { createServer, request as httpRequest } from "node:http";

export const makeFeeRecord = (overrides = {}) => ({
  id: "fee-fictional-01",
  clientId: "client-fictional-01",
  type: "school_fee",
  title: "Term 2 school-fee support",
  project: "School access",
  community: "Gizo Island",
  site: "Gizo Community School",
  visitDate: "2026-12-01",
  participantReference: "STU-DEMO-01",
  amount: 850,
  consent: { participant: true, guardian: true, publicShare: true },
  involvesChild: true,
  peopleInMedia: [],
  status: "pending",
  syncStatus: "synced",
  createdAt: "2026-12-01T10:00:00.000Z",
  notes: "Fictional school visit.",
  ...overrides,
});

const json = (response, status, value) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
};

export async function createMockStaffServer() {
  const state = {
    session: { user: { id: "demo-staff", name: "Mele L.", email: "mele@example.invalid" }, capabilities: {} },
    fieldEntries: [],
    inquiries: [],
    triage: {},
    triageStatus: 0,
    content: [],
    publicResults: [],
    calls: [],
    updates: [],
    contentPatchCalls: [],
    contentUpdates: [],
    nextContentPatchStatus: 0,
    holdNextContentPatch: false,
    pendingContentPatch: null,
    releaseContentPatch: null,
    nextPatchStatus: 0,
    nextFieldReadStatus: 0,
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    state.calls.push({ method: request.method, path: url.pathname });
    const readBody = async () => {
      let body = "";
      for await (const chunk of request) body += chunk;
      return body ? JSON.parse(body) : {};
    };
    if (url.pathname === "/auth/me" && request.method === "GET") return json(response, 200, state.session);
    if (url.pathname === "/auth/logout" && request.method === "POST") {
      response.writeHead(204); response.end(); return;
    }
    if (url.pathname === "/api/mock/field" && request.method === "GET") {
      if (state.nextFieldReadStatus) {
        const status = state.nextFieldReadStatus;
        state.nextFieldReadStatus = 0;
        return json(response, status, { error: "mock field feed unavailable" });
      }
      return json(response, 200, state.fieldEntries);
    }
    // Mirrors the server's calculated totals: counted from the saved records, one per report.
    if (url.pathname === "/api/staff/field-summary" && request.method === "GET") {
      const count = (status) => state.fieldEntries.filter((entry) => entry.status === status).length;
      return json(response, 200, { pending: count("pending"), approved: count("approved"), publicActivity: state.publicResults.length });
    }
    if (url.pathname === "/api/mock/inquiries" && request.method === "GET") return json(response, 200, state.inquiries);
    const triageMatch = url.pathname.match(/^\/api\/staff\/inquiries\/([^/]+)\/triage$/);
    // IS 403: return empty fictional ownership metadata so unrelated detail controls do not mask triage feedback.
    const inquiryMatch = url.pathname.match(/^\/api\/staff\/inquiries\/([^/]+)\/(notifications|removal-requests)$/);
    if (inquiryMatch && request.method === "GET") return json(response, 200, { items: [] });
    if (url.pathname === "/api/staff/assignable-staff" && request.method === "GET") return json(response, 200, { items: [] });
    // IS 403: this fixture stores only a canned suggestion and observed reviewed excerpt, never contacts a provider.
    if (triageMatch && request.method === "GET") {
      if (state.triageStatus) { const status = state.triageStatus; state.triageStatus = 0; return json(response, status, { error: "Triage unavailable" }); }
      return json(response, 200, { triage: state.triage[decodeURIComponent(triageMatch[1])] || null });
    }
    if (triageMatch && request.method === "POST") {
      const body = await readBody();
      if (state.triageStatus) { const status = state.triageStatus; state.triageStatus = 0; return json(response, status, { error: "Triage unavailable" }); }
      const triage = state.triage[decodeURIComponent(triageMatch[1])] || { source: "TypeSafe Jev", model: "jev-test", inquiryType: { suggestion: "donation", confidence: .9 }, program: { suggestion: "education", confidence: .8 }, priority: { suggestion: 1.25, confidence: .7 }, spam: .02, analyzedAt: "2026-12-03T12:00:00.000Z" };
      state.triage[decodeURIComponent(triageMatch[1])] = triage;
      state.triageText = body.text;
      return json(response, 200, { triage });
    }
    if (url.pathname === "/api/mock/content" && request.method === "GET") return json(response, 200, state.content);
    if (url.pathname === "/api/mock/results" && request.method === "GET") return json(response, 200, state.publicResults);
    if (url.pathname.startsWith("/api/mock/content/") && request.method === "PATCH") {
      const id = decodeURIComponent(url.pathname.slice("/api/mock/content/".length));
      const changes = await readBody();
      state.contentPatchCalls.push({ id, changes });
      if (state.nextContentPatchStatus) {
        const status = state.nextContentPatchStatus;
        state.nextContentPatchStatus = 0;
        return json(response, status, { error: "mock content decision refused" });
      }
      if (state.holdNextContentPatch) {
        state.holdNextContentPatch = false;
        state.pendingContentPatch = { id, changes };
        const status = await new Promise((resolve) => { state.releaseContentPatch = resolve; });
        state.pendingContentPatch = null;
        state.releaseContentPatch = null;
        if (status !== 200) return json(response, status, { error: "mock content decision refused" });
      }
      const index = state.content.findIndex((item) => item.id === id);
      if (index < 0) return json(response, 404, { error: "content item not found" });
      state.content[index] = { ...state.content[index], ...changes };
      state.contentUpdates.push({ id, changes });
      return json(response, 200, { item: state.content[index] });
    }
    if (url.pathname.startsWith("/api/mock/field/") && request.method === "PATCH") {
      if (state.nextPatchStatus) {
        const status = state.nextPatchStatus;
        state.nextPatchStatus = 0;
        return json(response, status, { error: "mock decision refused" });
      }
      const id = decodeURIComponent(url.pathname.slice("/api/mock/field/".length));
      const changes = await readBody();
      state.updates.push({ id, changes });
      const index = state.fieldEntries.findIndex((entry) => entry.id === id);
      if (index < 0) return json(response, 404, { error: "entry not found" });
      state.fieldEntries[index] = { ...state.fieldEntries[index], ...changes };
      state.publicResults = state.fieldEntries.filter((entry) => entry.status === "approved" && entry.approvedPublicly).map(({ privateEvidence, participantReference, ...publicFields }) => publicFields);
      return json(response, 200, { item: state.fieldEntries[index] });
    }
    return json(response, 404, { error: "mock endpoint not found" });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const base = "http://127.0.0.1:" + address.port;
  return {
    state,
    fetch(input, options) {
      const raw = typeof input === "string" ? input : input.url;
      const target = new URL(raw.startsWith("/") ? base + raw : raw);
      return new Promise((resolve, reject) => {
        const req = httpRequest(target, {
          method: options?.method || "GET",
          headers: options?.headers,
        }, (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            const body = Buffer.concat(chunks).toString("utf8");
            resolve({
              status: res.statusCode || 0,
              ok: (res.statusCode || 0) >= 200 && (res.statusCode || 0) < 300,
              json: async () => body ? JSON.parse(body) : null,
            });
          });
        });
        req.on("error", reject);
        if (options?.body) req.write(options.body);
        req.end();
      });
    },
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
    reset({ session, fieldEntries = [], inquiries = [], content = [], triage = {}, triageStatus = 0, nextPatchStatus = 0, nextFieldReadStatus = 0, nextContentPatchStatus = 0, holdNextContentPatch = false } = {}) {
      state.session = session || { user: { id: "demo-staff", name: "Mele L.", email: "mele@example.invalid" }, capabilities: {} };
      state.fieldEntries = structuredClone(fieldEntries);
      state.inquiries = structuredClone(inquiries);
      state.content = structuredClone(content);
      state.triage = structuredClone(triage);
      state.triageStatus = triageStatus;
      state.triageText = "";
      state.publicResults = state.fieldEntries.filter((entry) => entry.status === "approved" && entry.approvedPublicly);
      state.calls.length = 0;
      state.updates.length = 0;
      state.contentPatchCalls.length = 0;
      state.contentUpdates.length = 0;
      state.nextContentPatchStatus = nextContentPatchStatus;
      state.holdNextContentPatch = holdNextContentPatch;
      state.pendingContentPatch = null;
      state.releaseContentPatch = null;
      state.nextPatchStatus = nextPatchStatus;
      state.nextFieldReadStatus = nextFieldReadStatus;
    },
    releaseContentPatch(status = 200) {
      if (!state.releaseContentPatch) throw new Error("No held content PATCH is awaiting an acknowledgment.");
      state.releaseContentPatch(status);
    },
  };
}
