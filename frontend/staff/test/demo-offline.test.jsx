// Staff/field verification uses React Testing Library and Vitest to check IndexedDB demo persistence and simulated offline retries. Fixtures are test evidence, not proof of deployed services.
import React from "react";
import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../src/App.jsx";
import { AppProvider } from "../src/context.jsx";
import {
  initializeDemoStore,
  readDemoSnapshot,
  setDemoOffline,
  setNextSyncFailure,
  simulateSync,
} from "../src/store.js";

it("persists consented offline school-fee work across reloads and retries the same client record", async () => {
  await initializeDemoStore();
  await setDemoOffline(true);
  window.history.replaceState({}, "", "/staff/field/");
  const user = userEvent.setup();
  const first = render(<AppProvider><App /></AppProvider>);

  await user.click(await screen.findByRole("button", { name: /Record a visit/ }));
  await user.type(screen.getByLabelText(/Short record title/), "Term 3 fictional fee support");
  await user.type(screen.getByLabelText("Community"), "Noro");
  await user.type(screen.getByLabelText("School"), "Noro Primary");
  await user.click(screen.getByLabelText(/Participant consent recorded/));
  await user.click(screen.getByLabelText(/A child is involved/));
  await user.click(screen.getByRole("button", { name: "Save on this phone" }));
  expect(await screen.findByText(/Guardian consent is required/)).toBeInTheDocument();
  expect((await readDemoSnapshot()).fieldEntries.some((entry) => entry.title === "Term 3 fictional fee support")).toBe(false);

  await user.click(screen.getByLabelText(/Guardian consent recorded/));
  await user.click(screen.getByLabelText(/Participant agreed to public sharing/));
  await user.click(screen.getByRole("button", { name: "Save on this phone" }));
  expect(await screen.findByText("Term 3 fictional fee support")).toBeInTheDocument();

  let snapshot = await readDemoSnapshot();
  let saved = snapshot.fieldEntries.find((entry) => entry.title === "Term 3 fictional fee support");
  expect(saved).toMatchObject({
    syncStatus: "saved_locally",
    consent: { participant: true, guardian: true, publicShare: true },
    involvesChild: true,
  });
  const stableId = saved.clientId;
  expect(stableId).toBeTruthy();

  first.unmount();
  render(<AppProvider><App /></AppProvider>);
  expect(await screen.findByText("Term 3 fictional fee support")).toBeInTheDocument();
  snapshot = await readDemoSnapshot();
  saved = snapshot.fieldEntries.find((entry) => entry.title === "Term 3 fictional fee support");
  expect(saved.clientId).toBe(stableId);

  await setNextSyncFailure(true);
  expect(await simulateSync(saved.id, { online: true })).toBe("failed");
  snapshot = await readDemoSnapshot();
  saved = snapshot.fieldEntries.find((entry) => entry.id === saved.id);
  expect(saved).toMatchObject({ syncStatus: "failed", clientId: stableId });

  const retries = await Promise.all([
    simulateSync(saved.id, { online: true }),
    simulateSync(saved.id, { online: true }),
  ]);
  expect(retries).toContain("already-syncing");
  snapshot = await readDemoSnapshot();
  saved = snapshot.fieldEntries.find((entry) => entry.id === saved.id);
  expect(saved).toMatchObject({ syncStatus: "synced", clientId: stableId });
});

it("opens and closes a fictional content preview without exposing private references or bypassing guardian consent", async () => {
  await initializeDemoStore();
  window.history.replaceState({}, "", "/staff/admin/content/demo-content-02");
  const user = userEvent.setup();
  const view = render(<AppProvider><App /></AppProvider>);

  expect(await screen.findByRole("heading", { name: "A community garden skills day" })).toBeInTheDocument();
  expect(await screen.findByText(/Guardian consent is missing/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();

  await user.click(screen.getByRole("button", { name: "Preview draft" }));
  let preview = await screen.findByRole("article");
  expect(preview).toHaveTextContent("PRIVATE PREVIEW · FICTIONAL DEMO");
  expect(preview).toHaveTextContent("A short fictional story draft about neighbors sharing practical growing skills.");
  expect(preview).not.toHaveTextContent("PERSON-07");
  expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();

  await user.click(screen.getByRole("button", { name: "Close preview" }));
  expect(view.container.querySelector(".private-preview")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Public copy")).toHaveValue("A short fictional story draft about neighbors sharing practical growing skills.");
  expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();

  await user.click(screen.getByRole("button", { name: "Preview draft" }));
  preview = await screen.findByRole("article");
  expect(preview).toHaveTextContent("PRIVATE PREVIEW · FICTIONAL DEMO");
  expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
});
