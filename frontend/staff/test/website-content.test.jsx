// Website editor tests for fixed sections, private drafts, explicit publication, and role boundaries.
import React from "react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppContext } from "../src/context.jsx";
import { request } from "../src/api.js";
import { WebsiteContent } from "../src/WebsiteContent.jsx";
vi.mock("../src/api.js", () => ({ request: vi.fn() }));
vi.mock("../src/HomepagePhoto.jsx", () => ({
  HomepagePhoto: () => <div>Homepage photo controls</div>,
}));
vi.mock("../src/ProjectStories.jsx", () => ({
  ProjectStories: () => <div>Story submission and review</div>,
}));
const response = () => ({
  pages: [
    {
      key: "home",
      label: "Home",
      path: "/",
      sections: [
        {
          key: "hero",
          label: "Main heading",
          title: "Current heading",
          body: "Current paragraph",
          image: true,
          revision: null,
        },
        {
          key: "vision",
          label: "Vision",
          title: "Vision heading",
          body: "Vision paragraph",
          revision: null,
        },
      ],
    },
    {
      key: "about",
      label: "About",
      path: "/about",
      sections: [
        {
          key: "intro",
          label: "Introduction",
          title: "About heading",
          body: "About text",
          revision: null,
        },
      ],
    },
  ],
});
function mount(role = "Admin") {
  return render(
    <AppContext.Provider value={{ role }}>
      <WebsiteContent />
    </AppContext.Provider>,
  );
}
beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (_url, options) =>
    options?.method === "PATCH"
      ? { saved: true, revision: "2026-12-02T22:00:00.000Z" }
      : response(),
  );
});
describe("Simple fixed-section website editor", () => {
  it("saves heading and paragraph together with a revision and shows the photo only in its area", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByDisplayValue("Current heading");
    expect(screen.getByText("Homepage photo controls")).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Heading"));
    await user.type(screen.getByLabelText("Heading"), "Changed heading");
    await user.clear(screen.getByLabelText("Paragraph text"));
    await user.type(
      screen.getByLabelText("Paragraph text"),
      "Changed paragraph",
    );
    await user.click(screen.getByRole("button", { name: "Publish to website" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/api/staff/site-content/home/hero",
        {
          method: "PATCH",
          body: {
            title: "Changed heading",
            body: "Changed paragraph",
            action: "publish",
            expectedRevision: null,
          },
        },
      ),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "now live on the public website",
    );
    await user.selectOptions(screen.getByLabelText("Section"), "vision");
    expect(
      screen.queryByText("Homepage photo controls"),
    ).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Page"), "about");
    expect(screen.getByLabelText("Heading")).toHaveValue("About heading");
  });
  it("keeps typed text on a stale save and asks before switching sections with unsaved text", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByDisplayValue("Current heading");
    request.mockRejectedValueOnce(
      new Error("This section changed. Reload it before saving."),
    );
    await user.type(screen.getByLabelText("Heading"), " unsaved");
    await user.click(screen.getByRole("button", { name: "Publish to website" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "section changed",
    );
    expect(screen.getByLabelText("Heading")).toHaveValue(
      "Current heading unsaved",
    );
    await user.selectOptions(screen.getByLabelText("Section"), "vision");
    expect(screen.getByText(/You have unsaved text/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Heading")).toHaveValue(
      "Current heading unsaved",
    );
  });
  it("saves privately, previews text without a request, reloads a draft and publishes it explicitly", async () => {
    const user = userEvent.setup();
    const persisted = response();
    const hero = persisted.pages[0].sections[0];
    hero.draft = { title: "Private heading", body: "<script>private words</script>" };
    hero.hasDraft = true;
    hero.revision = "2026-12-02T21:00:00.000Z";
    request.mockResolvedValueOnce(persisted);
    mount();
    await screen.findByDisplayValue("Private heading");
    expect(screen.getByRole("button", { name: "Publish to website" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Preview draft" }));
    const preview = screen.getByRole("region", { name: "Private draft preview" });
    expect(preview).toHaveTextContent("Private heading");
    expect(preview).toHaveTextContent("<script>private words</script>");
    expect(preview.querySelector("script")).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    await user.type(screen.getByLabelText("Heading"), " revised");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByRole("status")).toHaveTextContent("public website has not changed");
    expect(request).toHaveBeenLastCalledWith("/api/staff/site-content/home/hero", {
      method: "PATCH", body: { title: "Private heading revised", body: hero.draft.body,
        action: "save_draft", expectedRevision: hero.revision },
    });
    expect(screen.getByRole("button", { name: "Publish to website" })).toBeEnabled();
    await user.selectOptions(screen.getByLabelText("Section"), "vision");
    expect(screen.queryByText(/You have unsaved text/)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Section"), "hero");
    expect(screen.getByLabelText("Heading")).toHaveValue("Private heading revised");
    await user.click(screen.getByRole("button", { name: "Publish to website" }));
    expect(await screen.findByRole("status")).toHaveTextContent("now live on the public website");
    expect(request.mock.calls.at(-1)[1].body).toMatchObject({ action: "publish",
      expectedRevision: "2026-12-02T22:00:00.000Z" });
  });
  it("keeps draft input on a failed private save", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByDisplayValue("Current heading");
    await user.type(screen.getByLabelText("Heading"), " private");
    request.mockRejectedValueOnce(new Error("Save failed; retry."));
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
    expect(screen.getByLabelText("Heading")).toHaveValue("Current heading private");
    expect(screen.getByRole("button", { name: "Save draft" })).toBeEnabled();
  });
  it("shows Editors the story workflow without reading or editing public page text", async () => {
    mount("Editor");
    expect(screen.getByText("Story submission and review")).toBeInTheDocument();
    expect(screen.queryByLabelText("Heading")).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
  });
});
