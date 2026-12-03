import React, { useCallback, useEffect, useState } from "react";
import { request } from "./api.js";

// Permissions recorded for one field report: who recorded each, when and how, with Withdraw
// and "Record permission". Withdrawing stops public use at once; it does not delete anything.
const PURPOSES = { record_activity: "Record this activity", share_anonymous_result: "Share results publicly without names" };
const newId = () => `consent-${crypto.randomUUID()}`;

export function ConsentPanel({ entryId, canChange, onChanged }) {
  const [items, setItems] = useState(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ purpose: "share_anonymous_result", subjectRef: "", method: "verbal", guardianRef: "" });
  const base = `/api/staff/field-entries/${encodeURIComponent(entryId)}/consents`;

  const load = useCallback(() => request(base).then((result) => setItems(result.items || [])).catch((error) => setProblem(error.message)), [base]);
  useEffect(() => { load(); }, [load]);

  async function run(action) {
    setBusy(true); setProblem("");
    try { await action(); await load(); onChanged?.(); }
    catch (error) { setProblem(error.message || "That could not be saved."); }
    finally { setBusy(false); }
  }
  const withdraw = (id) => run(() => request(`/api/staff/consents/${encodeURIComponent(id)}/withdraw`, { method: "POST", body: {} }));
  const record = (event) => {
    event.preventDefault();
    return run(() => request(base, { method: "POST", body: {
      clientConsentId: newId(), purpose: form.purpose, decision: "granted", method: form.method,
      subjectRef: form.subjectRef.trim(), guardianRequired: Boolean(form.guardianRef.trim()), guardianRef: form.guardianRef.trim(),
    } }));
  };

  if (!items) return problem ? <div className="inline-alert alert-warn">Permissions could not be loaded. {problem}</div> : <p className="muted">Loading permissions…</p>;
  const current = items.filter((item) => !item.supersededAt);
  return <section className="panel detail-card"><h2>Recorded permissions</h2>
    <p className="form-hint">Each line is one permission: who recorded it, when and how. Withdrawing stops public use right away; it does not delete the record.</p>
    {problem && <div className="inline-alert alert-warn" role="alert">{problem}</div>}
    <ul className="consent-records">{current.map((item) => <li key={item.id}>
      <strong>{PURPOSES[item.purpose] || item.purpose}</strong>
      <span>{item.withdrawnAt ? "Withdrawn" : item.decision === "granted" ? "Granted" : "Declined"}
        {item.origin === "legacy_checkbox" ? " · Old checkbox (no person or date confirmed)" : ` · ${item.method}`}
        {item.subjectRef ? ` · Ref ${item.subjectRef}` : ""}{item.guardianRef ? ` · Guardian ref ${item.guardianRef}` : ""}
        {` · ${new Date(item.recordedAt).toLocaleString()}`}</span>
      {canChange && !item.withdrawnAt && <button type="button" className="button button-danger-quiet" disabled={busy} onClick={() => withdraw(item.id)}>Withdraw</button>}
    </li>)}{!current.length && <li>No permissions recorded.</li>}</ul>
    {canChange && <form onSubmit={record} className="consent-form"><h3>Record a permission</h3>
      <label>For<select value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })}>{Object.entries(PURPOSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Who gave it (private reference)<input required maxLength={200} value={form.subjectRef} onChange={(e) => setForm({ ...form, subjectRef: e.target.value })} /></label>
      <label>How<select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}><option value="verbal">Said aloud</option><option value="written">Written</option></select></label>
      <label>Guardian reference (only if a child is involved)<input maxLength={200} value={form.guardianRef} onChange={(e) => setForm({ ...form, guardianRef: e.target.value })} /></label>
      <button className="button button-secondary" disabled={busy}>Save permission</button></form>}
  </section>;
}
