// Staff editor for public-map project and business summaries with coarse location controls.
import React, { useEffect, useState } from "react";
import { request } from "./api.js";
import { useApp } from "./context.jsx";

// Map administration: project and business details, a general place and an explicit
// "Show on the public map" choice. Nothing appears on the public map until this is switched on.

const fieldErrors = (error) => error.details?.fields || {};

function MapEntryForm({ entry, canEdit, onSaved }) {
  // Sends public visibility and location changes to the server, which validates and rounds coordinates.
  const { notify } = useApp();
  const [form, setForm] = useState({ name: entry.name, summary: entry.summary, locationName: entry.locationName || "", latitude: entry.latitude ?? "", longitude: entry.longitude ?? "", visible: entry.visible });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const save = async (event) => {
    event.preventDefault();
    setBusy(true); setErrors({}); setMessage("");
    try {
      await request(`/api/staff/map-entries/${entry.kind}/${encodeURIComponent(entry.id)}`, { method: "PATCH", body: { ...form, latitude: form.latitude === "" ? null : Number(form.latitude), longitude: form.longitude === "" ? null : Number(form.longitude) } });
      setMessage(form.visible ? "Saved. This is now shown on the public map." : "Saved privately. It is not shown on the public map.");
      notify(form.visible ? "Saved and shown on the public map." : "Saved. Not shown on the public map.");
      onSaved();
    } catch (error) { setErrors(fieldErrors(error)); setMessage(error.message); }
    finally { setBusy(false); }
  };
  const error = (key) => errors[key] && <span className="error-note" role="alert">{errors[key]}</span>;
  return (
    <form className="map-entry" onSubmit={save}>
      <h3>{entry.name} <span className={"tag " + (entry.visible ? "tag-verified" : "tag-private")}>{entry.visible ? "On public map" : "Not on map"}</span></h3>
      <label className="form-label">Name *<input className="text-input" value={form.name} disabled={!canEdit} onChange={set("name")} />{error("name")}</label>
      <label className="form-label">Public description (shown with the map pin)<textarea className="text-input" rows={3} maxLength={2000} value={form.summary} disabled={!canEdit} onChange={set("summary")} />{error("summary")}</label>
      <label className="form-label">General place (an island or province, not a home or exact site)<input className="text-input" value={form.locationName} disabled={!canEdit} onChange={set("locationName")} />{error("locationName")}</label>
      <div className="photo-picker">
        <label className="form-label">Latitude (about -12.3 to -6.1)<input className="text-input" inputMode="decimal" value={form.latitude} disabled={!canEdit} onChange={set("latitude")} />{error("latitude")}</label>
        <label className="form-label">Longitude (about 155.2 to 167.8)<input className="text-input" inputMode="decimal" value={form.longitude} disabled={!canEdit} onChange={set("longitude")} />{error("longitude")}</label>
      </div>
      <p className="form-hint">Coordinates are rounded to about 1 km before they are saved, so no exact location is ever public.</p>
      <label className="photo-confirm"><input type="checkbox" checked={form.visible} disabled={!canEdit} onChange={set("visible")} /> Show this on the public map</label>
      {canEdit && <button className="button button-primary" disabled={busy}>{busy ? "Saving…" : form.visible ? "Save and show on map" : "Save (private)"}</button>}
      {message && <p className="inline-alert" role="status">{message}</p>}
    </form>
  );
}

export function MapAdmin() {
  // Loads the map inventory; only callers with publish capability can edit visibility.
  const { can } = useApp();
  const [items, setItems] = useState(null);
  const [problem, setProblem] = useState("");
  const load = () => request("/api/staff/map-entries").then((result) => setItems(result.items)).catch((error) => setProblem(error.message));
  useEffect(() => { load(); }, []);
  if (problem) return <p className="error-note" role="alert">{problem}</p>;
  if (!items) return <p className="muted">Loading map entries…</p>;
  const group = (kind, title) => (
    <section className="panel detail-card" key={kind}>
      <div className="panel-heading"><div><h2>{title}</h2><p>Hidden until you switch on “Show this on the public map”.</p></div></div>
      {items.filter((item) => item.kind === kind).map((item) => <MapEntryForm key={item.id + item.visible} entry={item} canEdit={can("content.publish")} onSaved={load} />)}
      {!items.some((item) => item.kind === kind) && <p className="muted">None yet.</p>}
    </section>
  );
  return <>{group("project", "Projects")}{group("business", "Businesses")}</>;
}
