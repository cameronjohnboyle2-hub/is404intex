import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppContext } from "../src/context.jsx";
import { ProjectStories } from "../src/ProjectStories.jsx";
import { request } from "../src/api.js";

vi.mock("../src/api.js", async (original) => ({
  ...(await original()),
  request: vi.fn(),
}));
const response = (items = []) => ({
  items,
  options: {
    projects: [{ id: "project-test", name: "Fictional school project" }],
  },
});
const mount = (role) =>
  render(
    <AppContext.Provider value={{ role }}>
      <ProjectStories />
    </AppContext.Provider>,
  );
beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue(response());
});

describe("Project story submission and review", () => {
  it("lets an Editor submit a separate story for review with its private permission reference", async () => {
    const user = userEvent.setup();
    mount("Editor");
    await user.selectOptions(
      await screen.findByLabelText("Project *"),
      "project-test",
    );
    await user.type(
      screen.getByLabelText("Story title *"),
      "Fictional school story",
    );
    await user.type(
      screen.getByLabelText("Story text for visitors *"),
      "Public story wording.",
    );
    await user.type(
      screen.getByLabelText("Private permission reference *"),
      "PRIVATE-PERMISSION",
    );
    await user.click(
      screen.getByRole("checkbox", { name: "Participant permission recorded" }),
    );
    await user.click(
      screen.getByRole("checkbox", {
        name: "Permission includes publishing this story on the public website",
      }),
    );
    await user.click(
      screen.getByRole("button", { name: "Submit story for review" }),
    );
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith("/api/staff/project-stories", {
        method: "POST",
        body: expect.objectContaining({
          projectId: "project-test",
          title: "Fictional school story",
          body: "Public story wording.",
          consent: expect.objectContaining({
            subjectRef: "PRIVATE-PERMISSION",
            publicShare: true,
          }),
        }),
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Story saved for Admin review. It is not public yet.",
    );
    expect(
      screen.queryByRole("button", { name: "Publish story" }),
    ).not.toBeInTheDocument();
  });
  it("requires an Admin review confirmation and uses the current fingerprint before publishing", async () => {
    request.mockResolvedValue(
      response([
        {
          id: "story-test",
          title: "Fictional story",
          body: "Public words",
          projectName: "Fictional project",
          status: "draft",
          fingerprint: "current-fingerprint",
          validConsent: true,
          fieldReady: true,
          canPublish: true,
          permissions: [
            { subjectRef: "PRIVATE-PERMISSION", decision: "granted" },
          ],
        },
      ]),
    );
    const user = userEvent.setup();
    mount("Admin");
    const publish = await screen.findByRole("button", {
      name: "Publish story",
    });
    expect(publish).toBeDisabled();
    await user.click(
      screen.getByRole("checkbox", {
        name: "I reviewed this story and its public-sharing permission.",
      }),
    );
    await user.click(publish);
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/api/staff/project-stories/story-test/publish",
        {
          method: "POST",
          body: { fingerprint: "current-fingerprint", confirmed: true },
        },
      ),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Story published in Our Work updates.",
    );
  });
  it("shows why a field story cannot publish until its linked report is independently approved", async () => {
    request.mockResolvedValue(
      response([
        {
          id: "story-field",
          title: "Fictional field story",
          body: "Public words",
          projectName: "Fictional project",
          status: "draft",
          fingerprint: "current",
          validConsent: true,
          fieldReady: false,
          canPublish: false,
          fromField: true,
          fieldEntryIds: ["12"],
        },
      ]),
    );
    mount("Admin");
    expect(
      await screen.findByText(/linked field report must be approved/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open the linked field report" }),
    ).toHaveAttribute("href", "/staff/admin/field/12");
    expect(
      screen.getByRole("button", { name: "Publish story" }),
    ).toBeDisabled();
  });
  it("gives Viewers no submission, permission details or publication controls", async () => {
    request.mockResolvedValue(
      response([
        {
          id: "public-story",
          title: "Published story",
          body: "Reviewed words",
          status: "published",
          projectName: "Fictional project",
          permissions: [{ subjectRef: "PRIVATE-REFERENCE" }],
        },
      ]),
    );
    mount("Viewer");
    expect(
      await screen.findByRole("heading", { name: "Published story" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/PRIVATE-REFERENCE/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Submit story for review" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Publish story" }),
    ).not.toBeInTheDocument();
  });
});
