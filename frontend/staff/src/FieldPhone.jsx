// Compact phone-first field app with local queue state and explicit connected submission boundaries.
import React, { useEffect, useState } from "react";
import { makeId, today, useApp } from "./context.jsx";
import { deletePhotoFile, readPhotoFile, savePhotoFile } from "./phoneStore.js";
import "./fieldphone.css";

/*
 * Field App preview (demo). A phone-shaped page that shows how the field app
 * works online and offline. It is NOT the installed phone app: it runs inside
 * the staff website so the team can demonstrate the flow.
 *
 * - Offline: a report is saved on the "phone" (browser localStorage) and no
 *   sign-in is needed.
 * - Online: if the staff website is already signed in on this device, that
 *   sign-in (a cookie) is reused. Otherwise the app asks for the same email and
 *   password as soon as it is online, so the server knows who submitted. Then saved reports are sent to
 *   the existing field-entries service for Admin review.
 * - Photos are real: shrunk on the phone, kept in IndexedDB until the server
 *   confirms, then stored as private evidence in the database. A dropped
 *   connection restarts that one small file (a retry); bytes are not resumed.
 * - Only the conflict card under "Demo tools" is still a simulation.
 * The phone's own sign-in uses plain fetch calls (not the shared request helper)
 * so a wrong password or an expired session never signs the admin page out.
 */

const QUEUE_KEY = "srca-field-app-queue-v1";
const PROJECTS_KEY = "srca-field-app-projects-v1";
const KINDS = {
  wash_station: { label: "Water station report", short: "Water station", siteLabel: "Water station name", refLabel: "Station reference or ID", mark: "WA", title: "Water station visit" },
  school_fee: { label: "School-fee support", short: "School fees", siteLabel: "School name", refLabel: "Student reference (no full names)", mark: "ED", title: "School-fee support" },
};

const readJson = (key, fallback) => {
  try { return JSON.parse(window.localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const blankForm = (type) => ({ type, community: "", site: "", visitDate: today(), participantReference: "", amount: "", notes: "", projectId: "", participantConsent: false, involvesChild: false, guardianRef: "", subjectRef: "", consentMethod: "verbal", publicShare: false, photoKind: "site_photo" });

// Shrink a photo on the phone before it is queued, to save mobile data.
async function preparePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
    const draw = (max, quality) => {
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      return new Promise((resolve) => canvas.toBlob((blob) => resolve({ blob, thumb: canvas.toDataURL("image/jpeg", quality) }), "image/jpeg", quality));
    };
    const full = await draw(1280, 0.72);
    const small = await draw(96, 0.6);
    if (!full.blob) throw new Error("This photo could not be prepared.");
    return { id: makeId("photo"), blob: full.blob, name: file.name.replace(/\.[^.]+$/, "") + ".jpg", thumb: small.thumb, originalKb: Math.ceil(file.size / 1024), compressedKb: Math.ceil(full.blob.size / 1024), status: "device" };
  } finally { URL.revokeObjectURL(url); }
}

async function send(url, body) {
  const response = await fetch(url, {
    method: "POST", credentials: "same-origin", redirect: "error",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let data = null;
  try { data = await response.json(); } catch { /* no JSON body */ }
  return { status: response.status, ok: response.ok, data };
}

export function FieldPhone() {
  // Coordinates sign-in, project lookup, temporary attachments, local persistence, and retry behavior.
  const { online: browserOnline } = useApp();
  const [pretendOffline, setPretendOffline] = useState(false);
  const online = browserOnline && !pretendOffline;
  const [screen, setScreen] = useState("home"); // home | wash_station | school_fee
  const [user, setUser] = useState(null); // set only after signing in inside this phone
  const [queue, setQueue] = useState(() => readJson(QUEUE_KEY, []));
  const [projects, setProjects] = useState(() => readJson(PROJECTS_KEY, []));
  const [signIn, setSignIn] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); }, [queue]);
  const waiting = queue.filter((item) => item.status === "waiting" || item.status === "failed");
  const review = queue.filter((item) => item.status === "review");
  const sent = queue.filter((item) => item.status === "sent");


  // Whenever the phone is online (on open, or when the signal comes back), check for an existing
  // sign-in first. The session cookie is kept on this device (8 hours), so someone already signed in
  // to the staff site is recognised and is not asked again. If nobody is signed in, ask now, before
  // they fill in a report. Offline, nobody is asked: reports simply save on the phone.
  useEffect(() => {
    if (!online) { setSignIn(false); return undefined; }
    let cancelled = false;
    (async () => {
      let me = null;
      try {
        const response = await fetch("/auth/me", { credentials: "same-origin", headers: { Accept: "application/json" } });
        if (response.ok) me = await response.json();
      } catch { /* could not reach the server: treat as not signed in for now */ }
      if (cancelled) return;
      if (me?.email) {
        setUser({ name: me.name || me.email, email: me.email });
        setSignIn(false);
        loadProjects();
        const items = queue.filter((row) => row.status === "waiting" || row.status === "failed");
        if (items.length) sendAll(items);
      } else {
        setUser(null);
        setSignIn(true);
      }
    })();
    return () => { cancelled = true; };
  }, [online]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadProjects() {
    try {
      const response = await fetch("/api/staff/project-stories", { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const list = (await response.json()).options?.projects || [];
      setProjects(list);
      window.localStorage.setItem(PROJECTS_KEY, JSON.stringify(list));
    } catch { /* offline or unavailable: keep the saved list */ }
  }

  const updateItem = (id, changes) => setQueue((all) => all.map((row) => row.id === id ? { ...row, ...changes } : row));
  const updatePhoto = (id, changes) => setQueue((all) => all.map((row) => row.id === id && row.photo ? { ...row, photo: { ...row.photo, ...changes } } : row));

  // Send one report: first the text (the server ignores a repeat of the same clientId), then its photo
  // (the server ignores a repeat of the same photo code). So a retry never creates a second copy.
  async function sendOne(item) {
    // Send one queued report and preserve retry state when the server does not confirm acceptance.
    let serverId = item.serverId;
    if (!serverId) {
      const result = await send("/api/staff/field-entries", item.entry);
      if (result.status === 401) return { signIn: true };
      if (!result.ok) {
        const why = result.status === 403 ? "Your account is not allowed to submit field reports." : (result.data?.error || "The server could not accept this report.");
        updateItem(item.id, { status: "failed", error: why });
        return { failed: true };
      }
      serverId = result.data.item.id;
      updateItem(item.id, { serverId });
    }
    if (item.photo && item.photo.status !== "saved") {
      const blob = await readPhotoFile(item.photo.id);
      if (!blob) { updatePhoto(item.id, { status: "failed" }); updateItem(item.id, { status: "failed", error: "The photo file is missing from this phone." }); return { failed: true }; }
      updatePhoto(item.id, { status: "uploading" });
      const body = new FormData();
      body.append("clientAttachmentId", item.photo.id);
      body.append("evidenceType", item.photo.kind || "site_photo");
      body.append("image", blob, "photo.jpg");
      const response = await fetch(`/api/staff/field-entries/${serverId}/evidence`, { method: "POST", credentials: "same-origin", body, redirect: "error" });
      if (response.status === 401) { updatePhoto(item.id, { status: "device" }); return { signIn: true }; }
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        updatePhoto(item.id, { status: "failed" });
        updateItem(item.id, { status: "failed", error: data?.error || "The photo could not be saved." });
        return { failed: true };
      }
      await deletePhotoFile(item.photo.id); // server confirmed: safe to free the phone's copy
      updatePhoto(item.id, { status: "saved" });
    }
    updateItem(item.id, { status: "sent", error: "" });
    return { sent: true };
  }

  // Send every waiting report. Stops at the first sign-in or connection problem.
  async function sendAll(items = waiting) {
    // Attempt the currently queued items in order and refresh the phone queue afterward.
    setBusy(true);
    let sentCount = 0;
    try {
      for (const item of items) {
        let outcome;
        try { outcome = await sendOne(item); }
        catch {
          if (item.photo) updatePhoto(item.id, { status: item.photo.status === "uploading" ? "failed" : item.photo.status });
          setNotice("The connection dropped. Your reports are safe on this phone. Tap Send now to try again.");
          break;
        }
        if (outcome.signIn) { setUser(null); setSignIn(true); setNotice("Please sign in again to send your reports."); break; }
        if (outcome.sent) sentCount += 1;
      }
      if (sentCount) setNotice(`${sentCount} report${sentCount === 1 ? "" : "s"} saved to the server for Admin review.`);
    } finally { setBusy(false); }
  }

  function syncNow() {
    if (!online) return setNotice("You are offline. Reports stay saved on this phone.");
    if (!user) return setSignIn(true);
    sendAll();
  }

  function addConflictDemo() {
    const entry = { title: "Water station visit · Demo station", community: "Demo community", visitDate: today() };
    setQueue((all) => [{ id: makeId("saved"), savedAt: new Date().toISOString(), status: "review", error: "", entry,
      conflict: { phone: "Pump repaired on Monday. Needs a new filter.", other: "Pump repaired on Tuesday. Filter replaced." } }, ...all]);
    setNotice("Demo: the same report was changed in the office while this phone was offline.");
  }
  function resolveConflict(id, keep) {
    setQueue((all) => all.filter((row) => row.id !== id));
    setNotice(keep === "phone" ? "Demo: kept the phone version." : "Demo: used the office version.");
  }

  async function saveReport(form, photo) {
    // Validate and persist a phone report before attempting any connected upload.
    const kind = KINDS[form.type];
    const entry = {
      clientId: makeId("client"),
      type: form.type,
      title: `${kind.title} · ${form.site.trim()}`.slice(0, 200),
      community: form.community.trim(),
      site: form.site.trim(),
      visitDate: form.visitDate,
      participantReference: form.participantReference.trim(),
      amount: form.type === "school_fee" ? Number(form.amount) : null,
      notes: form.notes.trim(),
      consent: { participant: true, guardian: form.involvesChild, publicShare: form.publicShare, method: form.consentMethod, subjectRef: form.subjectRef.trim(), guardianRef: form.involvesChild ? form.guardianRef.trim() : "" },
      involvesChild: form.involvesChild,
      peopleInMedia: [],
      ...(form.projectId ? { projectId: form.projectId } : {}),
    };
    let queuedPhoto = null;
    if (photo) {
      try { await savePhotoFile(photo.id, photo.blob); }
      catch { setNotice("This phone could not store the photo. The report was not saved. Try again without the photo."); return; }
      const { blob, ...details } = photo; // the file itself stays in IndexedDB, not in the report
      queuedPhoto = { ...details, kind: form.photoKind };
    }
    const item = { id: makeId("saved"), savedAt: new Date().toISOString(), status: "waiting", error: "", entry, ...(queuedPhoto ? { photo: queuedPhoto } : {}) };
    setQueue((all) => [item, ...all]);
    setScreen("home");
    if (!online) return setNotice("Saved on this device. It will be sent when you are back online.");
    if (!user) { setNotice("Saved on this phone. Sign in to send it."); return setSignIn(true); }
    await sendAll([item]);
  }

  async function signInSubmit(email, password) {
    // Submit credentials to the staff sign-in endpoint; the server creates and validates the session.
    const result = await send("/auth/password", { email, password }).catch(() => null);
    if (!result) return "Could not reach the server. Check your connection.";
    if (!result.ok) return result.data?.error || "Sign-in did not work. Try again.";
    setUser({ name: result.data?.name || email, email });
    setSignIn(false);
    loadProjects();
    // Send whatever is waiting now that we know who is submitting.
    const items = queue.filter((row) => row.status === "waiting" || row.status === "failed");
    if (items.length) sendAll(items);
    return "";
  }

  return (
    <main className="phone-page">
      <aside className="phone-explainer">
        <a href="/staff/admin" className="phone-back">← Back to admin</a>
        <p className="eyebrow">FIELD APP PREVIEW</p>
        <h1>How the field app works</h1>
        <p>This is a preview of the phone app, shown on a phone-sized screen. Try it both ways:</p>
        <ol>
          <li><strong>Offline.</strong> Turn the connection off, fill in a report and save it. No sign-in is needed. It waits on the phone.</li>
          <li><strong>Online.</strong> Turn the connection on. If you are already signed in to the staff site it uses that; otherwise it asks for your staff email and password right away, then sends reports for Admin review.</li>
        </ol>
        <label className="phone-switch">
          <input type="checkbox" checked={pretendOffline} onChange={(event) => setPretendOffline(event.target.checked)} />
          <span>Pretend this phone has no signal</span>
        </label>
        {!browserOnline && <p className="phone-note">Your computer is offline, so the phone is offline too.</p>}
        <p className="phone-note">Photos are shrunk on the phone, kept there until the server confirms, then stored privately in the database. If the connection drops, the photo is sent again from the start.</p>
      </aside>
      <section className="phone-stage" aria-label="Field app preview">
        <div className="phone-frame">
          <div className="phone-screen">
            <PhoneHeader online={online} user={user} />
            {/* Shown only on a real phone-sized screen (see fieldphone.css); on a computer the side panel has these controls. */}
            <div className="ph-tools">
              <button type="button" className="ph-tool" onClick={() => setPretendOffline(!pretendOffline)} disabled={!browserOnline}>{online ? "Go offline" : "Go online"}</button>
              <a href="/staff/admin" className="ph-tool">Back to admin</a>
            </div>
            {screen === "home" ? (
              <Home online={online} user={user} waiting={waiting} review={review} sent={sent} busy={busy} notice={notice} onConflict={addConflictDemo} onResolve={resolveConflict}
                onOpen={setScreen} onSync={syncNow} onDismiss={() => setNotice("")}
                onRemove={(id) => { const gone = queue.find((row) => row.id === id); if (gone?.photo) deletePhotoFile(gone.photo.id).catch(() => {}); setQueue((all) => all.filter((row) => row.id !== id)); }} />
            ) : (
              <ReportForm key={screen} type={screen} projects={projects} onCancel={() => setScreen("home")} onSave={saveReport} />
            )}
            {signIn && <SignInSheet pending={waiting.length} onSubmit={signInSubmit} onCancel={() => setSignIn(false)} />}
          </div>
        </div>
      </section>
    </main>
  );
}

function PhoneHeader({ online, user }) {
  return (
    <header className="ph-top">
      <div><strong>SR&amp;C Field</strong><small>{user ? user.name : "Not signed in"}</small></div>
      <span className={"ph-chip " + (online ? "ph-online" : "ph-offline")}><i />{online ? "Online" : "Offline"}</span>
    </header>
  );
}

function Home({ online, user, waiting, review, sent, busy, notice, onConflict, onResolve, onOpen, onSync, onDismiss, onRemove }) {
  return (
    <div className="ph-body">
      <h2 className="ph-heading">What are you reporting?</h2>
      <div className="ph-choices">
        {Object.entries(KINDS).map(([type, kind]) => (
          <button key={type} type="button" className={"ph-choice ph-" + type} onClick={() => onOpen(type)}>
            <span className="ph-mark">{kind.mark}</span>
            <span><strong>{kind.label}</strong><small>{type === "wash_station" ? "Check on a station and record its condition" : "Record fees paid for a student"}</small></span>
          </button>
        ))}
      </div>
      <div className={"ph-status " + (online ? "" : "ph-status-off")}>
        <strong>{online ? (waiting.length ? `${waiting.length} waiting to send` : "Everything is sent") : "Offline: reports save on this phone"}</strong>
        <p>{online ? (user ? "Signed in. Reports send automatically." : "Sign in to send your reports.") : "No sign-in needed until you are back online."}</p>
        <button type="button" className="ph-button" onClick={onSync} disabled={busy || !waiting.length}>{busy ? "Sending…" : "Send now"}</button>
      </div>
      {notice && <p className="ph-notice" role="status">{notice} <button type="button" onClick={onDismiss} aria-label="Dismiss message">✕</button></p>}
      {waiting.length > 0 && <h3 className="ph-sub">Saved on this phone</h3>}
      {waiting.map((item) => (
        <article className="ph-card" key={item.id}>
          <strong>{item.entry.title}</strong>
          <small>{item.entry.community} · {item.entry.visitDate}</small>
          <span className={"ph-tag " + (item.status === "failed" ? "ph-tag-bad" : "")}>{itemLabel(item, online, busy)}</span>
          {item.photo && <PhotoLine photo={item.photo} />}
          {item.error && <p className="ph-error">{item.error}</p>}
          {item.status === "failed" && <><button type="button" className="ph-link" onClick={onSync}>Try again</button><button type="button" className="ph-link" onClick={() => onRemove(item.id)}>Delete this report</button></>}
        </article>
      ))}
      {sent.length > 0 && <h3 className="ph-sub">Sent</h3>}
      {sent.slice(0, 4).map((item) => (
        <article className="ph-card ph-card-sent" key={item.id}>
          <strong>{item.entry.title}</strong>
          <small>{item.entry.community} · {item.entry.visitDate}</small>
          <span className="ph-tag ph-tag-good">✓ Saved to server</span>
          {item.photo && <PhotoLine photo={item.photo} />}
        </article>
      ))}
      {review.length > 0 && <h3 className="ph-sub">Needs your decision</h3>}
      {review.map((item) => (
        <article className="ph-card" key={item.id}>
          <strong>{item.entry.title}</strong>
          <span className="ph-tag ph-tag-bad">Changed in two places</span>
          <div className="ph-compare"><div><small>Your phone</small><p>{item.conflict.phone}</p></div><div><small>Office version</small><p>{item.conflict.other}</p></div></div>
          <div className="ph-two"><button type="button" className="ph-button" onClick={() => onResolve(item.id, "phone")}>Keep mine</button><button type="button" className="ph-button ph-alt" onClick={() => onResolve(item.id, "office")}>Use office</button></div>
        </article>
      ))}
      <details className="ph-demo"><summary>Demo tools</summary><p>Shows a feature that will work later. Nothing is sent.</p><button type="button" className="ph-link" onClick={onConflict}>Show a conflict example</button></details>
    </div>
  );
}

// One honest status label per report. "Saved to server" appears only after the server confirmed.
function itemLabel(item, online, busy) {
  if (item.status === "failed") return "Failed. Tap to retry";
  if (busy && (item.photo?.status === "uploading" || !item.serverId)) return "Uploading";
  return online ? "Saved on this device" : "Waiting for connection";
}

const PHOTO_LABELS = { device: "Photo saved on this device", uploading: "Photo uploading", failed: "Photo failed. Will retry from the start", saved: "Photo saved to server" };
function PhotoLine({ photo }) {
  return <div className="ph-photo"><img src={photo.thumb} alt="" width="40" height="40" /><div><small>{PHOTO_LABELS[photo.status] || PHOTO_LABELS.device} · {photo.compressedKb} KB (was {photo.originalKb} KB)</small></div></div>;
}

function ReportForm({ type, projects, onCancel, onSave }) {
  const kind = KINDS[type];
  const [form, setForm] = useState(() => blankForm(type));
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [photoError, setPhotoError] = useState("");
  const pickPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPhotoError("");
    try { setPhoto(await preparePhoto(file)); } catch { setPhotoError("That photo could not be prepared. Try another."); }
  };
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const fee = type === "school_fee";
  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    await onSave(form, photo);
  };
  return (
    <form className="ph-body ph-form" onSubmit={submit}>
      <button type="button" className="ph-link ph-cancel" onClick={onCancel}>← Back</button>
      <h2 className="ph-heading">{kind.label}</h2>
      <label>Community<input required maxLength={200} value={form.community} onChange={set("community")} autoComplete="off" /></label>
      <label>{kind.siteLabel}<input required maxLength={120} value={form.site} onChange={set("site")} autoComplete="off" /></label>
      <label>Visit date<input required type="date" max={today()} value={form.visitDate} onChange={set("visitDate")} /></label>
      <label>{kind.refLabel}<input required maxLength={200} value={form.participantReference} onChange={set("participantReference")} autoComplete="off" /></label>
      {fee && <label>Amount paid (SBD)<input required type="number" inputMode="decimal" min="0" step="0.01" value={form.amount} onChange={set("amount")} /></label>}
      {projects.length > 0 && <label>Project<select value={form.projectId} onChange={set("projectId")}><option value="">Default field project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>}
      <label>{fee ? "Notes (what the fees covered)" : "Notes (station condition, repairs needed)"}<textarea rows={3} maxLength={5000} value={form.notes} onChange={set("notes")} /></label>
      <div className="ph-photo-field">
        <label>Photo (optional)<input type="file" accept="image/*" capture="environment" onChange={pickPhoto} /></label>
        <label>This photo is a<select value={form.photoKind} onChange={set("photoKind")}><option value="site_photo">Site photo</option><option value="receipt">Receipt</option></select></label>
        {photo && <PhotoLine photo={photo} />}
        {photoError && <p className="ph-error" role="alert">{photoError}</p>}
        <p className="ph-hint">Private. Only you and Admins can see it. It is never shown on the public website.</p>
      </div>
      <fieldset>
        <legend>Consent</legend>
        <label className="ph-check"><input required type="checkbox" checked={form.participantConsent} onChange={set("participantConsent")} /><span>The person or community agreed to this being recorded</span></label>
        <label className="ph-check"><input type="checkbox" checked={form.involvesChild} onChange={set("involvesChild")} /><span>A child is involved</span></label>
        {form.involvesChild && <label>Guardian reference (no full name)<input required maxLength={200} value={form.guardianRef} onChange={set("guardianRef")} autoComplete="off" /></label>}
        <label>Who gave permission (private reference)<input required maxLength={200} value={form.subjectRef} onChange={set("subjectRef")} autoComplete="off" /></label>
        <label>How was permission given?<select value={form.consentMethod} onChange={set("consentMethod")}><option value="verbal">Said aloud</option><option value="written">Written</option></select></label>
        <p className="ph-hint">We record who asked (you), when, and how. The reference lets the office find the permission later without storing a name.</p>
        <label className="ph-check"><input type="checkbox" checked={form.publicShare} onChange={set("publicShare")} /><span>OK to share results publicly without names</span></label>
      </fieldset>
      <p className="ph-hint">Saves on this phone first. Sends when you are online and signed in.</p>
      <button className="ph-button ph-big" disabled={saving}>{saving ? "Saving…" : "Save report"}</button>
    </form>
  );
}

function SignInSheet({ pending, onSubmit, onCancel }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setWorking(true); setError("");
    const message = await onSubmit(email.trim(), password);
    if (message) { setError(message); setWorking(false); }
  };
  return (
    <div className="ph-sheet" role="dialog" aria-modal="true" aria-labelledby="ph-signin-title">
      <form className="ph-sheet-card" onSubmit={submit}>
        <h2 id="ph-signin-title">Sign in</h2>
        <p>{pending ? `${pending} report${pending === 1 ? " is" : "s are"} waiting. ` : ""}Use your staff email and password so the office knows who sent your reports.</p>
        <label>Email<input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <p className="ph-error" role="alert">{error}</p>}
        <button className="ph-button ph-big" disabled={working}>{working ? "Signing in…" : (pending ? "Sign in and send" : "Sign in")}</button>
        <button type="button" className="ph-link" onClick={onCancel}>Not now</button>
      </form>
    </div>
  );
}
