// IS 403: Admin React review screen for private capture answers and notes; gated by capture.review.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context.jsx';
import { captureApi } from './api.js';
import { isValidCalendarDate, MAX_REVIEW_REASON_LEN, UUID_RE } from './validation.js';

function RecordStatusPill({ status }) {
  const labels = {
    pending: 'Pending review',
    approved: 'Approved',
    rejected: 'Rejected',
    acknowledged: 'Acknowledged',
  };
  const tone =
    status === 'approved' || status === 'acknowledged'
      ? 'good'
      : status === 'rejected'
        ? 'bad'
        : status === 'pending'
          ? 'waiting'
          : 'neutral';
  return (
    <span className={`status-pill status-${tone}`}>
      <span className="status-dot" />
      {labels[status] || status}
    </span>
  );
}

function formatFieldAnswer(field, answers) {
  const raw = answers?.[field.id];
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) {
    return 'Not recorded';
  }
  if (field.type === 'boolean') {
    if (raw === true) return 'Yes';
    if (raw === false) return 'No';
    return 'Not recorded';
  }
  if (field.type === 'choice') {
    const match = (field.options || []).find((opt) => opt.id === raw);
    return match ? match.label : String(raw);
  }
  if (field.type === 'number') {
    return field.unit ? `${raw} ${field.unit}` : String(raw);
  }
  return String(raw);
}

function formatTimestamp(iso) {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
}

export function AdminRecords() {
  const { can, session, search, path, notify } = useApp();
  const allowed = can('capture.review');
  const canManageTemplates = can('capture.manage');
  const canUseCatalog = can('capture.use');

  const [kind, setKind] = useState('form');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [templateFilter, setTemplateFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dateError, setDateError] = useState('');

  const [templateOptions, setTemplateOptions] = useState([]);
  const [records, setRecords] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState('');

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  const inFlight = useRef(false);

  // Load template dropdown options from permitted endpoint(s).
  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    (async () => {
      try {
        if (canManageTemplates) {
          const res = await captureApi.listTemplates();
          if (!cancelled && Array.isArray(res?.items)) {
            setTemplateOptions(res.items.map((t) => ({ id: t.id, title: t.title || t.slug })));
          }
        } else if (canUseCatalog) {
          const res = await captureApi.getCatalog();
          if (!cancelled && Array.isArray(res?.items)) {
            setTemplateOptions(res.items.map((t) => ({ id: t.templateId, title: t.title || t.slug })));
          }
        }
      } catch {
        // Fallback: dropdown also collects template titles from loaded rows.
      }
    })();
    return () => { cancelled = true; };
  }, [allowed, canManageTemplates, canUseCatalog]);

  const validateDates = useCallback((fromVal, toVal) => {
    if (fromVal && !isValidCalendarDate(fromVal)) {
      return 'Enter a valid start visit date (YYYY-MM-DD).';
    }
    if (toVal && !isValidCalendarDate(toVal)) {
      return 'Enter a valid end visit date (YYYY-MM-DD).';
    }
    if (fromVal && toVal && fromVal > toVal) {
      return 'Visit start date cannot be after end date.';
    }
    return '';
  }, []);

  const fetchRecords = useCallback(async ({ cursor = null, append = false } = {}) => {
    const dErr = validateDates(fromDate, toDate);
    if (dErr) {
      setDateError(dErr);
      return;
    }
    setDateError('');
    if (append) setLoadingMore(true);
    else setLoadingList(true);
    setListError('');

    try {
      const params = {
        kind,
        status: statusFilter,
        limit: 25,
      };
      if (kind === 'form' && templateFilter) params.templateId = templateFilter;
      if (fromDate) params.from = fromDate;
      if (toDate) params.to = toDate;
      if (cursor) params.cursor = cursor;

      const res = await captureApi.listRecords(params);
      const items = Array.isArray(res?.items) ? res.items : [];
      setRecords((prev) => (append ? [...prev, ...items] : items));
      setNextCursor(res?.nextCursor || null);
    } catch (err) {
      setListError(err.message || 'Could not load capture records.');
    } finally {
      setLoadingList(false);
      setLoadingMore(false);
    }
  }, [kind, statusFilter, templateFilter, fromDate, toDate, validateDates]);

  useEffect(() => {
    if (allowed) fetchRecords({ append: false });
  }, [allowed, fetchRecords]);

  const openRecord = useCallback(async (recordId) => {
    if (!recordId) return;
    setSelectedId(recordId);
    setLoadingDetail(true);
    setDetailError('');
    setReviewError('');
    setRejectOpen(false);
    setRejectReason('');
    setReasonError('');
    try {
      const res = await captureApi.getRecord(recordId);
      if (!res?.item) throw new Error('Record details could not be loaded.');
      setDetail(res.item);
    } catch (err) {
      setDetail(null);
      setDetailError(err.message || 'Could not load capture record.');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  // Auto-open optional ?recordId=<uuid> from URL query string.
  useEffect(() => {
    if (!allowed || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const recordId = params.get('recordId');
    if (recordId && UUID_RE.test(recordId.trim())) {
      openRecord(recordId.trim().toLowerCase());
    }
  }, [allowed, path, openRecord]);

  const mergedTemplateOptions = useMemo(() => {
    const byId = new Map();
    for (const t of templateOptions) {
      if (t?.id) byId.set(t.id, t.title || 'Capture form');
    }
    for (const r of records) {
      if (r.templateId && !byId.has(r.templateId)) {
        byId.set(r.templateId, r.templateTitle || 'Capture form');
      }
    }
    return Array.from(byId.entries())
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [templateOptions, records]);

  const visibleRecords = useMemo(() => {
    const q = (search || '').trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) =>
      `${r.visitDate || ''} ${r.templateTitle || ''} ${r.submitterName || ''} ${r.status || ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [records, search]);

  function handleKindTab(nextKind) {
    if (nextKind === kind) return;
    setKind(nextKind);
    if (nextKind === 'note' && (statusFilter === 'approved' || statusFilter === 'rejected')) {
      setStatusFilter('pending');
    } else if (nextKind === 'form' && statusFilter === 'acknowledged') {
      setStatusFilter('pending');
    }
  }

  const currentStaffId = session?.user?.staffId || session?.user?.id || session?.staffId || null;
  const ownSubmission = Boolean(detail?.submittedBy && currentStaffId && detail.submittedBy === currentStaffId);

  async function submitReview(decision) {
    if (!detail || ownSubmission || detail.status !== 'pending' || inFlight.current) return;

    let cleanReason;
    if (decision === 'reject') {
      cleanReason = rejectReason.trim();
      if (!cleanReason || cleanReason.length > MAX_REVIEW_REASON_LEN) {
        setReasonError(`Enter a rejection reason (1-${MAX_REVIEW_REASON_LEN} characters).`);
        return;
      }
      setReasonError('');
    }

    inFlight.current = true;
    setReviewBusy(true);
    setReviewError('');

    try {
      await captureApi.reviewRecord(detail.id, {
        decision,
        ...(cleanReason ? { reason: cleanReason } : {}),
        expectedRevision: detail.revision,
      });
      notify(
        decision === 'approve'
          ? 'Submission approved.'
          : decision === 'reject'
            ? 'Submission rejected.'
            : 'Field note acknowledged.',
      );
      setRejectOpen(false);
      setRejectReason('');
      await Promise.all([
        openRecord(detail.id),
        fetchRecords({ append: false }),
      ]);
    } catch (err) {
      setReviewError(err.message || 'Could not save review decision.');
    } finally {
      inFlight.current = false;
      setReviewBusy(false);
    }
  }

  if (!allowed) {
    return (
      <section className="page-content">
        <div className="inline-alert" role="status">
          <strong>Access unavailable.</strong> Your signed-in account does not have permission to review field capture records.
        </div>
      </section>
    );
  }

  const statusChoices =
    kind === 'form'
      ? [
          ['pending', 'Pending'],
          ['approved', 'Approved'],
          ['rejected', 'Rejected'],
          ['all', 'All statuses'],
        ]
      : [
          ['pending', 'Pending'],
          ['acknowledged', 'Acknowledged'],
          ['all', 'All statuses'],
        ];

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADAPTIVE CAPTURE · REVIEW QUEUE</p>
          <h1>Capture Records</h1>
          <p className="page-description">
            Queue rows show metadata only. Open a record to inspect answers, notes, and record a review decision.
          </p>
        </div>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => fetchRecords({ append: false })}
          disabled={loadingList}
        >
          Refresh queue
        </button>
      </div>

      <div className="toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="filter-tabs" role="tablist" aria-label="Capture record type">
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'form'}
            className={kind === 'form' ? 'selected' : ''}
            onClick={() => handleKindTab('form')}
          >
            Forms
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'note'}
            className={kind === 'note' ? 'selected' : ''}
            onClick={() => handleKindTab('note')}
          >
            Notes
          </button>
        </div>

        <div className="filter-tabs" role="tablist" aria-label="Filter by review status">
          {statusChoices.map(([val, label]) => (
            <button
              key={val}
              type="button"
              role="tab"
              aria-selected={statusFilter === val}
              className={statusFilter === val ? 'selected' : ''}
              onClick={() => setStatusFilter(val)}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="toolbar-caption">
          {loadingList ? 'Loading…' : `${visibleRecords.length} record${visibleRecords.length === 1 ? '' : 's'} shown`}
        </span>
      </div>

      <section className="panel" style={{ marginBottom: 16, padding: 14 }} aria-label="Queue filters">
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          {kind === 'form' && (
            <div style={{ minWidth: 220 }}>
              <label className="form-label" htmlFor="records-template-filter" style={{ marginTop: 0 }}>
                Form template
              </label>
              <select
                id="records-template-filter"
                className="text-input"
                style={{ marginBottom: 0 }}
                value={templateFilter}
                onChange={(e) => setTemplateFilter(e.target.value)}
              >
                <option value="">All templates</option>
                {mergedTemplateOptions.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>{tpl.title}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="form-label" htmlFor="records-from-date" style={{ marginTop: 0 }}>
              Visit date from
            </label>
            <input
              id="records-from-date"
              type="date"
              className="text-input"
              style={{ marginBottom: 0, width: 165 }}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-invalid={Boolean(dateError)}
              aria-describedby={dateError ? 'records-date-error' : undefined}
            />
          </div>

          <div>
            <label className="form-label" htmlFor="records-to-date" style={{ marginTop: 0 }}>
              Visit date to
            </label>
            <input
              id="records-to-date"
              type="date"
              className="text-input"
              style={{ marginBottom: 0, width: 165 }}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-invalid={Boolean(dateError)}
              aria-describedby={dateError ? 'records-date-error' : undefined}
            />
          </div>

          {(fromDate || toDate || templateFilter) && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                setTemplateFilter('');
                setFromDate('');
                setToDate('');
                setDateError('');
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        {dateError && (
          <p id="records-date-error" className="error-note" role="alert" style={{ marginTop: 8, marginBottom: 0 }}>
            {dateError}
          </p>
        )}
      </section>

      {listError && (
        <div className="inline-alert error-note" role="alert" style={{ marginBottom: 14 }}>
          {listError}{' '}
          <button type="button" className="button button-secondary" onClick={() => fetchRecords({ append: false })} style={{ marginLeft: 8 }}>
            Retry
          </button>
        </div>
      )}

      <div className="detail-layout" style={{ gridTemplateColumns: selectedId ? 'minmax(0, 1fr) minmax(340px, 460px)' : 'minmax(0, 1fr)' }}>
        <div>
          <div className="record-list" role="region" aria-label="Capture records metadata list">
            {loadingList ? (
              <div className="empty-state">
                <p>Loading capture records…</p>
              </div>
            ) : visibleRecords.length === 0 ? (
              <div className="empty-state">
                <span aria-hidden="true">✧</span>
                <strong>No matching records</strong>
                <p>Adjust the tab, status, template, or visit date filters.</p>
              </div>
            ) : (
              visibleRecords.map((row) => {
                const isSelected = selectedId === row.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    className="record-row"
                    onClick={() => openRecord(row.id)}
                    aria-pressed={isSelected}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: isSelected ? '#f1f8f3' : '#fff',
                      border: 0,
                      borderBottom: '1px solid #edf0ed',
                    }}
                  >
                    <span className={`record-type-icon ${row.kind === 'note' ? 'fees-icon' : 'water-icon'}`}>
                      {row.kind === 'note' ? 'NT' : 'FM'}
                    </span>
                    <span className="record-summary">
                      <span className="record-title-line">
                        <strong>
                          {row.templateTitle}
                          {row.kind === 'form' && row.versionNo ? ` · v${row.versionNo}` : ''}
                        </strong>
                        <RecordStatusPill status={row.status} />
                      </span>
                      <span className="record-meta">
                        <span>Visit {row.visitDate}</span>
                        <span>Submitted by {row.submitterName}</span>
                      </span>
                    </span>
                    <span className="row-chevron" aria-hidden="true">›</span>
                  </button>
                );
              })
            )}
          </div>

          {nextCursor && (
            <div style={{ marginTop: 12, textAlign: 'center' }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => fetchRecords({ cursor: nextCursor, append: true })}
                disabled={loadingMore}
              >
                {loadingMore ? 'Loading more…' : 'Load more'}
              </button>
            </div>
          )}
        </div>

        {selectedId && (
          <aside className="detail-aside" aria-label="Selected record details">
            <section className="panel detail-card">
              <div className="panel-heading" style={{ marginBottom: 12 }}>
                <div>
                  <p className="eyebrow" style={{ marginBottom: 4 }}>RECORD DETAIL</p>
                  <h2>
                    {detail
                      ? `${detail.templateTitle}${detail.kind === 'form' && detail.versionNo ? ` (v${detail.versionNo})` : ''}`
                      : 'Loading record…'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    setSelectedId(null);
                    setDetail(null);
                    setDetailError('');
                  }}
                >
                  Close
                </button>
              </div>

              {loadingDetail ? (
                <p className="muted">Loading record answers and metadata…</p>
              ) : detailError ? (
                <div className="inline-alert error-note" role="alert">
                  {detailError}{' '}
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => openRecord(selectedId)}
                    style={{ marginLeft: 8 }}
                  >
                    Retry
                  </button>
                </div>
              ) : detail ? (
                <>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
                    <RecordStatusPill status={detail.status} />
                    <span className="tag tag-soft">Revision {detail.revision}</span>
                    <span className="tag">Visit {detail.visitDate}</span>
                  </div>

                  {detail.kind === 'form' && (
                    <div style={{ marginBottom: 16 }}>
                      <h3 style={{ fontSize: 13, margin: '0 0 8px', color: '#243e37' }}>Recorded answers</h3>
                      {Array.isArray(detail.fields) && detail.fields.length > 0 ? (
                        <div className="detail-grid" style={{ marginTop: 8 }}>
                          {detail.fields.map((field) => (
                            <div key={field.id} className="info-cell">
                              <small>{field.label}</small>
                              <p>{formatFieldAnswer(field, detail.answers)}</p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="muted">No form fields found on this template version.</p>
                      )}
                    </div>
                  )}

                  <div style={{ marginBottom: 16 }}>
                    <h3 style={{ fontSize: 13, margin: '0 0 6px', color: '#243e37' }}>Field note</h3>
                    <div className="inline-alert" style={{ background: '#f8faf7', color: '#29473a' }}>
                      {detail.note ? detail.note : 'No note recorded.'}
                    </div>
                  </div>

                  <div className="detail-grid" style={{ marginTop: 0, marginBottom: 16 }}>
                    <div className="info-cell">
                      <small>Submitted by</small>
                      <p>{detail.submitterName || detail.submittedBy}</p>
                    </div>
                    <div className="info-cell">
                      <small>Received at</small>
                      <p>{formatTimestamp(detail.receivedAt)}</p>
                    </div>
                    <div className="info-cell">
                      <small>Reviewed by</small>
                      <p>{detail.reviewerName || (detail.reviewedBy ? detail.reviewedBy : 'Pending')}</p>
                    </div>
                    <div className="info-cell">
                      <small>Reviewed at</small>
                      <p>{formatTimestamp(detail.reviewedAt)}</p>
                    </div>
                    {detail.reviewReason && (
                      <div className="info-cell wide">
                        <small>Rejection reason</small>
                        <p>{detail.reviewReason}</p>
                      </div>
                    )}
                  </div>

                  <div style={{ borderTop: '1px solid #e5eae4', paddingTop: 14 }}>
                    <h3 style={{ fontSize: 13, margin: '0 0 8px', color: '#243e37' }}>Review decision</h3>

                    {reviewError && (
                      <div className="inline-alert error-note" role="alert" style={{ marginBottom: 10 }}>
                        {reviewError}
                      </div>
                    )}

                    {detail.status !== 'pending' ? (
                      <div className="inline-alert">
                        This record is <strong>{detail.status}</strong> (revision {detail.revision}). Decisions are preserved in the audit log.
                      </div>
                    ) : (
                      <>
                        {ownSubmission && (
                          <div className="inline-alert alert-warn" role="status" style={{ marginBottom: 10 }}>
                            A different staff member must review your submission.
                          </div>
                        )}

                        {detail.kind === 'form' ? (
                          <div>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="button button-primary"
                                disabled={ownSubmission || reviewBusy}
                                onClick={() => submitReview('approve')}
                              >
                                {reviewBusy ? 'Saving…' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                className="button button-danger-quiet"
                                disabled={ownSubmission || reviewBusy}
                                onClick={() => {
                                  setRejectOpen((o) => !o);
                                  setReasonError('');
                                }}
                              >
                                Reject
                              </button>
                            </div>

                            {rejectOpen && (
                              <div className="reject-form">
                                <label htmlFor="capture-reject-reason">
                                  Rejection reason <span className="required">*</span>
                                </label>
                                <textarea
                                  id="capture-reject-reason"
                                  rows="3"
                                  maxLength={MAX_REVIEW_REASON_LEN}
                                  value={rejectReason}
                                  disabled={ownSubmission || reviewBusy}
                                  onChange={(e) => {
                                    setRejectReason(e.target.value);
                                    setReasonError('');
                                  }}
                                  aria-invalid={Boolean(reasonError)}
                                  aria-describedby={reasonError ? 'capture-reject-reason-err' : 'capture-reject-reason-hint'}
                                  placeholder="Explain what needs to be corrected or followed up (1–500 characters)."
                                />
                                {reasonError ? (
                                  <p id="capture-reject-reason-err" className="error-note" role="alert">{reasonError}</p>
                                ) : (
                                  <p id="capture-reject-reason-hint" className="form-hint">
                                    {rejectReason.trim().length}/{MAX_REVIEW_REASON_LEN} characters
                                  </p>
                                )}
                                <button
                                  type="button"
                                  className="button button-danger full"
                                  disabled={ownSubmission || reviewBusy || !rejectReason.trim()}
                                  onClick={() => submitReview('reject')}
                                >
                                  {reviewBusy ? 'Saving…' : 'Confirm rejection'}
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="button button-primary"
                            disabled={ownSubmission || reviewBusy}
                            onClick={() => submitReview('acknowledge')}
                          >
                            {reviewBusy ? 'Saving…' : 'Acknowledge note'}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </>
              ) : null}
            </section>
          </aside>
        )}
      </div>
    </section>
  );
}
