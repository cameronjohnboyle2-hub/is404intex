// Responsive field-entry surface; production submission is online, while offline queueing is demo-only.
import React, { useEffect, useRef, useState } from "react";
import { Suspense, lazy } from "react";
import { appPort, request } from "./api.js";
import { Link, useApp, makeId, today } from "./context.jsx";
import { Status } from "./admin.jsx";

// IS 403: Keep offline capture code out of the Website field bundle until a permitted route is selected.
const CaptureFlow = lazy(() => import("./capture/FieldCaptureFlow.jsx").then((m) => ({ default: m.FieldCaptureFlow })));

const initialForm = () => ({ projectId: "", includeStory: false, storyTitle: "", storyBody: "", storySubjectRef: "", storyGuardianRef: "", type: "school_fee", title: "", community: "", site: "", visitDate: today(), participantReference: "", project: "School access", amount: "", notes: "", participantConsent: false, guardianConsent: false, publicShare: false, involvesChild: false, peopleShown: false });

export function FieldApp() {
  // Collects school-fee or wash-station reports, consent, and optional separate story text.
  const { path, navigate, snapshot, refresh, isOnline, notify, isDemo, can, session, signOut } = useApp();
  const [projects, setProjects] = useState([]);
  const [localTab, setLocalTab] = useState("home");
  const routeType = { "/staff/field/school_fee": "school_fee", "/staff/field/wash_station": "wash_station" }[path.replace(/\/$/, "")];
  const tab = routeType ? "record" : localTab;
  const canSubmit = can("field.submit");
  const captureEnabled = !isDemo && can("capture.use");
  // Start with the type named in the URL so a direct link or reload never
  // briefly renders (or submits) the wrong form before the effect below runs.
  const [form, setForm] = useState(() => ({ ...initialForm(), type: routeType || "school_fee" }));
  const [evidence, setEvidence] = useState([]);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [note, setNote] = useState("");
  const localFieldTest = import.meta.env.VITE_LOCAL_FIELD_TEST === "true";
  useEffect(() => {
    if (localFieldTest && can("field.submit")) {
      request('/api/staff/project-stories').then(result => setProjects(result.options?.projects || [])).catch(() => {});
    }
  }, []);
  useEffect(() => {
    setLocalTab("home");
    if (routeType) setForm(current => ({ ...current, type: routeType }));
    setFieldErrors({});
  }, [path, routeType]);
  const submissionInFlight = useRef(false);
  const visitDraft = useRef(null);
  const noteDraft = useRef(null);
  const pending = snapshot.fieldEntries.filter((entry) => ["saved_locally", "waiting_to_sync", "failed", "needs_review", "syncing"].includes(entry.syncStatus));
  const synced = snapshot.fieldEntries.filter((entry) => entry.syncStatus === "synced");
  // The connected field endpoint accepts online visits only. Demo storage and
  // simulated sync do not establish a production note, upload or sync service.
  const fieldSyncReady = isDemo;
  const visibleEntries = isDemo ? pending : snapshot.fieldEntries;
  function draftIdentity(ref, prefix) {
    ref.current ??= { id: makeId(prefix), clientId: makeId("client"), createdAt: new Date().toISOString() };
    return ref.current;
  }
  function startVisit(type = "school_fee") {
    if (!canSubmit) return;
    visitDraft.current = null;
    setForm({ ...initialForm(), type });
    setEvidence([]); setFieldErrors({});
    navigate("/staff/field/" + type);
  }
  async function submitFieldEntry(entry, onSaved, message) {
    // Retain form data on failure and clear the draft only after the selected port confirms a save.
    submissionInFlight.current = true;
    setSaving(true); setFieldErrors({});
    try {
      await appPort.saveFieldEntry(entry);
      onSaved();
      setLocalTab("home");
      navigate("/staff/field/");
      try {
        await refresh();
        notify(message);
      } catch {
        notify(message + " The record list could not be refreshed.");
      }
    } catch (error) {
      setFieldErrors(error.details?.fields || {});
      notify(error.message || "Could not save this entry.");
    } finally {
      submissionInFlight.current = false;
      setSaving(false);
    }
  }
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const saveRecord = async (event) => {
    // Require consent and core visit details before handing a report to the demo or connected adapter.
    event.preventDefault();
    if (submissionInFlight.current || !canSubmit) return;
    if (!isDemo && !isOnline) return notify("Connect to the internet before submitting. Keep this form open to retain your entries.");
    if (!form.title.trim() || !form.community.trim() || !form.site.trim()) return notify("Add a record title, community, and school or station.");
    if (!form.participantConsent) return notify("Record participant consent before saving this entry.");
    if (form.involvesChild && !form.guardianConsent) return notify("Guardian consent is required when a child is involved.");
    const entry = { ...draftIdentity(visitDraft, "field"), type: form.type, title: form.title.trim(), community: form.community.trim(), site: form.site.trim(), visitDate: form.visitDate, participantReference: "Not recorded", project: form.project, amount: form.type === "school_fee" && form.amount.trim() !== "" ? Number(form.amount) : null, notes: form.notes.trim(), status: "pending", syncStatus: isDemo ? (isOnline ? "waiting_to_sync" : "saved_locally") : "synced", consent: { participant: form.participantConsent, guardian: form.guardianConsent, publicShare: form.publicShare }, involvesChild: form.involvesChild, peopleInMedia: form.peopleShown ? [{ consent: form.participantConsent, isChild: form.involvesChild, guardianConsent: form.guardianConsent }] : [], privateEvidence: evidence, reviewHistory: [] };
    if (localFieldTest && form.projectId) entry.projectId = form.projectId;
    if (localFieldTest && form.includeStory) entry.story = {title:form.storyTitle,body:form.storyBody,subjectRef:form.storySubjectRef,guardianRef:form.storyGuardianRef};
    await submitFieldEntry(entry, () => {
      visitDraft.current = null;
      setForm(initialForm());
      setEvidence([]);
    }, isDemo ? "Saved on this phone. It will wait here until sync is available." : "Field entry sent to the staff service.");
  };
  const saveNote = async (event) => {
    event.preventDefault();
    if (!isDemo || submissionInFlight.current || !canSubmit || !note.trim()) return;
    const entry = { ...draftIdentity(noteDraft, "note"), type: "note", title: "Field note", project: "Field follow-up", community: "Unassigned", site: "Field note", visitDate: today(), participantReference: "Not recorded", notes: note.trim(), status: "pending", syncStatus: isDemo ? (isOnline ? "waiting_to_sync" : "saved_locally") : "synced", consent: { participant: false, guardian: false, publicShare: false }, peopleInMedia: [], privateEvidence: [], reviewHistory: [] };
    await submitFieldEntry(entry, () => {
      noteDraft.current = null;
      setNote("");
    }, isDemo ? "Note saved on this phone." : "Field note submitted to the staff service.");
  };
  const sync = async () => {
    if (submissionInFlight.current || !fieldSyncReady || !can("field.sync")) return;
    if (!isOnline) return notify("You’re offline. Try syncing again when connected.");
    submissionInFlight.current = true;
    setSaving(true);
    try {
      for (const item of pending.filter((entry) => entry.syncStatus !== "needs_review")) {
        if (isDemo) await appPort.sync(item.id, { online: true });
        else await appPort.sync(item);
      }
      await refresh();
      notify(isDemo ? "Demo sync finished. Review any items marked for review." : "Sync request sent. Check the updated queue for server status.");
    } catch (error) {
      notify(error.message || "Could not sync these records.");
    } finally {
      submissionInFlight.current = false;
      setSaving(false);
    }
  };
  const resolveConflict = async (entry, choice) => {
    if (!isDemo || !can("field.sync")) return;
    const local = choice === "local";
    await appPort.updateFieldEntry(entry.id, { notes: local ? entry.conflict.localNotes : entry.conflict.serverNotes, syncStatus: "synced", conflict: null, conflictResolution: local ? "kept-local-demo" : "used-server-demo", syncedAt: new Date().toISOString() });
    await refresh();
    notify(local ? "Kept your local version in this demo." : "Used the server version in this demo.");
  };
  const stateText = !isOnline ? "Offline · saved work stays on this phone" : pending.length + " item" + (pending.length === 1 ? "" : "s") + " waiting to sync";
  const captureRoute = /^\/staff\/field\/capture(?:\/(?:form|note|saved))?\/?$/.test(path);
  if (captureRoute && !isDemo && can("capture.use")) {
    // IS 403: A real server session with capture.use is required; this boundary never creates a Website session.
    return <Suspense fallback={<main className="page-content"><p className="muted">Opening private capture workspace…</p></main>}><CaptureFlow /></Suspense>;
  }
  return <div className="field-app">
    <header className="field-top"><div className="brand-lockup"><span className="brand-mark">S</span><div><strong>SR&amp;C Field</strong><small>{isDemo ? "FICTIONAL LOCAL DEMO" : (session?.user?.name || "STAFF WORKSPACE")}</small></div></div><span className={"connection-chip " + (isOnline ? "online" : "offline")}><i />{isOnline ? "Online" : "Offline"}</span>{!isDemo && <button className="field-signout" type="button" onClick={signOut}>Sign out</button>}</header>
    <main className="field-main">
      <div className="back-row"><Link to={can("field.read") ? "/staff/admin/field" : "/staff/admin"} className="back-button">← Return to staff portal</Link></div>
      <div className="field-greeting"><div><p className="eyebrow">SOLOMON RISE &amp; CARE</p><h1>{tab === "record" ? (routeType === "wash_station" ? "Record a wash-station visit" : "Record school-fee support") : tab === "note" ? "New field note" : `Good morning, ${isDemo ? "Mele" : (session?.user?.name || "staff member")}`}</h1><p>{tab === "home" ? (isDemo ? "Keep today’s visits moving, even without a connection." : "Submit school-fee support and wash-station visits while connected.") : isDemo ? "Your work is saved privately on this device first." : "Submit this entry to the connected staff service."}</p></div>{tab === "home" && <span className="field-date">{new Date().toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" })}</span>}</div>
      {isDemo && <div className="field-demo-note"><span className="demo-dot" /> Local demo · fictional records · no server sync</div>}
      {tab === "home" && <>
        <section className="field-status-card"><div className="status-icon">{isOnline ? "↥" : "⌁"}</div><div><strong>{isDemo ? (pending.length ? stateText : "All saved work is up to date") : (isOnline ? "Online submission available" : "Connection required to submit")}</strong><p>{isDemo ? (isOnline ? "The demo can simulate a sync on this device." : "Reconnect later to simulate syncing saved entries.") : "Submit visits while online. Standalone notes, private photo uploads and offline sync are not available."}</p></div><button className="field-sync-button" disabled={saving || !pending.length || !isOnline || !can("field.sync") || !fieldSyncReady} onClick={sync}>Sync now</button></section>
        <div className="field-quick-actions"><button disabled={!canSubmit} onClick={() => startVisit()}><span className="quick-icon green">＋</span><span><strong>Record a visit</strong><small>School fees or water access</small></span><b>›</b></button><button disabled={!isDemo || !canSubmit} onClick={() => setLocalTab("note")}><span className="quick-icon gold">✎</span><span><strong>New note</strong><small>Save a follow-up reminder</small></span><b>›</b></button></div>
        {captureEnabled && <div className="field-quick-actions" aria-label="Adaptive capture actions">
          <button type="button" onClick={() => navigate("/staff/field/capture/form")}><span className="quick-icon green">▤</span><span><strong>Configurable form</strong><small>Save offline and sync later</small></span><b>›</b></button>
          <button type="button" onClick={() => navigate("/staff/field/capture/note")}><span className="quick-icon gold">✎</span><span><strong>Private capture note</strong><small>Keep a field follow-up</small></span><b>›</b></button>
          <Link to="/staff/field/capture/saved" className="field-button secondary">Saved capture work →</Link>
        </div>}
        <section className="field-section"><div className="field-section-title"><div><h2>{isDemo ? "Saved work" : "Submitted field work"}</h2><p>{isDemo ? "Stored on this device" : "Records from the staff service"}</p></div><span className="field-count">{visibleEntries.length}</span></div>
          {visibleEntries.length ? visibleEntries.slice(0, 6).map((entry) => <article className="saved-work-card" key={entry.id}><div className="saved-card-top"><span className="mini-kind">{entry.type === "school_fee" ? "ED" : entry.type === "wash_station" ? "WA" : "NT"}</span><Status value={isDemo ? entry.syncStatus : entry.status} /></div><strong>{entry.title}</strong><p>{entry.site} · {entry.community}</p>{isDemo && entry.syncStatus === "failed" && <button className="retry-link" onClick={sync}>Try sync again</button>}{entry.syncStatus === "needs_review" && isDemo && <><div className="conflict-compare"><div><small>Your phone</small><p>{entry.conflict?.localNotes || entry.notes}</p></div><div><small>Other saved version</small><p>{entry.conflict?.serverNotes || "No alternate text recorded."}</p></div></div><p className="review-hint">Demo conflict · choose which note to keep before review.</p><div className="conflict-actions"><button onClick={() => resolveConflict(entry, "local")}>Keep mine</button><button onClick={() => resolveConflict(entry, "server")}>Use other version</button></div></>}</article>) : <div className="field-empty"><span>{fieldSyncReady ? "✓" : "!"}</span><strong>{fieldSyncReady ? "No saved work waiting" : "No submitted visits"}</strong><p>{fieldSyncReady ? "Your new records will appear here." : "Submit a visit while online to send it for staff review."}</p></div>}
          {synced.length > 0 && <p className="synced-caption">✓ {synced.length} {isDemo ? "demo " : ""}item{synced.length === 1 ? "" : "s"} {isDemo ? "synced" : "submitted"}</p>}
        </section>
      </>}
      {tab === "record" && !canSubmit && <div className="inline-alert" role="status">Your staff account does not have permission to submit field entries.</div>}
      {tab === "record" && canSubmit && <form className="field-form" onSubmit={saveRecord}>
        {Object.keys(fieldErrors).length > 0 && <div className="inline-alert error-note" role="alert"><strong>Check these fields:</strong><ul>{Object.entries(fieldErrors).map(([key,message]) => <li key={key}>{message}</li>)}</ul></div>}
        {localFieldTest && <div className="inline-alert">Fictional local test only. Choose an existing project or use the default field project. Photo upload and offline sync are not connected.</div>}
        {localFieldTest && projects.length > 0 && <label className="field-label">Project<select value={form.projectId} onChange={event => update("projectId",event.target.value)}><option value="">Use the default field project</option>{projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>}
        <label className="field-label">Type of visit<select value={form.type} onChange={(event) => { update("type", event.target.value); navigate("/staff/field/" + event.target.value); }}><option value="school_fee">School-fee support</option><option value="wash_station">Water &amp; wash station</option></select></label>
        <label className="field-label">Short record title<input value={form.title} onChange={(event) => update("title", event.target.value)} placeholder="e.g. Term 2 fee support" required /></label>
        <div className="field-two"><label className="field-label">Community<input value={form.community} onChange={(event) => update("community", event.target.value)} placeholder="Community name" required /></label><label className="field-label">{form.type === "school_fee" ? "School" : "Station"}<input value={form.site} onChange={(event) => update("site", event.target.value)} placeholder={form.type === "school_fee" ? "School name" : "Station name"} required /></label></div>
        <div className="field-two"><label className="field-label">Visit date<input type="date" value={form.visitDate} onChange={(event) => update("visitDate", event.target.value)} /></label></div>
        {form.type === "school_fee" && <label className="field-label">Fee amount (SBD)<input type="number" min="0" step="0.01" value={form.amount} onChange={(event) => update("amount", event.target.value)} placeholder="0.00" /></label>}
        <label className="field-label">Visit notes<textarea rows="4" value={form.notes} onChange={(event) => update("notes", event.target.value)} placeholder="What happened during this visit?" /></label>
        {localFieldTest && <section className="field-consent"><h2>Optional story for the website</h2><p>Private visit notes never become a public story. Write separate text here if the people involved agreed to public sharing. An Admin must review it before visitors can see it.</p><label><input type="checkbox" checked={form.includeStory} onChange={event => update("includeStory",event.target.checked)} /> Include a story for review</label>{form.includeStory && <>
          <label className="field-label">Story title<input required maxLength={200} value={form.storyTitle} onChange={event => update("storyTitle",event.target.value)} /></label>
          <label className="field-label">Story text for visitors<textarea required maxLength={5000} rows={5} value={form.storyBody} onChange={event => update("storyBody",event.target.value)} /></label>
          <label className="field-label">Where is the signed permission kept? (form number or folder name)<input required maxLength={200} value={form.storySubjectRef} onChange={event => update("storySubjectRef",event.target.value)} /></label>
          {form.involvesChild && <label className="field-label">Where is the guardian’s signed permission kept? (form number or folder name)<input required maxLength={200} value={form.storyGuardianRef} onChange={event => update("storyGuardianRef",event.target.value)} /></label>}
          {!form.publicShare && <p>Confirm public-sharing permission below before including this story.</p>}
        </>}</section>}
        {isDemo ? <label className="field-label">Private receipt or site photo<input disabled={!isDemo || !canSubmit} type="file" accept="image/*" capture="environment" onChange={async (event) => { const file = event.target.files?.[0]; if (!file || !isDemo || !canSubmit) return; try { const image = new Image(); const url = URL.createObjectURL(file); image.src = url; await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; }); const scale = Math.min(1, 1280 / Math.max(image.width, image.height)); const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale)); canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height); URL.revokeObjectURL(url); const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.72)); if (!blob) throw new Error("Photo could not be prepared."); setEvidence((items) => [...items, { name: file.name.replace(/\\.[^.]+$/, "") + ".jpg", blob, size: blob.size, type: "image/jpeg", private: true }]); notify(isDemo ? "Compressed photo added as private evidence. It stays on this phone in the demo." : "Compressed photo added to this form. Secure upload is unavailable."); } catch { notify("Photo could not be prepared on this device."); } event.target.value = ""; }} /></label> : <p className="field-note">Photo uploads are not available yet. Describe any receipt or site photo in the visit notes.</p>}
        {evidence.length > 0 && <div className="offline-explainer"><strong>{evidence.length} private photo{evidence.length === 1 ? "" : "s"} ready</strong><p>{evidence.map((file) => file.name).join(" · ")}</p></div>}
        <section className="field-consent"><h2>Consent &amp; sharing</h2><p>Confirm consent before saving identifiable details. {isDemo ? "Demo photos stay on this device." : "Private photo upload needs a connected media service."}</p><label><input type="checkbox" checked={form.participantConsent} onChange={(event) => update("participantConsent", event.target.checked)} /> Participant consent recorded</label><label><input type="checkbox" checked={form.peopleShown} onChange={(event) => update("peopleShown", event.target.checked)} /> People appear in the photo or story</label><label><input type="checkbox" checked={form.involvesChild} onChange={(event) => update("involvesChild", event.target.checked)} /> A child is involved</label><label><input type="checkbox" checked={form.guardianConsent} onChange={(event) => update("guardianConsent", event.target.checked)} /> Guardian consent recorded, if a child is involved</label><label><input type="checkbox" checked={form.publicShare} onChange={(event) => update("publicShare", event.target.checked)} /> Participant agreed to public sharing</label></section>
        {!isDemo && !can("field.submit") && <div className="inline-alert" role="status">Your staff account does not have permission to submit field entries.</div>}<div className="field-form-actions"><button type="button" className="field-button secondary" onClick={() => { setLocalTab("home"); navigate("/staff/field/"); }}>Cancel</button><button className="field-button primary" disabled={saving || !canSubmit || (!isDemo && !isOnline)}>{saving ? (isDemo ? "Saving locally…" : "Sending…") : (isDemo ? "Save on this phone" : "Submit field entry")}</button></div>
      </form>}
      {isDemo && tab === "note" && <form className="field-form" onSubmit={saveNote}><div className="offline-explainer"><strong>Private reminder</strong><p>{isDemo ? "Notes save to this device and are excluded from public results." : "Notes are private field entries and are excluded from public results."}</p></div><label className="field-label">What do you need to remember?<textarea rows="7" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Write a short follow-up note…" /></label><div className="field-form-actions"><button type="button" className="field-button secondary" onClick={() => { setLocalTab("home"); navigate("/staff/field/"); }}>Cancel</button><button className="field-button primary" disabled={saving || !note.trim() || !can("field.submit")}>{isDemo ? "Save note locally" : "Submit note"}</button></div></form>}
      {isDemo && <details className="field-demo-controls"><summary>Demo sync controls</summary><p>These controls simulate browser states; they do not contact a server.</p><button onClick={async () => { await appPort.setOffline(!snapshot.offlineOverride); await refresh(); notify(snapshot.offlineOverride ? "Demo connection is online." : "Demo connection is offline."); }}>{snapshot.offlineOverride ? "Simulate online" : "Simulate offline"}</button><button onClick={async () => { await appPort.failNextSync(true); notify("The next demo sync will fail."); }}>Fail next sync</button></details>}
    </main>
    <nav className="field-bottom-nav" aria-label="Field app navigation"><button className={tab === "home" ? "active" : ""} onClick={() => { setLocalTab("home"); navigate("/staff/field/"); }}><span>⌂</span>Home</button><button className={tab === "record" ? "active" : ""} disabled={!canSubmit} onClick={() => startVisit()}><span>▤</span>Record Data</button><button disabled={!isDemo || !canSubmit} className={tab === "note" ? "active" : ""} onClick={() => setLocalTab("note")}><span>＋</span>New Note</button></nav>
  </div>;
}
