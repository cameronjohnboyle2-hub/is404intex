import React from "react";
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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

    expect(await screen.findByRole("heading", { name: "Staff services aren’t connected yet." })).toBeInTheDocument();
    expect(screen.queryByText("Term 2 school-fee support")).not.toBeInTheDocument();
  });
});
