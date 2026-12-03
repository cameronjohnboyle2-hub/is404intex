// Admin staff account editor; server validation and role checks remain the authority.
import React, { useEffect, useRef, useState } from 'react';
import { request as staffRequest } from './api.js';

const emptyForm = () => ({ firstName: '', lastName: '', email: '', role: '', password: '', active: true });

export function StaffManagement() {
  // Loads staff records and submits create, update, or deletion requests without exposing password values.
  const [staff, setStaff] = useState([]);
  const [requests, setRequests] = useState([]);
  const [requestRoles, setRequestRoles] = useState({});
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  const inFlight = useRef(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);

  async function request(path = '', method = 'GET', body) {
    return staffRequest('/api/staff/users' + path, { method, body });
  }
  async function load() {
    const result = await request();
    if (!Array.isArray(result?.items)) throw new Error('The staff list could not be read. Please refresh it.');
    setStaff(result.items);
  }
  async function loadRequests() {
    const result = await staffRequest('/api/staff/access-requests');
    if (!Array.isArray(result?.items)) throw new Error('Pending account requests could not be read. Please refresh.');
    setRequests(result.items);
  }
  useEffect(() => { Promise.all([load(), loadRequests()]).catch(error => setError(error.message)); }, []);
  function reset() { setEditing(null); setForm(emptyForm()); setDeleting(null); setFields({}); }
  function edit(person) {
    setEditing(person.id); setForm({ ...person, password: '' });
    setError(''); setMessage(''); setDeleting(null); setFields({});
  }
  async function refreshList() {
    setError('');
    try { await Promise.all([load(), loadRequests()]); }
    catch (error) { setError(error.message); }
  }
  async function reviewRequest(request, action) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const role = requestRoles[request.id] || 'Editor';
      const result = await staffRequest(`/api/staff/access-requests/${encodeURIComponent(request.id)}/${action}`, {
        method: 'POST', body: action === 'approve' ? { role } : {},
      });
      setMessage(action === 'approve' ? `Account approved and created as ${result.id} (${role}).` : 'Account request rejected.');
      await Promise.all([load(), loadRequests()]);
    } catch (error) { setError(error.message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function save(event) {
    // Prevent duplicate submissions and keep server field errors next to the matching controls.
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setMessage(''); setFields({});
    try {
      const result = await request(editing ? '/' + encodeURIComponent(editing) : '', editing ? 'PATCH' : 'POST', form);
      if (!result?.id) throw new Error('The save was not confirmed. Check the staff list before submitting again.');
      if (result.sessionChanged) { window.location.assign('/staff/sign-in'); return; }
      const message = editing ? 'Staff record updated. Existing sessions were signed out.' : `Staff member created. ID: ${result.id}`;
      reset(); setMessage(message);
      try { await Promise.all([load(), loadRequests()]); }
      catch { setError('The staff record was saved, but the list could not refresh. Refresh the list before making another change.'); }
    } catch (error) {
      setError(error.message); setFields(error.details?.fields || {});
    } finally { inFlight.current = false; setBusy(false); }
  }
  async function remove(person) {
    // Request deletion only after the user confirms; server-side references may reject it.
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
  function field(key, value) {
    setForm(current => ({ ...current, [key]: value }));
    setFields(current => ({ ...current, [key]: undefined }));
  }
  function fieldProps(key) {
    return { 'aria-invalid': Boolean(fields[key]), 'aria-describedby': fields[key] ? `staff-${key}-error` : undefined };
  }
  function fieldError(key) {
    return fields[key] && <p id={`staff-${key}-error`} className="error-note">{fields[key]}</p>;
  }

  return <section className="page-content">
    <div className="page-heading"><div><p className="eyebrow">ADMINISTRATION</p><h1>Staff management</h1>
      <p>Create staff logins, update roles, and manage access.</p></div></div>
    {error && <p className="inline-alert error-note" role="alert">{error}</p>}
    {message && <p className="inline-alert alert-good" role="status">{message}</p>}
    <section className="panel detail-card">
      <h2>Account requests</h2>
      <p>New accounts stay inactive until an Admin approves them. Choose the role during approval.</p>
      {requests.length === 0 && <p>No pending account requests.</p>}
      {requests.map(request => <article key={request.id} className="detail-card">
        <h3>{request.firstName} {request.lastName}</h3>
        <p>{request.email}</p><p>Requested with {request.provider} · {new Date(request.requestedAt).toLocaleString()}</p>
        <label className="form-label" htmlFor={`request-role-${request.id}`}>Role on approval</label>
        <select id={`request-role-${request.id}`} className="text-input" disabled={busy}
          value={requestRoles[request.id] || 'Editor'}
          onChange={event => setRequestRoles(current => ({ ...current, [request.id]: event.target.value }))}>
          <option>Viewer</option><option>Editor</option><option>Admin</option>
        </select>
        <div className="stacked-actions">
          <button className="button button-primary" disabled={busy} onClick={() => reviewRequest(request, 'approve')}>Approve account</button>
          <button className="button button-danger-quiet" disabled={busy} onClick={() => reviewRequest(request, 'reject')}>Reject request</button>
        </div>
      </article>)}
      <button className="button button-secondary" disabled={busy} onClick={refreshList}>Refresh requests</button>
    </section>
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
