// The staff React story editor separates writing from Admin review and uses request IDs and fingerprints to protect retries and stale decisions.
import React, { useEffect, useRef, useState } from "react";
import { request } from "./api.js";
import { useApp } from "./context.jsx";

// Return a fresh story draft with sharing and guardian permission initially unconfirmed.
const blank = () => ({
  projectId: "",
  title: "",
  body: "",
  subjectRef: "",
  guardianRef: "",
  participant: false,
  publicShare: false,
  involvesChild: false,
  guardian: false,
});

// Story submission is separate from editing the fixed wording of website pages.
// Manage consented story drafts and role-gated review/publication with stale-record protection.
export function ProjectStories() {
  const { role } = useApp();
  const admin = role === "Admin";
  const editable = admin || role === "Editor";
  const [items, setItems] = useState([]);
  const [projects, setProjects] = useState([]);
  const [form, setForm] = useState(blank);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState({});
  const requestId = useRef(null);
  const inFlight = useRef(false);
  // Load the story list and project options and update React state after the service responds.
  async function load() {
    const result = await request("/api/staff/project-stories");
    setItems(result.items);
    setProjects(result.options.projects);
  }
  useEffect(() => {
    load().catch((error) => setError(error.message));
  }, []);
  // Update one local form value without mutating the current React state object.
  function field(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  // Submit a consented draft with a stable request ID so retrying cannot silently create duplicate stories.
  async function submit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      // Reuse the draft request ID after an uncertain response so the server can distinguish a retry from a new story.
      requestId.current ??= crypto.randomUUID();
      await request("/api/staff/project-stories", {
        method: "POST",
        body: {
          requestId: requestId.current,
          projectId: form.projectId,
          title: form.title,
          body: form.body,
          consent: {
            participant: form.participant,
            publicShare: form.publicShare,
            involvesChild: form.involvesChild,
            guardian: form.guardian,
            subjectRef: form.subjectRef,
            guardianRef: form.guardianRef,
          },
        },
      });
      setForm(blank());
      requestId.current = null;
      setMessage("Story saved for Admin review. It is not public yet.");
      try {
        await load();
      } catch {
        setError(
          "Your story was saved, but the list could not refresh. Reload before submitting it again.",
        );
      }
    } catch (error) {
      setError(error.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  // Send the selected story review action with its fingerprint so stale decisions can be rejected.
  async function review(item, action) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request(
        `/api/staff/project-stories/${encodeURIComponent(item.id)}/${action}`,
        {
          method: "POST",
          body: { fingerprint: item.fingerprint, confirmed: true },
        },
      );
      setMessage(
        action === "publish"
          ? "Story published in Our Work updates."
          : "Story removed from public updates.",
      );
      try {
        await load();
      } catch {
        setError(
          "The change was saved, but the list could not refresh. Reload the page.",
        );
      }
    } catch (error) {
      setError(error.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="panel detail-card">
      <h2>Stories for Our Work</h2>
      <p>
        Stories from projects and field reports appear in Our Work after Admin
        review. Private field notes are never copied to the website.
      </p>
      {error && (
        <p className="error-note" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="inline-alert alert-good" role="status">
          {message}
        </p>
      )}
      {editable && (
        <form onSubmit={submit}>
          <fieldset disabled={busy} style={{ border: 0, padding: 0 }}>
            <h3>Submit a project story</h3>
            <label className="form-label" htmlFor="story-project">
              Project *
            </label>
            <select
              className="text-input"
              id="story-project"
              required
              value={form.projectId}
              onChange={(event) => field("projectId", event.target.value)}
            >
              <option value="">Choose a project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
            <label className="form-label" htmlFor="project-story-title">
              Story title *
            </label>
            <input
              className="text-input"
              id="project-story-title"
              required
              maxLength={200}
              value={form.title}
              onChange={(event) => field("title", event.target.value)}
            />
            <label className="form-label" htmlFor="project-story-body">
              Story text for visitors *
            </label>
            <textarea
              className="text-input"
              id="project-story-body"
              required
              rows={5}
              maxLength={5000}
              value={form.body}
              onChange={(event) => field("body", event.target.value)}
            />
            <label className="form-label" htmlFor="story-permission">
              Where is the signed permission kept? (form number or folder name) *
            </label>
            <input
              className="text-input"
              id="story-permission"
              required
              maxLength={200}
              value={form.subjectRef}
              onChange={(event) => field("subjectRef", event.target.value)}
            />
            <p className="field-note">
              Only staff see this. For example: “Permission form 12” or
              “Photo release folder, March”. It is never shown on the public
              website.
            </p>
            <label className="form-label">
              <input
                type="checkbox"
                required
                checked={form.participant}
                onChange={(event) => field("participant", event.target.checked)}
              />{" "}
              Participant permission recorded
            </label>
            <label className="form-label">
              <input
                type="checkbox"
                required
                checked={form.publicShare}
                onChange={(event) => field("publicShare", event.target.checked)}
              />{" "}
              Permission includes publishing this story on the public website
            </label>
            <label className="form-label">
              <input
                type="checkbox"
                checked={form.involvesChild}
                onChange={(event) =>
                  field("involvesChild", event.target.checked)
                }
              />{" "}
              A child is identified in this story
            </label>
            {form.involvesChild && (
              <>
                <label className="form-label">
                  <input
                    type="checkbox"
                    required
                    checked={form.guardian}
                    onChange={(event) =>
                      field("guardian", event.target.checked)
                    }
                  />{" "}
                  Guardian permission recorded
                </label>
                <label className="form-label" htmlFor="story-guardian">
                  Where is the guardian’s signed permission kept? (form number or folder name) *
                </label>
                <input
                  className="text-input"
                  id="story-guardian"
                  required
                  maxLength={200}
                  value={form.guardianRef}
                  onChange={(event) => field("guardianRef", event.target.value)}
                />
              </>
            )}
            <button className="button button-primary" type="submit">
              Submit story for review
            </button>
          </fieldset>
        </form>
      )}
      <h3>
        {admin
          ? "Stories awaiting review and published stories"
          : "Your stories and published updates"}
      </h3>
      {!items.length && <p>No stories are available yet.</p>}
      {items.map((item) => (
        <article className="detail-card" key={item.id}>
          <p className="eyebrow">
            {item.projectName} · {item.status}
          </p>
          <h3>{item.title}</h3>
          <p style={{ whiteSpace: "pre-wrap" }}>{item.body}</p>
          {item.fieldEntryIds?.length > 0 && (
            <p>
              <a
                href={
                  "/staff/admin/field/" +
                  encodeURIComponent(item.fieldEntryIds[0])
                }
              >
                Open the linked field report
              </a>
            </p>
          )}
          {item.fromField && !item.fieldReady && (
            <div className="inline-alert" role="alert">
              <strong>This story cannot be published yet.</strong>
              {item.fieldReports?.some((report) => report.reason) ? (
                <>
                  <ul>
                    {item.fieldReports
                      .filter((report) => report.reason)
                      .map((report) => (
                        <li key={report.id}>
                          <a
                            href={
                              "/staff/admin/field/" +
                              encodeURIComponent(report.id)
                            }
                          >
                            Field submission {"\u201c"}
                            {report.title}
                            {"\u201d"} (#{report.id}
                            {report.community || report.site
                              ? ", " +
                                [report.community, report.site]
                                  .filter(Boolean)
                                  .join(" \u00b7 ")
                              : ""}
                            )
                          </a>{" "}
                          {report.reason === "pending" &&
                            "has not been approved yet."}
                          {report.reason === "rejected" &&
                            "was rejected, so this story cannot be published."}
                          {report.reason === "not_public" &&
                            "was approved but is not marked for public sharing."}
                        </li>
                      ))}
                  </ul>
                  {item.fieldReports.some(
                    (report) => report.reason === "pending",
                  ) && (
                    <p>
                      Approve it under Field submissions, then come back and
                      publish this story.
                    </p>
                  )}
                </>
              ) : (
                <p>
                  The linked field report must be approved for public sharing by
                  an Admin first.
                </p>
              )}
            </div>
          )}
          {admin && (
            <>
              {!item.validConsent && (
                <p>
                  Current sharing permission is missing or has been withdrawn.
                  This story cannot be published.
                </p>
              )}
              {item.permissions?.map((permission, index) => (
                <p key={index}>
                  Permission: {permission.subjectRef} · {permission.decision}
                  {permission.guardianRequired
                    ? " · Guardian: " + permission.guardianRef
                    : ""}
                </p>
              ))}
              {/* A published story can only be withdrawn; an unpublished one can only be published. */}
              {item.status === "published" ? (
                <div className="stacked-actions">
                  <button
                    className="button button-secondary"
                    disabled={busy}
                    onClick={() => review(item, "withdraw")}
                  >
                    Withdraw story
                  </button>
                </div>
              ) : (
                <>
                  <label className="form-label">
                    <input
                      type="checkbox"
                      checked={confirmed[item.id] === item.fingerprint}
                      onChange={(event) =>
                        setConfirmed((current) => ({
                          ...current,
                          [item.id]: event.target.checked
                            ? item.fingerprint
                            : null,
                        }))
                      }
                    />{" "}
                    I reviewed this story and its public-sharing permission.
                  </label>
                  <div className="stacked-actions">
                    <button
                      className="button button-primary"
                      disabled={
                        busy ||
                        !item.canPublish ||
                        confirmed[item.id] !== item.fingerprint
                      }
                      onClick={() => review(item, "publish")}
                    >
                      Publish story
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </article>
      ))}
    </section>
  );
}
