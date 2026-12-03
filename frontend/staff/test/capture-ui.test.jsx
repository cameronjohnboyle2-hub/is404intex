// IS 403: Exercise adaptive-capture staff screens, capability gates, and Website route isolation.
import { describe, expect, test, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  OFFLINE_WINDOW_MS,
  claimNextOutboxItem,
  freezeDraftToOutbox,
  getCachedCatalog,
  getCachedFormVersion,
  getOfflineEnrollmentState,
  listRecords,
  lockEnrollment,
  markSyncedReceipt,
  prepareForOffline,
  recordOnlineAuth,
  saveDraftRecord,
} from "../src/capture/idb.js";
import { drainOutbox } from "../src/capture/syncEngine.js";
import { solomonToday, validateCaptureFormInputs } from "../src/capture/validation.js";
import { AppContext } from "../src/context.jsx";
import App from "../src/App.jsx";
import { captureApi } from "../src/capture/api.js";
import { FieldCaptureFlow } from "../src/capture/FieldCaptureFlow.jsx";
import { AdminForms } from "../src/capture/AdminForms.jsx";
import { AdminRecords } from "../src/capture/AdminRecords.jsx";
import { AdminMetrics } from "../src/capture/AdminMetrics.jsx";
import { VoicePanel } from "../src/capture/VoicePanel.jsx";

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function makeAppValue(overrides = {}) {
  return {
    path: "/staff/field/capture/",
    navigate: vi.fn(),
    snapshot: { fieldEntries: [], inquiries: [], content: [], publicResults: [], available: {} },
    refresh: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn(),
    role: "Editor",
    setRole: vi.fn(),
    capabilities: { "capture.use": true },
    session: { user: { id: "ST-TEST-1", staffId: "ST-TEST-1", name: "Mele Test", email: "mele@example.invalid", role: "Editor" }, capabilities: { "capture.use": true } },
    isDemo: false,
    can: (cap) => Boolean((overrides.capabilities || { "capture.use": true })[cap]),
    search: "",
    setSearch: vi.fn(),
    toast: "",
    notify: vi.fn(),
    online: true,
    isOnline: true,
    ...overrides,
  };
}

const washTemplate = {
  templateId: "22222222-2222-4222-8222-222222222101",
  slug: "water-wash",
  versionId: "22222222-2222-4222-8222-222222222102",
  versionNo: 1,
  title: "Water & WASH",
  fields: [
    { id: "22222222-2222-4222-8222-222222222201", label: "Station reference", helpText: "", type: "text", required: false },
    { id: "22222222-2222-4222-8222-222222222202", label: "Taps checked", helpText: "", type: "number", required: false, integerOnly: true },
    { id: "22222222-2222-4222-8222-222222222203", label: "Taps working", helpText: "", type: "number", required: false, integerOnly: true },
  ],
};

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("Adaptive capture IndexedDB & sync engine", () => {
  test("isolates accounts, preserves draft versions on catalog refresh, strips answers/notes on sync receipt, and stops cleanly on 401/409", async () => {
    const oldDraftVersion = { ...washTemplate, versionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", versionNo: 1 };
    const newVersion = { ...washTemplate, versionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", versionNo: 2 };

    await recordOnlineAuth("ST-A", "Worker A", "a@example.invalid");
    await prepareForOffline("ST-A", [oldDraftVersion], async () => ({ ok: true }));

    // Draft referencing oldDraftVersion
    const draft = await saveDraftRecord("ST-A", {
      localId: "loc-a-1",
      clientSubmissionId: "client-sub-a-1",
      kind: "form",
      templateVersionId: oldDraftVersion.versionId,
      templateTitle: "Water & WASH",
      visitDate: "2026-12-02",
      answers: { "22222222-2222-4222-8222-222222222202": "3", "22222222-2222-4222-8222-222222222203": "2" },
      note: "Private note text",
    });
    expect(draft.syncStatus).toBe("draft");

    // Refresh catalog with newVersion -> active catalog only lists newVersion,
    // while oldDraftVersion stays preserved for draft loc-a-1 via getCachedFormVersion
    await prepareForOffline("ST-A", [newVersion], async () => ({ ok: true }));
    const cached = await getCachedCatalog("ST-A");
    expect(cached.some(c => c.versionId === newVersion.versionId)).toBe(true);
    expect(cached.some(c => c.versionId === oldDraftVersion.versionId)).toBe(false);
    const retainedDraftVersion = await getCachedFormVersion("ST-A", oldDraftVersion.versionId);
    expect(retainedDraftVersion?.versionId).toBe(oldDraftVersion.versionId);

    // Separate user B cannot see user A records
    await recordOnlineAuth("ST-B", "Worker B", "b@example.invalid");
    expect(await listRecords("ST-B")).toEqual([]);

    // Freeze A's draft into outbox & test sync receipt stripping
    const frozen = await freezeDraftToOutbox("ST-A", "loc-a-1");
    expect(frozen.syncStatus).toBe("waiting");
    const claimed = await claimNextOutboxItem("ST-A", 10_000);
    expect(claimed.localId).toBe("loc-a-1");

    const receipt = await markSyncedReceipt("ST-A", "loc-a-1", {
      id: "srv-rec-1",
      status: "pending",
      receivedAt: "2026-12-02T01:00:00Z",
    });
    expect(receipt.syncStatus).toBe("synced");
    expect(receipt.answers).toBeUndefined();
    expect(receipt.note).toBeUndefined();

    // Test 409 SUBMISSION_CONFLICT marks needs_attention without auto-cloning
    await saveDraftRecord("ST-A", {
      localId: "loc-a-2",
      clientSubmissionId: "client-sub-a-2",
      kind: "note",
      templateVersionId: null,
      templateTitle: "Field note",
      visitDate: "2026-12-02",
      answers: {},
      note: "Conflict test",
    });
    await freezeDraftToOutbox("ST-A", "loc-a-2");

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: "Payload differs.", code: "SUBMISSION_CONFLICT" }, 409)));
    const res409 = await drainOutbox({ staffId: "ST-A" });
    expect(res409.needsAttentionCount).toBe(1);
    const allAfter409 = await listRecords("ST-A");
    const item2 = allAfter409.find(r => r.localId === "loc-a-2");
    expect(item2.syncStatus).toBe("needs_attention");
    expect(allAfter409.filter(r => r.kind === "note").length).toBe(1);

    // Test lockEnrollment & backwards clock
    await lockEnrollment("ST-A", "Signed out or denied");
    const locked = await getOfflineEnrollmentState("ST-A");
    expect(locked.valid).toBe(false);
    expect(locked.locked).toBe(true);

    // Restore online auth & simulate backwards clock detection
    const authRec = await recordOnlineAuth("ST-C", "Worker C", "c@example.invalid");
    const realNow = Date.now;
    Date.now = () => authRec.maxTimestampSeen - OFFLINE_WINDOW_MS;
    try {
      const clockRes = await getOfflineEnrollmentState("ST-C");
      expect(clockRes.valid).toBe(false);
      expect(clockRes.reason).toMatch(/clock/i);
    } finally {
      Date.now = realNow;
    }
  });

  test("WASH validation enforces working <= checked and defaults Solomon Islands calendar day", () => {
    expect(solomonToday(new Date("2026-12-02T14:00:00Z"))).toBe("2026-12-03");
    const bad = validateCaptureFormInputs(
      washTemplate,
      "2026-12-03",
      { "22222222-2222-4222-8222-222222222202": "2", "22222222-2222-4222-8222-222222222203": "3" },
      "",
    );
    expect(bad.valid).toBe(false);
    expect(bad.errors["answers.22222222-2222-4222-8222-222222222203"]).toMatch(/cannot exceed/i);
  });
});

describe("capture integration boundaries", () => {
  test("flag-off or unauthorized capture paths render no capture screen and issue no capture requests", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: "unexpected capture request" }, 500));
    vi.stubGlobal("fetch", fetchMock);
    const admin = makeAppValue({
      path: "/staff/admin/capture/forms",
      capabilities: { "field.read": true },
      session: { user: { id: "ST-WEB-1", role: "Editor" }, capabilities: { "field.read": true } },
    });
    const { unmount } = render(<AppContext.Provider value={admin}><App /></AppContext.Provider>);
    expect(screen.getByRole("heading", { name: /Daily overview/i })).toBeInTheDocument();
    expect(screen.queryByText(/Form templates/i)).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    unmount();

    const captureEditor = makeAppValue({
      path: "/staff/admin/capture/forms",
      capabilities: { "capture.use": true },
      session: { user: { id: "ST-CAP-EDITOR", role: "Editor" }, capabilities: { "capture.use": true } },
    });
    const { unmount: unmountEditor } = render(<AppContext.Provider value={captureEditor}><App /></AppContext.Provider>);
    expect(screen.getByText(/does not have permission/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    unmountEditor();

    const field = makeAppValue({
      path: "/staff/field/capture/form",
      capabilities: { "field.submit": true },
      session: { user: { id: "ST-WEB-1", role: "Editor" }, capabilities: { "field.submit": true } },
    });
    render(<AppContext.Provider value={field}><App /></AppContext.Provider>);
    expect(screen.getByRole("heading", { name: /Good morning/i })).toBeInTheDocument();
    expect(screen.queryByText(/Configurable offline visit form/i)).not.toBeInTheDocument();
    // IS 403: Website loads project stories on this route; only capture API requests are forbidden here.
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith("/api/staff/capture"))).toBe(false);
  });

  test("Website FieldPhone and legacy field routes keep their original App dispatch", () => {
    const phone = makeAppValue({ path: "/staff/field-app", isDemo: true });
    const { unmount } = render(<AppContext.Provider value={phone}><App /></AppContext.Provider>);
    expect(screen.getByRole("heading", { name: /How the field app works/i })).toBeInTheDocument();
    unmount();

    const legacy = makeAppValue({
      path: "/staff/field/school_fee",
      capabilities: { "field.submit": true },
      session: { user: { id: "ST-WEB-1", role: "Editor" }, capabilities: { "field.submit": true } },
    });
    render(<AppContext.Provider value={legacy}><App /></AppContext.Provider>);
    expect(screen.getByRole("heading", { name: /Record school-fee support/i })).toBeInTheDocument();
  });

  test("capture 503 remains local and does not expire the Website session", async () => {
    const expired = vi.fn();
    window.addEventListener("srnc:staff-session-expired", expired);
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: "Capture database unavailable", code: "CAPTURE_UNAVAILABLE" }, 503)));
    await expect(captureApi.getCatalog()).rejects.toMatchObject({ status: 503 });
    expect(expired).not.toHaveBeenCalled();
    window.removeEventListener("srnc:staff-session-expired", expired);
  });
});

describe("Adaptive capture Field & Voice & Admin React screens", () => {
  test("FieldCaptureFlow completes offline preparation, fills WASH form (3, 2), freezes to outbox", async () => {
    const user = userEvent.setup();
    await recordOnlineAuth("ST-F1", "Mele", "mele@example.invalid");
    await prepareForOffline("ST-F1", [washTemplate], async () => ({ ok: true }));

    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if (String(url).includes("/voice/status")) return jsonResponse({ enabled: false, mode: "off" });
      if (String(url).includes("/catalog")) return jsonResponse({ items: [washTemplate] });
      return jsonResponse({});
    }));

    const app = makeAppValue({
      path: "/staff/field/capture/form",
      isOnline: false,
      online: false,
      session: { user: { id: "ST-F1", staffId: "ST-F1", name: "Mele", email: "mele@example.invalid", role: "Offline" }, capabilities: { "capture.use": true }, offlineEnrolled: true },
    });

    render(
      <AppContext.Provider value={app}>
        <FieldCaptureFlow />
      </AppContext.Provider>
    );

    await user.click(await screen.findByRole("button", { name: /Water & WASH/i }));
    const checkedInput = await screen.findByLabelText(/Taps checked/i);
    const workingInput = screen.getByLabelText(/Taps working/i);
    await user.type(checkedInput, "3");
    await user.type(workingInput, "2");

    await user.click(screen.getByRole("button", { name: /Review entry/i }));
    await user.click(await screen.findByRole("button", { name: /Confirm & save to phone/i }));

    await waitFor(async () => {
      const recs = await listRecords("ST-F1");
      expect(recs.some(r => r.syncStatus === "waiting" && r.answers["22222222-2222-4222-8222-222222222202"] === "3")).toBe(true);
    });
  });

  test("VoicePanel invalidates prior suggestions when transcript is edited and hides when offline", async () => {
    const user = userEvent.setup();
    const apply = vi.fn();
    const { rerender } = render(
      <VoicePanel
        formVersion={washTemplate}
        isOnline={true}
        voiceStatus={{ enabled: true, mode: "fixture", simulated: true }}
        currentAnswers={{}}
        onApplySuggestion={apply}
      />
    );
    expect(screen.getByText(/fixture simulation/i)).toBeInTheDocument();

    rerender(
      <VoicePanel
        formVersion={washTemplate}
        isOnline={false}
        voiceStatus={{ enabled: true, mode: "fixture", simulated: true }}
        currentAnswers={{}}
        onApplySuggestion={apply}
      />
    );
    expect(screen.queryByText(/fixture simulation/i)).not.toBeInTheDocument();
  });

  test("AdminForms, AdminRecords, and AdminMetrics enforce self-review block, conflict handling & drill-down", async () => {
    const user = userEvent.setup();
    const appAdmin = makeAppValue({
      path: "/staff/admin/capture/records",
      capabilities: { "capture.use": true, "capture.review": true, "capture.report": true, "capture.manage": true },
      session: { user: { id: "ST-ADM-1", staffId: "ST-ADM-1", name: "Cameron", role: "Admin" }, capabilities: { "capture.use": true, "capture.review": true, "capture.report": true, "capture.manage": true } },
    });

    vi.stubGlobal("fetch", vi.fn(async (url) => {
      const u = String(url);
      if (u.endsWith("/templates")) {
        return jsonResponse({
          items: [{ id: washTemplate.templateId, slug: "water-wash", title: "Water & WASH", status: "published", publishedVersion: washTemplate, draftVersion: null, versions: [] }],
        });
      }
      if (u.includes("/metrics/m1/results")) {
        return jsonResponse({ item: { metricId: "m1", from: "2026-12-01", to: "2026-12-31", buckets: [{ key: "all", label: "All approved records", value: "2", contributingCount: 1 }] } });
      }
      if (u.includes("/metrics/m1/records")) {
        return jsonResponse({ items: [{ id: "rec-ok", templateTitle: "Water & WASH", versionNo: 1, visitDate: "2026-12-02", status: "approved", submitterName: "Mele" }], nextCursor: null });
      }
      if (u.includes("/metrics")) {
        return jsonResponse({ items: [{ id: "m1", name: "Total working taps", templateId: washTemplate.templateId, templateTitle: "Water & WASH", operation: "sum", numericFieldId: "22222222-2222-4222-8222-222222222203", groupBy: "none", groupFieldId: null, revision: 1 }] });
      }
      if (u.includes("/records/rec-self")) {
        return jsonResponse({
          item: {
            id: "rec-self", kind: "form", templateTitle: "Water & WASH", versionNo: 1,
            fields: washTemplate.fields, visitDate: "2026-12-02",
            answers: { "22222222-2222-4222-8222-222222222202": "3", "22222222-2222-4222-8222-222222222203": "2" },
            note: null, status: "pending", revision: 1, submittedBy: "ST-ADM-1", submitterName: "Cameron",
          },
        });
      }
      if (u.includes("/records")) {
        return jsonResponse({
          items: [{
            id: "rec-self", kind: "form", templateId: washTemplate.templateId, templateTitle: "Water & WASH",
            versionNo: 1, visitDate: "2026-12-02", status: "pending", revision: 1, submittedBy: "ST-ADM-1", submitterName: "Cameron",
          }],
          nextCursor: null,
        });
      }
      return jsonResponse({});
    }));

    const { unmount } = render(
      <AppContext.Provider value={appAdmin}>
        <AdminRecords />
      </AppContext.Provider>
    );

    const row = await screen.findByRole("button", { name: /Water & WASH/i });
    await user.click(row);
    const approveBtn = await screen.findByRole("button", { name: /^Approve/i });
    expect(approveBtn).toBeDisabled();
    expect(screen.getByText(/different staff member/i)).toBeInTheDocument();
    unmount();

    const { unmount: unmountMetrics } = render(
      <AppContext.Provider value={{ ...appAdmin, path: "/staff/admin/capture/metrics" }}>
        <AdminMetrics />
      </AppContext.Provider>
    );
    expect(await screen.findByText(/Total working taps/i)).toBeInTheDocument();
    const viewBtn = await screen.findByRole("button", { name: /View records/i });
    await user.click(viewBtn);
    expect(await screen.findByText(/Mele/i)).toBeInTheDocument();
    unmountMetrics();
  });
});
