// Connected media editor for project, business, and story images with consent-aware publication controls.
import React, { useEffect, useState } from "react";
import { request } from "./api.js";
import { useApp } from "./context.jsx";

// One photo place (a project, business or story): Upload, Preview, Replace, Remove,
// Publish, Withdraw and (Admin) Download. A new upload is private until an Admin publishes it.

async function sendForm(url, formData) {
  // Upload multipart image data with the same-origin session cookie and reject unconfirmed responses.
  const response = await fetch(url, { method: "POST", credentials: "same-origin", body: formData, redirect: "error" });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || "The photo could not be saved. Your form is still filled in.");
  return data;
}

const blankPerson = () => ({ reference: "", isChild: false, guardianReference: "" });

export function PhotoSlot({ kind, targetId, label }) {
  // Keeps uploaded media private until an authorized reviewer publishes it; withdrawal removes public access.
  const { can, notify } = useApp();
  const url = `/api/staff/photo-slots/${kind}/${encodeURIComponent(targetId)}`;
  const [slot, setSlot] = useState(null);
  const [canDownload, setCanDownload] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);
  const [alt, setAlt] = useState("");
  const [permission, setPermission] = useState(false);
  const [people, setPeople] = useState([]);

  const load = () => request(url).then((result) => { setSlot(result.photo); setCanDownload(Boolean(result.canDownload)); setError(""); }).catch((e) => setError(e.message));
  useEffect(() => { setSlot(undefined); load(); }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (work, success) => {
    setBusy(true); setError("");
    try { await work(); await load(); notify(success); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const upload = (event) => {
    event.preventDefault();
    const data = new FormData();
    data.append("image", file);
    data.append("alt", alt);
    data.append("permissionConfirmed", String(permission));
    data.append("people", JSON.stringify(people));
    data.append("expectedPhotoId", slot?.id || "");
    return act(async () => { await sendForm(url, data); setFile(null); setAlt(""); setPermission(false); setPeople([]); },
      "Photo saved privately. It is not public until an Admin publishes it.");
  };
  const post = (suffix, method = "POST") => () => request(url + suffix, { method, body: { expectedPhotoId: slot.id } });
  const updatePerson = (index, changes) => setPeople((list) => list.map((p, i) => (i === index ? { ...p, ...changes } : p)));

  if (slot === undefined) return <p className="muted">Loading photo…</p>;
  const canPublish = can("media.review");
  return (
    <section className="photo-slot" aria-label={`${label} photo`}>
      <h3>{label}</h3>
      {error && <p className="error-note" role="alert">{error}</p>}
      {slot ? (
        <>
          <img src={slot.previewUrl} alt={slot.alt} className="photo-slot-preview" />
          <p><span className={"tag " + (slot.isPublic ? "tag-verified" : "tag-private")}>{slot.isPublic ? "Public" : slot.status === "withdrawn" ? "Withdrawn" : "Private draft"}</span> {Math.ceil(slot.bytes / 1024)} KB · {slot.width}×{slot.height}</p>
          <p>{slot.alt}</p>
          <div className="photo-permissions"><strong>Permissions recorded</strong>
            <p>{slot.permissions.permissionConfirmed ? "SR&C confirmed it has permission to share this photo publicly." : "No permission confirmation is recorded."}
              {slot.permissions.peopleShown ? ` ${slot.permissions.peopleShown} ${slot.permissions.peopleShown === 1 ? "person is" : "people are"} shown; permission ${slot.permissions.allPermissionsGranted ? "is granted for everyone" : "is missing or withdrawn"}.` : " No people are shown."}
              {slot.permissions.childrenShown ? ` Guardian permission ${slot.permissions.allGuardiansRecorded ? "is recorded" : "is NOT fully recorded"}.` : ""}</p>
            {slot.problems.length > 0 && !slot.isPublic && <p className="error-note">Cannot publish yet: {slot.problems.join(" ")}</p>}
          </div>
          <div className="photo-actions">
            {canDownload && <a className="button button-secondary" href={slot.previewUrl + "?download=1"}>Download</a>}
            {canPublish && !slot.isPublic && <button type="button" className="button button-primary" disabled={busy || slot.problems.length > 0} onClick={() => act(post("/publish"), "Photo published.")}>Publish photo</button>}
            {slot.isPublic && can("content.publish") && <button type="button" className="button button-secondary" disabled={busy} onClick={() => act(post("/withdraw"), "Photo withdrawn. It is no longer public.")}>Withdraw</button>}
            {can("content.publish") && <button type="button" className="button button-danger-quiet" disabled={busy} onClick={() => act(post("", "DELETE"), "Photo removed.")}>Remove</button>}
          </div>
        </>
      ) : <p className="muted">No photo yet.</p>}
      {can("content.edit") && (
        <form onSubmit={upload} className="photo-form">
          <h4>{slot ? "Replace photo" : "Upload photo"}</h4>
          <label className="form-label">Photo (JPEG, PNG or WebP, up to 6 MB)<input className="text-input" type="file" accept="image/jpeg,image/png,image/webp" required onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
          <label className="form-label">Describe the photo for visitors who cannot see it *<input className="text-input" required maxLength={500} value={alt} onChange={(e) => setAlt(e.target.value)} /></label>
          {people.map((person, index) => (
            <fieldset key={index} className="photo-person"><legend>Person {index + 1}</legend>
              <label className="form-label">Name or private reference *<input className="text-input" required maxLength={200} value={person.reference} onChange={(e) => updatePerson(index, { reference: e.target.value })} /></label>
              <label><input type="checkbox" checked={person.isChild} onChange={(e) => updatePerson(index, { isChild: e.target.checked })} /> This person is a child</label>
              {person.isChild && <label className="form-label">Guardian reference *<input className="text-input" required maxLength={200} value={person.guardianReference} onChange={(e) => updatePerson(index, { guardianReference: e.target.value })} /></label>}
              <button type="button" className="button button-secondary" onClick={() => setPeople((list) => list.filter((_, i) => i !== index))}>Remove person</button>
            </fieldset>
          ))}
          <button type="button" className="button button-secondary" onClick={() => setPeople((list) => [...list, blankPerson()])}>Add a person shown in the photo</button>
          <label className="photo-confirm"><input type="checkbox" required checked={permission} onChange={(e) => setPermission(e.target.checked)} /> SR&C has permission to share this photo publicly, including from every person shown *</label>
          <button className="button button-primary" disabled={busy || !file}>{busy ? "Saving…" : slot ? "Replace photo" : "Save photo (private)"}</button>
        </form>
      )}
    </section>
  );
}

// Picker for project, business and story photos on the website content page.
export function PhotosPanel() {
  // Chooses a supported content target before mounting its individual photo workflow.
  const [targets, setTargets] = useState(null);
  const [kind, setKind] = useState("project");
  const [targetId, setTargetId] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => { request("/api/staff/photo-targets").then(setTargets).catch((e) => setProblem(e.message)); }, []);
  const choices = targets?.[kind] || [];
  useEffect(() => { setTargetId(choices[0]?.id || ""); }, [kind, targets]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = choices.find((item) => item.id === targetId);
  return (
    <section className="panel detail-card photos-panel">
      <div className="panel-heading"><div><h2>Photos</h2><p>Upload a photo for a project, business or story. New photos stay private until an Admin publishes them.</p></div></div>
      {problem && <p className="error-note" role="alert">{problem}</p>}
      <div className="photo-picker">
        <label className="form-label">Photo is for a<select className="text-input" value={kind} onChange={(e) => setKind(e.target.value)}><option value="project">Project</option><option value="business">Business</option><option value="story">Story</option></select></label>
        <label className="form-label">Which one<select className="text-input" value={targetId} onChange={(e) => setTargetId(e.target.value)}>{choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      </div>
      {chosen ? <PhotoSlot kind={kind} targetId={chosen.id} label={chosen.name} /> : <p className="muted">Nothing to attach a photo to yet.</p>}
    </section>
  );
}
