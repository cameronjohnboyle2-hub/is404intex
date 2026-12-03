// Inquiry assignment and removal-request controls; notification items are previews, not sent email.
import React, { useEffect, useState } from 'react';
import { useApp } from './context.jsx';
import { request as staffRequest } from './api.js';

export function InquiryOwnership({ inquiry, refresh, notify }) {
  // Admins assign owners; assigned staff can request removal while responsibility stays active.
  const { can } = useApp();
  const admin = can('inquiry.assign');
  const base = `/api/staff/inquiries/${encodeURIComponent(inquiry.id)}`;
  const [staff, setStaff] = useState([]);
  const [owner, setOwner] = useState(inquiry.ownerId || '');
  const [requests, setRequests] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function request(url, method = 'GET', body) {
    return staffRequest(url, { method, body });
  }
  async function load() {
    setPreviews((await request(base + '/notifications')).items);
    if (admin) {
      const [people, pending] = await Promise.all([
        request('/api/staff/assignable-staff'), request(base + '/removal-requests'),
      ]);
      setStaff(people.items); setRequests(pending.items);
    }
  }
  useEffect(() => {
    setOwner(inquiry.ownerId || '');
    load().catch(error => setError(error.message));
  }, [inquiry.id, inquiry.ownerId, inquiry.removalRequestedAt, admin]);
  async function act(url, body, message) {
    // Refresh the inquiry after a confirmed mutation and distinguish save success from refresh failure.
    setBusy(true); setError('');
    try {
      await request(url, 'POST', body);
      try { await refresh(); await load(); notify(message); }
      catch { setError('The change was saved, but the inquiry could not refresh. Reload it before making another change.'); }
    }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <section className="panel action-card">
    {admin ? <>
      <h2>Assign inquiry</h2>
      <label className="form-label" htmlFor="inquiry-owner">Staff member</label>
      <select id="inquiry-owner" className="text-input" value={owner} onChange={event => setOwner(event.target.value)}>
        <option value="">Select staff</option>{staff.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
      <button className="button button-secondary full" disabled={!owner || owner === inquiry.ownerId || busy}
        onClick={() => act(base + '/assign', { staffId: owner }, 'Assignment saved.')}>Save assignment</button>
      {inquiry.ownerId && <button className="button button-secondary full" disabled={busy}
        onClick={() => act(base + '/assign', { staffId: null }, 'Owner removed. The inquiry is now unassigned.')}>Remove current owner</button>}
      <h3>Assignment removal requests</h3>
      {requests.length ? requests.map(item => <div className="inline-alert" key={item.id}>
        <p>Requested by {item.staffId} on {new Date(item.requestedAt).toLocaleDateString()}</p>
        <p>{item.reason || 'No reason provided.'}</p>
        <p>Remove or reassign the owner above to resolve this request.</p>
        <button className="button button-secondary" disabled={busy}
          onClick={() => act(`${base}/removal-requests/${encodeURIComponent(item.id)}/decline`, undefined, 'Removal request declined; assignment unchanged.')}>Decline removal request</button>
      </div>) : <p>No pending requests.</p>}
    </> : <>
      <h2>Your assignment</h2><p>Only an Admin can change the inquiry owner.</p>
      {inquiry.removalRequestedAt ? <p role="status">Removal requested. You remain responsible until an Admin removes or reassigns you.</p>
        : <form onSubmit={event => { event.preventDefault(); act(base + '/removal-request', { reason }, 'Removal requested. Your assignment remains active.'); }}>
          <label className="form-label" htmlFor="removal-reason">Reason for removal (optional)</label>
          <textarea id="removal-reason" className="text-input" maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} />
          <button className="button button-secondary full" disabled={busy} type="submit">Request removal from inquiry</button>
        </form>}
    </>}
    {error && <p className="error-note" role="alert">{error}</p>}
    <h3>Notification previews</h3><p>No email has been sent.</p>
    {previews.map((item,index) => <div className="inline-alert" key={index}><strong>{item.subject}</strong><p>{item.body}</p></div>)}
  </section>;
}
