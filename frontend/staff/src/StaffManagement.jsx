import React, { useEffect, useState } from 'react';

const emptyForm = () => ({ firstName: '', lastName: '', email: '', role: '', password: '', active: true });

export function StaffManagement() {
  const [staff, setStaff] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);

  async function request(path = '', method = 'GET', body) {
    const response = await fetch('/api/staff/users' + path, {
      method, credentials: 'same-origin', redirect: 'error',
      headers: body ? { 'Content-Type': 'application/json' } : { Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(result?.error || 'Staff request failed.');
    return result;
  }
  async function load() { setStaff((await request()).items); }
  useEffect(() => { load().catch(error => setError(error.message)); }, []);
  function reset() { setEditing(null); setForm(emptyForm()); setDeleting(null); }
  function edit(person) {
    setEditing(person.id); setForm({ ...person, password: '' });
    setError(''); setMessage(''); setDeleting(null);
  }
  async function save(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const result = await request(editing ? '/' + encodeURIComponent(editing) : '', editing ? 'PATCH' : 'POST', form);
      setForm(current => ({ ...current, password: '' }));
      if (result.sessionChanged) { window.location.assign('/staff/sign-in'); return; }
      await load(); reset(); setMessage(editing ? 'Staff record updated. Existing sessions were signed out.' : `Staff member created. ID: ${result.id}`);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  async function remove(person) {
    setBusy(true); setError(''); setMessage('');
    try {
      await request('/' + encodeURIComponent(person.id), 'DELETE');
      await load(); reset(); setMessage('Staff record deleted.');
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  function field(key, value) { setForm(current => ({ ...current, [key]: value })); }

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
          <input id="staff-first-name" className="text-input" required maxLength={100} value={form.firstName} onChange={e => field('firstName', e.target.value)} autoComplete="given-name" />
          <label className="form-label" htmlFor="staff-last-name">Last name</label>
          <input id="staff-last-name" className="text-input" maxLength={100} value={form.lastName} onChange={e => field('lastName', e.target.value)} autoComplete="family-name" />
          <label className="form-label" htmlFor="staff-email">Email *</label>
          <input id="staff-email" className="text-input" type="email" required maxLength={254} value={form.email} onChange={e => field('email', e.target.value)} autoComplete="off" />
          <label className="form-label" htmlFor="staff-role">Role *</label>
          <select id="staff-role" className="text-input" required value={form.role} onChange={e => field('role', e.target.value)}>
            <option value="">Choose a role</option><option>Viewer</option><option>Editor</option><option>Admin</option>
          </select>
          <label className="form-label" htmlFor="staff-password">{editing ? 'New password (leave blank to keep current password)' : 'Password *'}</label>
          <input id="staff-password" className="text-input" type="password" required={!editing} minLength={12} maxLength={128} autoComplete="new-password" value={form.password} onChange={e => field('password', e.target.value)} />
          <p className="form-hint">Use 12–128 characters. Passwords cannot be viewed after saving.</p>
          <label className="form-label"><input type="checkbox" checked={form.active} onChange={e => field('active', e.target.checked)} /> Staff access active</label>
          <div className="stacked-actions"><button type="submit" className="button button-primary">{busy ? 'Saving…' : editing ? 'Save staff changes' : 'Create staff member'}</button>
            {editing && <button type="button" className="button button-secondary" onClick={reset}>Cancel editing</button>}</div>
        </fieldset>
      </form>
    </section><section className="panel detail-card">
      <h2>Staff records</h2><p>Deactivate staff who must retain their inquiry, field, or audit history.</p>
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
