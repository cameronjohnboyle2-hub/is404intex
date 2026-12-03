import React, { useEffect, useRef, useState } from "react";
import { request } from "./api.js";

// Admin-only permanent deletion with two confirmations. The server checks both steps again,
// so hiding this button is only a courtesy. Cancelling at either step changes nothing.
const NAMES = { field: "field report", story: "story", inquiry: "inquiry" };

export function DeleteRecord({ kind, id, title, onDeleted }) {
  const [step, setStep] = useState(0); // 0 closed, 1 "is this the record?", 2 "type DELETE"
  const [plan, setPlan] = useState(null);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const opener = useRef(null);
  const first = useRef(null);
  const base = `/api/staff/permanent-deletions/${kind}/${encodeURIComponent(id)}`;

  // Move keyboard focus into each step, and back to the button when the dialog closes.
  useEffect(() => { if (step) first.current?.focus(); }, [step]);
  function close() { setStep(0); setPlan(null); setTyped(""); setProblem(""); opener.current?.focus(); }
  useEffect(() => {
    if (!step) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) close();
      if (event.key === "Tab") { // keep keyboard focus inside the dialog while it is open
        const items = [...document.querySelectorAll(".modal-card button:not([disabled]), .modal-card input")];
        if (!items.length) return;
        const at = items.indexOf(document.activeElement);
        if (event.shiftKey && at <= 0) { event.preventDefault(); items[items.length - 1].focus(); }
        else if (!event.shiftKey && at === items.length - 1) { event.preventDefault(); items[0].focus(); }
        else if (at === -1) { event.preventDefault(); items[0].focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  async function confirmRecord() {
    if (busy) return;
    setBusy(true); setProblem("");
    try { setPlan(await request(`${base}/prepare`, { method: "POST", body: { confirmed: true } })); setStep(2); }
    catch (error) { setProblem(error.message); }
    finally { setBusy(false); }
  }
  async function deleteNow() {
    if (busy || typed !== "DELETE") return;
    setBusy(true); setProblem("");
    try { await request(base, { method: "DELETE", body: { token: plan.token, confirmation: typed } }); setStep(0); onDeleted?.(); }
    catch (error) { setProblem(error.message); setBusy(false); return; }
    setBusy(false);
  }

  return <section className="panel detail-card danger-zone">
    <h2>Permanent deletion</h2>
    <p className="form-hint">Deleting erases this {NAMES[kind]} from the database for good. This is different from withdrawing permission or unpublishing, which keeps the record.</p>
    <button type="button" ref={opener} className="button button-danger" onClick={() => setStep(1)}>Permanently delete this {NAMES[kind]}…</button>
    {step > 0 && <div className="modal-backdrop"><div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="delete-title">
      {step === 1 && <>
        <h2 id="delete-title">Step 1 of 2: is this the right {NAMES[kind]}?</h2>
        <dl className="delete-facts"><dt>Type</dt><dd>{NAMES[kind]}</dd><dt>Name</dt><dd>{title}</dd><dt>ID</dt><dd>{id}</dd></dl>
        {problem && <div className="inline-alert alert-warn" role="alert">{problem}</div>}
        <div className="stacked-actions">
          <button type="button" ref={first} className="button button-secondary" onClick={close} disabled={busy}>Cancel, keep it</button>
          <button type="button" className="button button-danger" onClick={confirmRecord} disabled={busy}>{busy ? "Checking…" : "Yes, this is the one"}</button>
        </div>
      </>}
      {step === 2 && plan && <>
        <h2 id="delete-title">Step 2 of 2: this cannot be undone</h2>
        <p><strong>{plan.label.type}: {plan.label.title}</strong> (ID {plan.label.id}) will be permanently erased, with:</p>
        <ul className="delete-list">{plan.consequences.map((line) => <li key={line}>{line}</li>)}</ul>
        <p className="form-hint">Copies in database backups or files someone already downloaded are not erased. The activity log keeps only who deleted it and when.</p>
        <label htmlFor="delete-confirm">Type <strong>DELETE</strong> to continue</label>
        <input id="delete-confirm" ref={first} value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" spellCheck="false" />
        {problem && <div className="inline-alert alert-warn" role="alert">{problem}</div>}
        <div className="stacked-actions">
          <button type="button" className="button button-secondary" onClick={close} disabled={busy}>Cancel, keep it</button>
          <button type="button" className="button button-danger" onClick={deleteNow} disabled={busy || typed !== "DELETE"}>{busy ? "Deleting…" : "Permanently delete"}</button>
        </div>
      </>}
    </div></div>}
  </section>;
}
