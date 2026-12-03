// Production-adapter UI tests for sessions, capabilities, review, consent, staff changes, and recovery.
import React from "react";
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../src/App.jsx";
import { AppProvider } from "../src/context.jsx";
import { createMockStaffServer, makeFeeRecord } from "./mock-staff-server.js";

let mock;
const mount = () => render(<AppProvider><App /></AppProvider>);
const setPage = (path) => window.history.replaceState({}, "", path);
const staffSession = (capabilities) => ({
  user: { id: "fictional-staff", name: "Mele L.", email: "mele@example.invalid" },
  capabilities,
});
const makeConsentedContent = () => ({
  id: "content-publish-fictional-01",
  type: "Story",
  title: "Fictional community garden skills day",
  body: "A fictional story about neighbors sharing practical growing skills.",
  status: "draft",
  source: "editorial",
  consent: {
    story: true,
    people: [{ reference: "PRIVATE-PERSON-TEST-ONLY-01", isChild: true, consent: true, guardianConsent: true }],
  },
  privateEvidence: [{ name: "PRIVATE-EVIDENCE-TEST-ONLY.png", blob: "fictional-private-test-bytes" }],
});

beforeAll(async () => { mock = await createMockStaffServer(); });
afterAll(async () => { await mock.close(); });
beforeEach(() => {
  mock.reset();
  vi.stubGlobal("fetch", mock.fetch);
  setPage("/staff/admin");
});

describe("production session, read authorization, and truthful counts", () => {
  it("does not read protected collections or show made-up zero counts without capabilities", async () => {
    mock.reset({ session: { email: "mele@example.invalid", name: "Mele L." } });
    const user = userEvent.setup();
    mount();

    expect(await screen.findByRole("heading", { name: "Daily overview" })).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(4);
    expect(screen.getByRole("link", { name: /Field submissions/ })).toHaveTextContent("—");
    expect(screen.getByRole("link", { name: /Inquiries/ })).toHaveTextContent("—");
    expect(mock.state.calls.map(({ method, path }) => method + " " + path)).toEqual(["GET /auth/me"]);

    await user.click(screen.getByRole("link", { name: /Field submissions/ }));
    expect(await screen.findByText(/does not have permission to view this section/i)).toBeInTheDocument();
    expect(mock.state.calls.some(({ path }) => path.startsWith("/api/mock/"))).toBe(false);
  });

  it("shows unavailable instead of zero when an authorized collection read fails", async () => {
    mock.reset({
      session: staffSession({ "field.read": true }),
      nextFieldReadStatus: 403,
    });
    mount();

    expect(await screen.findByRole("heading", { name: "Daily overview" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Awaiting review/ })).toHaveTextContent("—");
    expect(screen.getByRole("link", { name: /Field submissions/ })).toHaveTextContent("—");
    expect(await screen.findByText(/does not have permission for this action/i)).toBeInTheDocument();
    expect(mock.state.calls.filter(({ path }) => path === "/api/mock/field")).toHaveLength(1);
  });

  it("uses the same authorized field feed for the pending metric and queue and disables ungranted review", async () => {
    mock.reset({
      session: staffSession({ "field.read": true }),
      fieldEntries: [makeFeeRecord()],
    });
    const user = userEvent.setup();
    mount();

    expect(await screen.findByRole("link", { name: /Awaiting review/ })).toHaveTextContent("1");
    await user.click(screen.getByRole("link", { name: /Field submissions/ }));
    expect(await screen.findByText("Term 2 school-fee support")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /Term 2 school-fee support/ }));
    expect(await screen.findByRole("button", { name: "Approve submission" })).toBeDisabled();
    expect(mock.state.calls.filter(({ method, path }) => method === "GET" && path === "/api/mock/field")).toHaveLength(1);
    expect(mock.state.calls.some(({ path }) => path.includes("/evidence"))).toBe(false);
  });
});

describe("review decision flows", () => {
  it("waits for service acknowledgments before saving, publishing, or withdrawing eligible fictional content", async () => {
    const original = makeConsentedContent();
    mock.reset({
      session: staffSession({ "content.read": true, "content.edit": true, "content.publish": true }),
      content: [original],
      holdNextContentPatch: true,
    });
    const user = userEvent.setup();
    setPage(`/staff/admin/content/${original.id}`);
    mount();

    expect(await screen.findByRole("heading", { name: original.title })).toBeInTheDocument();
    const contentReads = () => mock.state.calls.filter(({ method, path }) => method === "GET" && path === "/api/mock/content").length;
    expect(contentReads()).toBe(1);
    expect(screen.queryByText(/Guardian consent is missing/i)).not.toBeInTheDocument();
    const copy = screen.getByLabelText("Public copy");
    await user.clear(copy);
    await user.type(copy, "Updated fictional copy approved for sharing.");
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => expect(mock.state.pendingContentPatch?.changes.body).toBe("Updated fictional copy approved for sharing."));
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.queryByText("Draft saved.")).not.toBeInTheDocument();
    expect(mock.state.content[0].body).toBe(original.body);
    mock.releaseContentPatch(200);
    expect(await screen.findByText("Draft saved.")).toBeInTheDocument();
    await waitFor(() => expect(mock.state.content[0].body).toBe("Updated fictional copy approved for sharing."));
    expect(contentReads()).toBe(2);

    await user.click(screen.getByRole("button", { name: "Preview draft" }));
    const preview = await screen.findByRole("article");
    expect(preview).toHaveTextContent("Updated fictional copy approved for sharing.");
    expect(preview).not.toHaveTextContent("PRIVATE-PERSON-TEST-ONLY-01");
    expect(preview).not.toHaveTextContent("PRIVATE-EVIDENCE-TEST-ONLY.png");

    mock.state.holdNextContentPatch = true;
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(mock.state.pendingContentPatch?.changes.status).toBe("published"));
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(mock.state.content[0].status).toBe("draft");
    expect(screen.queryByText("Publication state updated by the content service.")).not.toBeInTheDocument();
    mock.releaseContentPatch(200);
    expect(await screen.findByText("Publication state updated by the content service.")).toBeInTheDocument();
    expect(await screen.findByText("Published")).toBeInTheDocument();
    await waitFor(() => expect(mock.state.content[0].status).toBe("published"));
    expect(contentReads()).toBe(3);

    mock.state.holdNextContentPatch = true;
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(mock.state.pendingContentPatch?.changes.status).toBe("withdrawn"));
    expect(screen.getByText("Published")).toBeInTheDocument();
    expect(mock.state.content[0].status).toBe("published");
    expect(screen.queryByText("Content withdrawal saved.")).not.toBeInTheDocument();
    mock.releaseContentPatch(200);
    expect(await screen.findByText("Content withdrawal saved.")).toBeInTheDocument();
    expect(await screen.findByText("Withdrawn")).toBeInTheDocument();
    await waitFor(() => expect(mock.state.content[0].status).toBe("withdrawn"));
    expect(contentReads()).toBe(4);
    expect(mock.state.contentUpdates.map(({ changes }) => changes.status)).toEqual(["draft", "published", "withdrawn"]);
  });

  it("does not claim publication when the content service denies the fictional update", async () => {
    const original = makeConsentedContent();
    mock.reset({
      session: staffSession({ "content.read": true, "content.publish": true }),
      content: [original],
      nextContentPatchStatus: 403,
    });
    const user = userEvent.setup();
    setPage(`/staff/admin/content/${original.id}`);
    mount();

    await user.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/does not have permission for this action/i)).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.queryByText("Publication state updated by the content service.")).not.toBeInTheDocument();
    expect(mock.state.content[0].status).toBe("draft");
    expect(mock.state.contentPatchCalls).toHaveLength(1);
    expect(mock.state.contentUpdates).toHaveLength(0);
  });

  it("does not claim withdrawal when the service denies it", async () => {
    const published = { ...makeConsentedContent(), status: "published" };
    mock.reset({
      session: staffSession({ "content.read": true, "content.publish": true }),
      content: [published],
      nextContentPatchStatus: 403,
    });
    const user = userEvent.setup();
    setPage(`/staff/admin/content/${published.id}`);
    mount();

    await user.click(await screen.findByRole("button", { name: "Withdraw" }));
    expect(await screen.findByText(/does not have permission for this action/i)).toBeInTheDocument();
    expect(screen.getByText("Published")).toBeInTheDocument();
    expect(screen.queryByText("Content withdrawal saved.")).not.toBeInTheDocument();
    expect(mock.state.content[0].status).toBe("published");
    expect(mock.state.contentPatchCalls).toHaveLength(1);
    expect(mock.state.contentUpdates).toHaveLength(0);
  });

  it("clears protected content when a publication request expires the session", async () => {
    const original = makeConsentedContent();
    mock.reset({
      session: staffSession({ "content.read": true, "content.publish": true }),
      content: [original],
      nextContentPatchStatus: 401,
    });
    const user = userEvent.setup();
    setPage(`/staff/admin/content/${original.id}`);
    mount();

    await user.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByRole("heading", { name: "Please sign in to continue." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to staff sign-in" })).toHaveAttribute("href", "/staff/sign-in");
    expect(screen.getByRole("link", { name: "Go to the public website" })).toHaveAttribute("href", "/");
    expect(screen.queryByText(original.title)).not.toBeInTheDocument();
    expect(screen.queryByText("Publication state updated by the content service.")).not.toBeInTheDocument();
    expect(mock.state.content[0].status).toBe("draft");
    expect(mock.state.contentPatchCalls).toHaveLength(1);
    expect(mock.state.contentUpdates).toHaveLength(0);
  });

  it("opens and closes a private draft preview without exposing evidence or bypassing consent", async () => {
    const privateEvidence = "PRIVATE-RECEIPT-DO-NOT-RENDER.png";
    mock.reset({
      session: staffSession({ "content.read": true, "content.publish": true }),
      content: [{
        id: "content-preview-fictional-01",
        type: "Story",
        title: "Fictional school garden draft",
        body: "Neighbors shared practical growing skills in a fictional workshop.",
        status: "draft",
        source: "editorial",
        consent: { story: true, people: [{ reference: "PRIVATE-PERSON-09", isChild: true, consent: true, guardianConsent: false }] },
        privateEvidence: [{ name: privateEvidence, blob: "fictional-private-image-bytes" }],
      }],
    });
    const user = userEvent.setup();
    setPage("/staff/admin/content/content-preview-fictional-01");
    const view = mount();

    expect(await screen.findByRole("heading", { name: "Fictional school garden draft" })).toBeInTheDocument();
    expect(await screen.findByText(/Guardian consent is missing/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Preview draft" }));
    let preview = await screen.findByRole("article");
    expect(preview).toHaveTextContent("Fictional school garden draft");
    expect(preview).toHaveTextContent("Neighbors shared practical growing skills in a fictional workshop.");
    expect(preview).not.toHaveTextContent(privateEvidence);
    expect(preview).not.toHaveTextContent("PRIVATE-PERSON-09");
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Close preview" }));
    expect(view.container.querySelector(".private-preview")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(mock.state.updates).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Preview draft" }));
    preview = await screen.findByRole("article");
    expect(preview).toHaveTextContent("Fictional school garden draft");
    expect(mock.state.updates).toHaveLength(0);
  });

  it("keeps inquiry export and publishing unavailable without their mutation capabilities", async () => {
    mock.reset({
      session: staffSession({ "inquiry.read": true, "content.read": true }),
      inquiries: [{ id: "inq-fictional-01", kind: "School fees", subject: "Term support partnership", organization: "Gizo Learning Trust", pillar: "School access", location: "Gizo Island", owner: "Mele L.", status: "awaiting_response", createdAt: "2026-11-30T09:00:00.000Z", message: "We would like to discuss fictional fee support." }],
      content: [{ id: "content-fictional-01", type: "Story", title: "A school day in Gizo", body: "Fictional editorial draft.", status: "draft", consent: { story: false, people: [{ name: "Fictional student", isChild: true, consent: true, guardianConsent: false }] } }],
    });
    const user = userEvent.setup();
    setPage("/staff/admin/inquiries");
    mount();

    expect(await screen.findByText("Term support partnership")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
    await user.click(screen.getByRole("link", { name: /Website content/ }));
    await user.click(await screen.findByRole("link", { name: /A school day in Gizo/ }));
    expect(await screen.findByText(/Guardian consent is missing/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(mock.state.calls.filter(({ method }) => method === "PATCH")).toHaveLength(0);
  });

  it("refreshes the metric and public result after an authorized, consented approval", async () => {
    mock.reset({
      session: staffSession({ "field.read": true, "field.review": true, "results.read": true }),
      fieldEntries: [makeFeeRecord()],
    });
    const user = userEvent.setup();
    setPage("/staff/admin/field/fee-fictional-01");
    mount();

    await user.click(await screen.findByRole("button", { name: "Approve submission" }));
    expect(await screen.findByText("Approval decision saved by the review service.")).toBeInTheDocument();
    expect(await screen.findByText("Approved")).toBeInTheDocument();
    expect(mock.state.updates[0].changes).toMatchObject({
      status: "approved",
      approvedPublicly: true,
      review: { action: "approved", reason: null },
    });

    await user.click(screen.getByRole("link", { name: /Overview/ }));
    expect(await screen.findByRole("link", { name: /Awaiting review/ })).toHaveTextContent("0");
    expect(screen.getByRole("link", { name: /Verified records/ })).toHaveTextContent("1");
    expect(document.querySelector('.metric-card[href="/staff/admin/results"] strong')).toHaveTextContent("1");
    await user.click(screen.getByRole("link", { name: /Field submissions/ }));
    expect(await screen.findByText("No matching field entries")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Field submissions/ })).toHaveTextContent("0");
  });

  it("blocks sharing without consent and requires a reason to reject", async () => {
    const record = makeFeeRecord({
      id: "fee-no-consent",
      title: "Consent follow-up required",
      consent: { participant: false, guardian: false, publicShare: true },
      involvesChild: true,
    });
    mock.reset({
      session: staffSession({ "field.read": true, "field.review": true, "results.read": true }),
      fieldEntries: [record],
    });
    const user = userEvent.setup();
    setPage("/staff/admin/field/fee-no-consent");
    mount();

    expect(await screen.findByRole("button", { name: "Approve submission" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Reject with reason" }));
    const saveReject = screen.getByRole("button", { name: "Save rejection" });
    expect(saveReject).toBeDisabled();
    await user.type(screen.getByLabelText(/Reason for rejection/), "Please verify the guardian consent record.");
    expect(saveReject).toBeEnabled();
    await user.click(saveReject);

    await screen.findByRole("heading", { name: "Submissions" });
    expect(mock.state.updates[0].changes).toMatchObject({
      status: "rejected",
      approvedPublicly: false,
      review: { action: "rejected", reason: "Please verify the guardian consent record." },
    });
    expect(mock.state.publicResults).toHaveLength(0);
  });

  it("does not claim success when the review service denies the decision", async () => {
    mock.reset({
      session: staffSession({ "field.read": true, "field.review": true }),
      fieldEntries: [makeFeeRecord()],
      nextPatchStatus: 403,
    });
    const user = userEvent.setup();
    setPage("/staff/admin/field/fee-fictional-01");
    mount();
    await user.click(await screen.findByRole("button", { name: "Approve submission" }));

    expect(await screen.findByText(/does not have permission for this action/i)).toBeInTheDocument();
    expect(screen.getByText("Pending review")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve submission" })).toBeEnabled();
    expect(screen.queryByText("Approval decision saved by the review service.")).not.toBeInTheDocument();
    expect(mock.state.updates).toHaveLength(0);
  });

  it("clears protected staff data when a review request returns 401", async () => {
    mock.reset({
      session: staffSession({ "field.read": true, "field.review": true }),
      fieldEntries: [makeFeeRecord()],
      nextPatchStatus: 401,
    });
    const user = userEvent.setup();
    setPage("/staff/admin/field/fee-fictional-01");
    mount();
    await user.click(await screen.findByRole("button", { name: "Approve submission" }));

    expect(await screen.findByRole("heading", { name: "Please sign in to continue." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to staff sign-in" })).toHaveAttribute("href", "/staff/sign-in");
    expect(screen.getByRole("link", { name: "Go to the public website" })).toHaveAttribute("href", "/");
    expect(screen.queryByText("Term 2 school-fee support")).not.toBeInTheDocument();
  });
});

describe('Admin staff management and assigned inquiry controls', () => {
  it('shows the Admin form and submits required staff details', async () => {
    mock.reset({ session: staffSession({ 'staff.manage': true }) });
    const people = []; const writes = [];
    vi.stubGlobal('fetch', async (url, options = {}) => {
      if (url === '/api/staff/users') {
        if (options.method === 'POST') {
          const body = JSON.parse(options.body); writes.push(body);
          people.push({ ...body, id: 'ST101', password: undefined });
          return { ok: true, status: 201, json: async () => ({ id: 'ST101' }) };
        }
        return { ok: true, status: 200, json: async () => ({ items: people }) };
      }
      return mock.fetch(url, options);
    });
    setPage('/staff/admin/staff'); const user = userEvent.setup(); mount();
    expect(await screen.findByRole('heading', { name: 'Staff management' })).toBeInTheDocument();
    expect(screen.getByLabelText('Password *')).toBeRequired();
    await user.type(screen.getByLabelText('First name *'), 'Fictional');
    await user.type(screen.getByLabelText('Last name'), 'Officer');
    await user.type(screen.getByLabelText('Email *'), 'officer@example.invalid');
    await user.selectOptions(screen.getByLabelText('Role *'), 'Editor');
    await user.type(screen.getByLabelText('Password *'), 'Fictional-test-password-123');
    await user.click(screen.getByRole('button', { name: 'Create staff member', exact: true }));
    expect(await screen.findByText('Staff member created. ID: ST101')).toBeInTheDocument();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ firstName: 'Fictional', email: 'officer@example.invalid', role: 'Editor', active: true });
    expect(screen.getByLabelText('Password *')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Edit Fictional Officer' }));
    expect(screen.getByLabelText('New password (leave blank to keep current password)')).not.toBeRequired();
    expect(screen.getByText('Staff ID: ST101')).toBeInTheDocument();
  });

  it('hides staff management and blocks its direct route for an Editor', async () => {
    mock.reset({ session: staffSession({ 'inquiry.read': true, 'inquiry.owned.update': true }) });
    setPage('/staff/admin/staff'); mount();
    expect(await screen.findByText('Access unavailable.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Staff management/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Password *')).not.toBeInTheDocument();
    expect(mock.state.calls.some(call => call.path === '/api/staff/users')).toBe(false);
  });

  it.each([['fictional-staff', true], ['another-staff', false]])('allows follow-up only when the Editor owns the inquiry (%s)', async (ownerId, allowed) => {
    mock.reset({ session: staffSession({ 'inquiry.read': true, 'inquiry.owned.update': true }),
      inquiries: [{ id: 'owned-check', ownerId, subject: 'Fictional inquiry', organization: 'Fictional partner',
        kind: 'Volunteer', owner: 'Fictional owner', status: 'awaiting_response', createdAt: '2026-12-02T10:00:00Z',
        message: 'Fictional test message', location: 'Fictional location', pillar: 'Education' }] });
    setPage('/staff/admin/inquiries/owned-check'); mount();
    const button = await screen.findByRole('button', { name: 'Mark responded' });
    if (allowed) expect(button).toBeEnabled(); else expect(button).toBeDisabled();
  });

  // IS 403: test only fictional reviewed text and keep AI triage advisory to existing follow-up.
  it('requires explicit analysis, then shows saved advisory triage after reload', async () => {
    mock.reset({ session: staffSession({ 'inquiry.read': true, 'inquiry.owned.update': true }),
      inquiries: [{ id: 'triage-check', ownerId: 'fictional-staff', subject: 'Fictional inquiry', organization: 'Fictional partner', kind: 'Donation', owner: 'Fictional owner', status: 'awaiting_response', createdAt: '2026-12-02T10:00:00Z', message: 'A fictional request for school support.' }] });
    setPage('/staff/admin/inquiries/triage-check'); const user = userEvent.setup(); mount();
    expect(await screen.findByRole('heading', { name: 'Inquiry triage suggestions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze with Jev' })).toBeDisabled();
    await user.type(screen.getByLabelText(/De-identified excerpt/), 'Fictional school support request.');
    expect(screen.getByText('Text that will be analyzed:').parentElement).toHaveTextContent('Fictional school support request.');
    await user.click(screen.getByRole('button', { name: 'Analyze with Jev' }));
    expect(await screen.findByText(/donation \(90% confidence\)/)).toBeInTheDocument();
    expect(mock.state.triageText).toBe('Fictional school support request.');
  });

  it('keeps follow-up available when triage is unavailable', async () => {
    mock.reset({ session: staffSession({ 'inquiry.read': true, 'inquiry.owned.update': true }), triageStatus: 503,
      inquiries: [{ id: 'triage-offline', ownerId: 'fictional-staff', subject: 'Fictional inquiry', organization: 'Fictional partner', kind: 'Other', owner: 'Fictional owner', status: 'awaiting_response', createdAt: '2026-12-02T10:00:00Z', message: 'Fictional message' }] });
    setPage('/staff/admin/inquiries/triage-offline'); const user = userEvent.setup(); mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Triage unavailable');
    expect(screen.getByRole('button', { name: 'Mark responded' })).toBeEnabled();
    await user.type(screen.getByLabelText(/De-identified excerpt/), 'Fictional follow-up request');
    await user.click(screen.getByRole('button', { name: 'Analyze with Jev' }));
    expect(await screen.findByText(/donation \(90% confidence\)/)).toBeInTheDocument();
  });

  it('renders cached triage from the server on a later visit', async () => {
    mock.reset({ session: staffSession({ 'inquiry.read': true, 'inquiry.owned.update': true }),
      triage: { 'triage-saved': { source: 'TypeSafe Jev', model: 'jev-test', inquiryType: { suggestion: 'donation', confidence: .9 }, program: { suggestion: 'education', confidence: .8 }, priority: { suggestion: 1.25, confidence: .7 }, spam: .02, analyzedAt: '2026-12-03T12:00:00.000Z' } },
      inquiries: [{ id: 'triage-saved', ownerId: 'fictional-staff', subject: 'Fictional inquiry', organization: 'Fictional partner', kind: 'Donation', owner: 'Fictional owner', status: 'awaiting_response', createdAt: '2026-12-02T10:00:00Z', message: 'Fictional message' }] });
    setPage('/staff/admin/inquiries/triage-saved'); mount();
    expect(await screen.findByText(/donation \(90% confidence\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Analyze with Jev' })).not.toBeInTheDocument();
  });
});

describe('Agreed assignment and independent review policy', () => {
  const ownedInquiry = () => ({ id: 'policy-owned', ownerId: 'fictional-staff', subject: 'Fictional inquiry',
    organization: 'Fictional partner', kind: 'Volunteer', owner: 'Fictional Editor',
    status: 'awaiting_response', createdAt: '2026-12-02T10:00:00Z', message: 'Fictional message' });

  it('lets the assigned Editor request removal without exposing owner changes', async () => {
    mock.reset({ session: staffSession({ 'inquiry.read': true, 'inquiry.owned.update': true, 'inquiry.removal.request': true }), inquiries: [ownedInquiry()] });
    const calls = [];
    vi.stubGlobal('fetch', async (url, options = {}) => {
      if (url.endsWith('/notifications')) return { ok: true, status: 200, json: async () => ({ items: [] }) };
      if (url.endsWith('/removal-request')) {
        calls.push({ url, body: JSON.parse(options.body) });
        mock.state.inquiries[0].removalRequestedAt = '2026-12-02T12:00:00Z';
        return { ok: true, status: 201, json: async () => ({ requested: true }) };
      }
      return mock.fetch(url, options);
    });
    setPage('/staff/admin/inquiries/policy-owned'); const user = userEvent.setup(); mount();
    await screen.findByRole('heading', { name: 'Your assignment' });
    expect(screen.queryByLabelText('Staff member')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save assignment' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Reason for removal (optional)'), 'Fictional availability change');
    await user.click(screen.getByRole('button', { name: 'Request removal from inquiry' }));
    expect(await screen.findByText('Removal requested. You remain responsible until an Admin removes or reassigns you.')).toBeInTheDocument();
    expect(calls).toHaveLength(1);
    expect(calls[0].body.reason).toBe('Fictional availability change');
    expect(mock.state.inquiries[0].ownerId).toBe('fictional-staff');
  });

  it('shows pending requests to Admins and allows explicit owner removal', async () => {
    mock.reset({ session: staffSession({ 'inquiry.read': true, 'inquiry.update': true, 'inquiry.assign': true }),
      inquiries: [{ ...ownedInquiry(), removalRequestedAt: '2026-12-02T12:00:00Z' }] });
    const changes = []; let pending = [{ id: 'request-1', staffId: 'fictional-staff', reason: 'Unavailable', requestedAt: '2026-12-02T12:00:00Z' }];
    vi.stubGlobal('fetch', async (url, options = {}) => {
      if (url.endsWith('/notifications')) return { ok: true, status: 200, json: async () => ({ items: [] }) };
      if (url === '/api/staff/assignable-staff') return { ok: true, status: 200, json: async () => ({ items: [] }) };
      if (url.endsWith('/removal-requests')) return { ok: true, status: 200, json: async () => ({ items: pending }) };
      if (url.endsWith('/assign')) {
        changes.push(JSON.parse(options.body)); pending = [];
        mock.state.inquiries[0].ownerId = null; mock.state.inquiries[0].removalRequestedAt = null;
        return { ok: true, status: 204 };
      }
      return mock.fetch(url, options);
    });
    setPage('/staff/admin/inquiries/policy-owned'); const user = userEvent.setup(); mount();
    expect(await screen.findByText('Unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove current owner' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove current owner' })).not.toBeInTheDocument());
    expect(changes).toEqual([{ staffId: null }]);
  });

  it('lets an Admin review their own field submission', async () => {
    const entry = { ...makeFeeRecord(), submittedBy: 'fictional-staff' };
    mock.reset({ session: staffSession({ 'field.read': true, 'field.review': true }), fieldEntries: [entry] });
    setPage('/staff/admin/field/' + entry.id); mount();
    expect(await screen.findByRole('button', { name: 'Approve submission' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Reject with reason' })).toBeEnabled();
  });

  it('keeps review disabled for accounts without the review capability', async () => {
    const entry = { ...makeFeeRecord(), submittedBy: 'fictional-staff' };
    mock.reset({ session: staffSession({ 'field.read': true }), fieldEntries: [entry] });
    setPage('/staff/admin/field/' + entry.id); mount();
    expect(await screen.findByRole('button', { name: 'Approve submission' })).toBeDisabled();
    expect(screen.getByText(/An Admin must approve it/)).toBeInTheDocument();
  });
});

it('shows Viewers inquiry counts without rendering contact details', async () => {
  mock.reset({ session: { user: { id: 'viewer', name: 'Fictional Viewer', email: 'viewer@example.invalid', role: 'Viewer' }, capabilities: { 'inquiry.read': true } } });
  vi.stubGlobal('fetch', async (url, options) => {
    if (url === '/api/mock/inquiries') return { ok: true, status: 200, json: async () => ({ items: [], summary: { total: 23, awaitingResponse: 7 } }) };
    return mock.fetch(url, options);
  });
  setPage('/staff/admin/inquiries'); mount();
  expect(await screen.findByRole('heading', { name: 'Inquiry summary' })).toBeInTheDocument();
  expect(screen.getByText('Total inquiries: 23')).toBeInTheDocument();
  expect(screen.getByText('Awaiting response: 7')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Download.*CSV/ })).not.toBeInTheDocument();
});

describe('Staff save validation and recovery', () => {
  async function fillStaff(user) {
    await user.type(screen.getByLabelText('First name *'), 'Fictional');
    await user.type(screen.getByLabelText('Email *'), 'validation@example.invalid');
    await user.selectOptions(screen.getByLabelText('Role *'), 'Editor');
    await user.type(screen.getByLabelText('Password *'), 'Fictional-password-2026');
  }
  function staffPage(handler) {
    mock.reset({ session: staffSession({ 'staff.manage': true }) });
    vi.stubGlobal('fetch', async (url, options = {}) => url === '/api/staff/users' ? handler(options) : mock.fetch(url, options));
    setPage('/staff/admin/staff'); mount();
  }
  it('preserves entered values and associates a server email error with its field', async () => {
    staffPage(options => options.method === 'POST'
      ? { ok: false, status: 409, json: async () => ({ error: 'That email address is already in use.', fields: { email: 'Use a different email address.' } }) }
      : { ok: true, status: 200, json: async () => ({ items: [] }) });
    const user = userEvent.setup(); await screen.findByRole('heading', { name: 'Staff management' });
    await fillStaff(user); await user.click(screen.getByRole('button', { name: 'Create staff member' }));
    expect(await screen.findByText('Use a different email address.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email *')).toHaveAttribute('aria-invalid','true');
    expect(screen.getByLabelText('Email *')).toHaveAttribute('aria-describedby','staff-email-error');
    expect(screen.getByLabelText('First name *')).toHaveValue('Fictional');
    expect(screen.getByLabelText('Password *')).toHaveValue('Fictional-password-2026');
    expect(screen.queryByText(/Staff member created/)).not.toBeInTheDocument();
  });
  it('distinguishes a confirmed save from a failed list refresh and supports refresh without resubmitting', async () => {
    let reads = 0; let writes = 0;
    staffPage(options => {
      if (options.method === 'POST') { writes++; return { ok: true, status: 201, json: async () => ({ id:'ST200' }) }; }
      reads++;
      return reads === 2 ? { ok:false,status:503,json:async()=>({error:'List temporarily unavailable.'}) }
        : {ok:true,status:200,json:async()=>({items:[]})};
    });
    const user=userEvent.setup(); await screen.findByRole('heading',{name:'Staff management'});
    await fillStaff(user); await user.click(screen.getByRole('button',{name:'Create staff member'}));
    expect(await screen.findByText(/record was saved, but the list could not refresh/)).toBeInTheDocument();
    expect(screen.getByText('Staff member created. ID: ST200')).toBeInTheDocument();
    expect(screen.getByLabelText('First name *')).toHaveValue('');
    await user.click(screen.getByRole('button',{name:'Refresh staff list'}));
    await waitFor(()=>expect(screen.queryByText(/record was saved, but the list could not refresh/)).not.toBeInTheDocument());
    expect(writes).toBe(1);
  });
  it('does not claim a save when a successful HTTP response contains unreadable JSON', async () => {
    staffPage(options => options.method === 'POST'
      ? {ok:true,status:200,json:async()=>{throw new Error('PRIVATE INTERNAL RESPONSE');}}
      : {ok:true,status:200,json:async()=>({items:[]})});
    const user=userEvent.setup();await screen.findByRole('heading',{name:'Staff management'});
    await fillStaff(user);await user.click(screen.getByRole('button',{name:'Create staff member'}));
    expect(await screen.findByText(/Your change was not confirmed/)).toBeInTheDocument();
    expect(screen.getByLabelText('Email *')).toHaveValue('validation@example.invalid');
    expect(screen.queryByText(/PRIVATE INTERNAL/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Staff member created/)).not.toBeInTheDocument();
  });
});
