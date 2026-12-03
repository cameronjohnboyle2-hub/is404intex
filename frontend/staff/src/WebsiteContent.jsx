// Fixed-section public-site editor; page copy drafts stay private until an explicit publish action.
import React, { useEffect, useState } from "react";
import { useApp } from "./context.jsx";
import { request } from "./api.js";
import { HomepagePhoto } from "./HomepagePhoto.jsx";
import { ProjectStories } from "./ProjectStories.jsx";
import { PhotosPanel } from "./PhotoSlot.jsx";
import { MapAdmin } from "./MapAdmin.jsx";

const editable = (section) => section.draft || { title: section.title, body: section.body };

// The page and section choices are fixed. This form changes words, not the layout.
export function WebsiteContent() {
  // Admins edit fixed page text; story, photo, and map workflows remain separate panels.
  const { role } = useApp();
  const admin = role === "Admin";
  const [tab, setTab] = useState(admin ? "pages" : "stories");
  const [pages, setPages] = useState([]);
  const [pageKey, setPageKey] = useState("home");
  const [sectionKey, setSectionKey] = useState("hero");
  const [form, setForm] = useState({ title: "", body: "" });
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState({});
  const [message, setMessage] = useState("");
  const page = pages.find((item) => item.key === pageKey);
  const section = page?.sections.find((item) => item.key === sectionKey);
  const dirty =
    section && (form.title !== editable(section).title || form.body !== editable(section).body);
  const unpublished = section && (form.title !== section.title || form.body !== section.body);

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
          setForm(editable(firstSection));
        }
      })
      .catch((error) => {
        if (error.name !== "AbortError") setError(error.message);
      });
    return () => controller.abort();
  }, [admin]);

  function select(nextPage, nextSection) {
    const targetPage = pages.find((item) => item.key === nextPage);
    const target = targetPage?.sections.find(
      (item) => item.key === nextSection,
    );
    if (!target) return;
    setPageKey(nextPage);
    setSectionKey(nextSection);
    setForm(editable(target));
    setPreview(false);
    setPending(null);
    setError("");
    setFields({});
    setMessage("");
  }
  function choose(nextPage, nextSection) {
    if (dirty) setPending({ page: nextPage, section: nextSection });
    else select(nextPage, nextSection);
  }
  async function save(action) {
    // Send a revision-aware draft or publish request and update local state only after server confirmation.
    if (busy || !section) return;
    setBusy(true);
    setError("");
    setFields({});
    setMessage("");
    try {
      const title = form.title.trim();
      const body = form.body.trim();
      const result = await request(
        `/api/staff/site-content/${encodeURIComponent(pageKey)}/${encodeURIComponent(sectionKey)}`,
        {
          method: "PATCH",
          body: { title, body, action, expectedRevision: section.revision },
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
                    : { ...value, ...(action === "publish" ? { title, body } : {}),
                        draft: { title, body }, hasDraft: action !== "publish",
                        revision: result.revision },
                ),
              },
        ),
      );
      setForm({ title, body });
      setMessage(action === "publish"
        ? "Published. These changes are now live on the public website."
        : "Draft saved privately. The public website has not changed.");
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
        <button
          role="tab"
          aria-selected={tab === "photos"}
          onClick={() => setTab("photos")}
        >
          Photos
        </button>
        <button
          role="tab"
          aria-selected={tab === "map"}
          onClick={() => setTab("map")}
        >
          Map
        </button>
      </div>
      {tab === "stories" ? (
        <ProjectStories />
      ) : tab === "photos" ? (
        <PhotosPanel />
      ) : tab === "map" ? (
        <MapAdmin />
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
              <form onSubmit={(event) => { event.preventDefault(); save("publish"); }}>
                <fieldset disabled={busy} style={{ border: 0, padding: 0 }}>
                  <h2>{section.label}</h2>
                  <p>
                    Save a private draft, preview it here, then publish when ready.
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
                  {section.hasDraft && <p>Private draft available. Public text is unchanged until you publish.</p>}
                  {preview && (
                    <section className="panel detail-card" aria-label="Private draft preview">
                      <p className="eyebrow">PRIVATE DRAFT PREVIEW · {page.label} / {section.label}</p>
                      <p>This previews the section text. Links and page layout stay in place.</p>
                      <h2 style={{ whiteSpace: "pre-wrap" }}>{form.title}</h2>
                      <p style={{ whiteSpace: "pre-wrap" }}>{form.body}</p>
                    </section>
                  )}
                  <div className="stacked-actions">
                    <button type="button" className="button button-secondary" disabled={!dirty}
                      onClick={() => save("save_draft")}>
                      Save draft
                    </button>
                    <button type="button" className="button button-secondary"
                      onClick={() => setPreview(!preview)} aria-expanded={preview}>
                      Preview draft
                    </button>
                    <button className="button button-primary" disabled={!unpublished}>
                      {busy ? "Saving…" : "Publish to website"}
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
