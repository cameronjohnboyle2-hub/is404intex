// The staff React access editor submits Admin account changes to Express and retains field errors for correction when the server rejects a save.
import React, { useEffect, useRef, useState } from 'react';
import { request as staffRequest } from './api.js';

// Return a blank staff-account form with active access initially selected.
const emptyForm = () => ({ firstName: '', lastName: '', email: '', role: '', password: '', active: true });

// Render Admin account creation, editing and deletion with field errors and confirmed-save feedback.
export function StaffManagement() {
  const [staff, setStaff] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  const inFlight = useRef(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);

  // Forward the supplied path, method and body through the shared authenticated staff request helper.
  async function request(path = '', method = 'GET', body) {
    return staffRequest('/api/staff/users' + path, { method, body });
  }
  // Load the staff account list and update React state after the service responds.
  async function load() {
    const result = await request();
    if (!Array.isArray(result?.items)) throw new Error('The staff list could not be read. Please refresh it.');
    setStaff(result.items);
  }
  useEffect(() => { load().catch(error => setError(error.message)); }, []);
  // Clear editing/deletion selection, form values and field errors after the current operation.
  function reset() { setEditing(null); setForm(emptyForm()); setDeleting(null); setFields({}); }
  // Populate the account form from the selected staff record while leaving its password blank.
  function edit(person) {
    setEditing(person.id); setForm({ ...person, password: '' });
    setError(''); setMessage(''); setDeleting(null); setFields({});
  }
  // Reload staff accounts and display a recoverable error if the list cannot be read.
  async function refreshList() {
    setError('');
    try { await load(); }
    catch (error) { setError(error.message); }
  }
  // Create or update the selected staff account once, retain server field errors and reload after acknowledgment.
  async function save(event) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setMessage(''); setFields({});
    try {
      const result = await request(editing ? '/' + encodeURIComponent(editing) : '', editing ? 'PATCH' : 'POST', form);
      if (!result?.id) throw new Error('The save was not confirmed. Check the staff list before submitting again.');
      if (result.sessionChanged) { window.location.assign('/staff/sign-in'); return; }
      const message = editing ? 'Staff record updated. Existing sessions were signed out.' : `Staff member created. ID: ${result.id}`;
      reset(); setMessage(message);
      try { await load(); }
      catch { setError('The staff record was saved, but the list could not refresh. Refresh the list before making another change.'); }
    } catch (error) {
      setError(error.message); setFields(error.details?.fields || {});
    } finally { inFlight.current = false; setBusy(false); }
  }
  // Request deletion of the selected account and let server reference/access safeguards decide whether it can be removed.
  async function remove(person) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setMessage('');
    try {
      await request('/' + encodeURIComponent(person.id), 'DELETE');
      reset(); setMessage('Staff record deleted.');
      try { await load(); }
      catch { setError('The staff record was deleted, but the list could not refresh. Please refresh the list.'); }
    } catch (error) { setError(error.message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  // Update one local form value without mutating the current React state object.
  function field(key, value) {
    setForm(current => ({ ...current, [key]: value }));
    setFields(current => ({ ...current, [key]: undefined }));
  }
  // Return accessibility attributes linking a staff field to its server validation message.
  function fieldProps(key) {
    return { 'aria-invalid': Boolean(fields[key]), 'aria-describedby': fields[key] ? `staff-${key}-error` : undefined };
  }
  // Render the server validation message associated with the specified field.
  function fieldError(key) {
    return fields[key] && <p id={`staff-${key}-error`} className="error-note">{fields[key]}</p>;
  }

  return <section className="page-content">
    <div className="page-heading"><div><p className="eyebrow">ADMINISTRATION</p><h1>Staff management</h1>
      <p>Create staff logins, update roles, and manage access.</p></div></div>
    {error && <p className="inline-alert error-note" role="alert">{error}</p>}
    {message && <p className="inline-alert alert-good" role="status">{message}</p>}
    <div className="detail-layout"><section className="panel detail-card">
      <h2>{editing ? 'Edit staff member' : 'Create staff member'}</h2>
      {editing && <p>Staff ID: {editing}</p>}
      <form onSubmit={save}>
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
          <label className="form-label" htmlFor="staff-first-name">First name *</label>
          <input id="staff-first-name" className="text-input" required maxLength={100} {...fieldProps('firstName')} value={form.firstName} onChange={e => field('firstName', e.target.value)} autoComplete="given-name" />
          {fieldError('firstName')}
          <label className="form-label" htmlFor="staff-last-name">Last name</label>
          <input id="staff-last-name" className="text-input" maxLength={100} {...fieldProps('lastName')} value={form.lastName} onChange={e => field('lastName', e.target.value)} autoComplete="family-name" />
          {fieldError('lastName')}
          <label className="form-label" htmlFor="staff-email">Email *</label>
          <input id="staff-email" className="text-input" type="email" required maxLength={254} {...fieldProps('email')} value={form.email} onChange={e => field('email', e.target.value)} autoComplete="off" />
          {fieldError('email')}
          <label className="form-label" htmlFor="staff-role">Role *</label>
          <select id="staff-role" className="text-input" required {...fieldProps('role')} value={form.role} onChange={e => field('role', e.target.value)}>
            <option value="">Choose a role</option><option>Viewer</option><option>Editor</option><option>Admin</option>
          </select>
          {fieldError('role')}
          <label className="form-label" htmlFor="staff-password">{editing ? 'New password (leave blank to keep current password)' : 'Password *'}</label>
          <input id="staff-password" className="text-input" type="password" required={!editing} minLength={12} maxLength={128} autoComplete="new-password" {...fieldProps('password')} value={form.password} onChange={e => field('password', e.target.value)} />
          {fieldError('password')}
          <p className="form-hint">Use 12–128 characters. Passwords cannot be viewed after saving.</p>
          <label className="form-label"><input type="checkbox" checked={form.active} onChange={e => field('active', e.target.checked)} /> Staff access active</label>
          <div className="stacked-actions"><button type="submit" className="button button-primary">{busy ? 'Saving…' : editing ? 'Save staff changes' : 'Create staff member'}</button>
            {editing && <button type="button" className="button button-secondary" onClick={reset}>Cancel editing</button>}</div>
        </fieldset>
      </form>
    </section><section className="panel detail-card">
      <h2>Staff records</h2><button className="button button-secondary" disabled={busy} onClick={refreshList}>Refresh staff list</button><p>Deactivate staff who must retain their inquiry, field, or audit history.</p>
      {staff.map(person => <article key={person.id} className="detail-card">
        <h3>{person.firstName} {person.lastName}</h3><p>{person.id} · {person.role || 'Unrecognized role'} · {person.active ? 'Active' : 'Inactive'}</p><p>{person.email}</p>
        <div className="stacked-actions"><button className="button button-secondary" disabled={busy} onClick={() => edit(person)} aria-label={`Edit ${person.firstName} ${person.lastName}`}>Edit</button>
          {deleting === person.id ? <><p>Delete this staff record? Existing references will prevent deletion.</p>
            <button className="button button-danger-quiet" disabled={busy} onClick={() => remove(person)}>Confirm delete</button>
            <button className="button button-secondary" disabled={busy} onClick={() => setDeleting(null)}>Cancel delete</button></>
            : <button className="button button-danger-quiet" disabled={busy} onClick={() => setDeleting(person.id)} aria-label={`Delete ${person.firstName} ${person.lastName}`}>Delete</button>}
        </div>
      </article>)}
    </section></div>
  </section>;
}
