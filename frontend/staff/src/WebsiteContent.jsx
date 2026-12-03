// The staff React website editor edits fixed text sections and coordinates story/photo tools, preserving revisions so stale text cannot overwrite newer work.
import React, { useEffect, useState } from "react";
import { useApp } from "./context.jsx";
import { request } from "./api.js";
import { HomepagePhoto } from "./HomepagePhoto.jsx";
import { ProjectStories } from "./ProjectStories.jsx";

// The page and section choices are fixed. This form changes words, not the layout.
// Manage the fixed-section text editor and related photo/story panels, protecting unsaved changes and revisions.
export function WebsiteContent() {
  const { role } = useApp();
  const admin = role === "Admin";
  const [tab, setTab] = useState(admin ? "pages" : "stories");
  const [pages, setPages] = useState([]);
  const [pageKey, setPageKey] = useState("home");
  const [sectionKey, setSectionKey] = useState("hero");
  const [form, setForm] = useState({ title: "", body: "" });
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState({});
  const [message, setMessage] = useState("");
  const page = pages.find((item) => item.key === pageKey);
  const section = page?.sections.find((item) => item.key === sectionKey);
  const dirty =
    section && (form.title !== section.title || form.body !== section.body);

  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    request("/api/staff/site-content", { signal: controller.signal })
      .then((result) => {
        setPages(result.pages);
        const firstPage =
          result.pages.find((item) => item.key === "home") || result.pages[0];
        const firstSection = firstPage?.sections[0];
        if (firstSection) {
          setPageKey(firstPage.key);
          setSectionKey(firstSection.key);
          setForm({ title: firstSection.title, body: firstSection.body });
        }
      })
      .catch((error) => {
        if (error.name !== "AbortError") setError(error.message);
      });
    return () => controller.abort();
  }, [admin]);

  // Load the chosen catalog section and its revision into the website editor form.
  function select(nextPage, nextSection) {
    const targetPage = pages.find((item) => item.key === nextPage);
    const target = targetPage?.sections.find(
      (item) => item.key === nextSection,
    );
    if (!target) return;
    setPageKey(nextPage);
    setSectionKey(nextSection);
    setForm({ title: target.title, body: target.body });
    setPending(null);
    setError("");
    setFields({});
    setMessage("");
  }
  // Defer section navigation when unsaved edits need a user decision.
  function choose(nextPage, nextSection) {
    if (dirty) setPending({ page: nextPage, section: nextSection });
    else select(nextPage, nextSection);
  }
  // Save trimmed section text with its expected revision, preserving edits when the server reports a conflict.
  async function save(event) {
    event.preventDefault();
    if (busy || !section) return;
    setBusy(true);
    setError("");
    setFields({});
    setMessage("");
    try {
      // Send the saved section revision with edited text so a newer staff edit can be rejected as a conflict rather than overwritten.
      const title = form.title.trim();
      const body = form.body.trim();
      const result = await request(
        `/api/staff/site-content/${encodeURIComponent(pageKey)}/${encodeURIComponent(sectionKey)}`,
        {
          method: "PATCH",
          body: { title, body, expectedRevision: section.revision },
        },
      );
      setPages((current) =>
        current.map((item) =>
          item.key !== pageKey
            ? item
            : {
                ...item,
                sections: item.sections.map((value) =>
                  value.key !== sectionKey
                    ? value
                    : { ...value, title, body, revision: result.revision },
                ),
              },
        ),
      );
      setForm({ title, body });
      setMessage("Published. These changes are now live on the public website.");
    } catch (error) {
      setError(error.message);
      setFields(error.details?.fields || {});
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">PUBLIC WEBSITE</p>
          <h1>Website content</h1>
          <p>
            Choose a page and a section to change its heading and paragraph.
            Stories are reviewed separately.
          </p>
        </div>
      </div>
      <div className="filter-tabs" role="tablist" aria-label="Website content">
        {admin && (
          <button
            role="tab"
            aria-selected={tab === "pages"}
            onClick={() => setTab("pages")}
          >
            Page text and homepage photo
          </button>
        )}
        <button
          role="tab"
          aria-selected={tab === "stories"}
          onClick={() => setTab("stories")}
        >
          Our Work stories
        </button>
      </div>
      {tab === "stories" ? (
        <ProjectStories />
      ) : (
        <>
          {error && (
            <p className="inline-alert error-note" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="inline-alert alert-good" role="status">
              {message}
            </p>
          )}
          <section className="panel detail-card">
            <label className="form-label" htmlFor="website-page">
              Page
            </label>
            <select
              id="website-page"
              className="text-input"
              disabled={busy}
              value={pageKey}
              onChange={(event) => {
                const next = pages.find(
                  (item) => item.key === event.target.value,
                );
                if (next?.sections[0]) choose(next.key, next.sections[0].key);
              }}
            >
              {pages.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
            <label className="form-label" htmlFor="website-section">
              Section
            </label>
            <select
              id="website-section"
              className="text-input"
              disabled={busy}
              value={sectionKey}
              onChange={(event) => choose(pageKey, event.target.value)}
            >
              {page?.sections.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
            {pending && (
              <div className="inline-alert">
                <p>
                  You have unsaved text. Keep editing or discard it before
                  opening another section.
                </p>
                <button
                  className="button button-secondary"
                  onClick={() => setPending(null)}
                >
                  Keep editing
                </button>
                <button
                  className="button button-secondary"
                  onClick={() => select(pending.page, pending.section)}
                >
                  Discard unsaved text and switch
                </button>
              </div>
            )}
            {section && (
              <form onSubmit={save}>
                <fieldset disabled={busy} style={{ border: 0, padding: 0 }}>
                  <h2>{section.label}</h2>
                  <p>
                    Saving changes updates this section on the public website.
                    Links, forms and layout stay in place.
                  </p>
                  <label className="form-label" htmlFor="website-title">
                    Heading
                  </label>
                  <textarea
                    id="website-title"
                    className="text-input"
                    rows="2"
                    required
                    maxLength={500}
                    value={form.title}
                    aria-invalid={Boolean(fields.title)}
                    onChange={(event) =>
                      setForm({ ...form, title: event.target.value })
                    }
                  />
                  {fields.title && <p className="error-note">{fields.title}</p>}
                  <label className="form-label" htmlFor="website-body">
                    Paragraph text
                  </label>
                  <textarea
                    id="website-body"
                    className="text-input"
                    rows="8"
                    maxLength={10000}
                    value={form.body}
                    aria-invalid={Boolean(fields.body)}
                    onChange={(event) =>
                      setForm({ ...form, body: event.target.value })
                    }
                  />
                  {fields.body && <p className="error-note">{fields.body}</p>}
                  <div className="stacked-actions">
                    <button className="button button-primary" disabled={!dirty}>
                      {busy ? "Publishing…" : "Publish to website"}
                    </button>
                    <a
                      className="button button-secondary"
                      href={page.path}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View this page
                    </a>
                  </div>
                </fieldset>
              </form>
            )}
            {!pages.length && !error && (
              <p role="status">Loading website sections…</p>
            )}
          </section>
          {section?.image === true && <HomepagePhoto />}
        </>
      )}
    </section>
  );
}
