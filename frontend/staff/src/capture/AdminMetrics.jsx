// IS 403: Admin React screen for private approved-only capture metrics; gated before load by capture.report.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useApp } from '../context.jsx';
import { captureApi } from './api.js';
import { isValidCalendarDate, MAX_REPORT_DAYS, solomonCurrentMonthRange } from './validation.js';

function diffDaysInclusive(from, to) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.floor((end - start) / 86_400_000) + 1;
}

function validateWindow(from, to) {
  if (!isValidCalendarDate(from) || !isValidCalendarDate(to)) {
    return 'Enter valid YYYY-MM-DD reporting dates.';
  }
  if (from > to) {
    return 'Start date cannot be after end date.';
  }
  if (diffDaysInclusive(from, to) > MAX_REPORT_DAYS) {
    return `Reporting window cannot exceed ${MAX_REPORT_DAYS} days.`;
  }
  return '';
}

function emptyMetricDraft() {
  return {
    id: null,
    revision: null,
    name: '',
    templateId: '',
    operation: 'count',
    numericFieldId: '',
    groupBy: 'none',
    groupFieldId: '',
  };
}

function formatBucketValue(value) {
  if (value === null || value === undefined || value === '') return 'No recorded values';
  return String(value);
}

const GROUP_BY_LABELS = {
  none: 'All approved records',
  choice: 'By choice field',
  week: 'By week',
  month: 'By month',
};

export function AdminMetrics() {
  const { can, notify } = useApp();
  const canReport = can('capture.report');
  const canManage = can('capture.manage');
  const allowed = canReport || canManage;

  const initialRange = useMemo(() => solomonCurrentMonthRange(), []);
  const [draftFrom, setDraftFrom] = useState(initialRange.from);
  const [draftTo, setDraftTo] = useState(initialRange.to);
  const [appliedRange, setAppliedRange] = useState(initialRange);
  const [windowError, setWindowError] = useState('');

  const [metrics, setMetrics] = useState([]);
  const [loadingMetrics, setLoadingMetrics] = useState(true);
  const [metricsError, setMetricsError] = useState('');

  const [resultsById, setResultsById] = useState({});

  const [drilldown, setDrilldown] = useState(null);
  const [drillRows, setDrillRows] = useState([]);
  const [drillCursor, setDrillCursor] = useState(null);
  const [drillLoading, setDrillLoading] = useState(false);
  const [drillMoreLoading, setDrillMoreLoading] = useState(false);
  const [drillError, setDrillError] = useState('');

  const [publishedTemplates, setPublishedTemplates] = useState([]);
  const [templatesError, setTemplatesError] = useState('');
  const [form, setForm] = useState(emptyMetricDraft);
  const [formErrors, setFormErrors] = useState({});
  const [formAlert, setFormAlert] = useState('');
  const [previewResult, setPreviewResult] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [archiveConfirmId, setArchiveConfirmId] = useState(null);

  const inFlight = useRef(false);

  const fetchResultForCard = useCallback(async (metricId, range) => {
    setResultsById((prev) => ({
      ...prev,
      [metricId]: { loading: true, error: '', buckets: prev[metricId]?.buckets || [] },
    }));
    try {
      const res = await captureApi.getMetricResults(metricId, { from: range.from, to: range.to });
      setResultsById((prev) => ({
        ...prev,
        [metricId]: {
          loading: false,
          error: '',
          buckets: Array.isArray(res?.item?.buckets) ? res.item.buckets : [],
        },
      }));
    } catch (err) {
      setResultsById((prev) => ({
        ...prev,
        [metricId]: {
          loading: false,
          error: err.message || 'Could not calculate metric results.',
          buckets: [],
        },
      }));
    }
  }, []);

  const loadMetricsAndResults = useCallback(async (range) => {
    setLoadingMetrics(true);
    setMetricsError('');
    try {
      const res = await captureApi.listMetrics(false);
      const items = (Array.isArray(res?.items) ? res.items : []).filter((m) => !m.archivedAt);
      setMetrics(items);
      setLoadingMetrics(false);
      await Promise.all(items.map((m) => fetchResultForCard(m.id, range)));
    } catch (err) {
      setMetricsError(err.message || 'Metric cards are currently unavailable.');
      setLoadingMetrics(false);
    }
  }, [fetchResultForCard]);

  const loadTemplatesForBuilder = useCallback(async () => {
    if (!canManage) return;
    setTemplatesError('');
    try {
      const res = await captureApi.listTemplates();
      const items = (Array.isArray(res?.items) ? res.items : []).filter(
        (t) => !t.archivedAt && Boolean(t.publishedVersion),
      );
      setPublishedTemplates(items);
    } catch (err) {
      setTemplatesError(err.message || 'Could not load published templates for metric builder.');
    }
  }, [canManage]);

  useEffect(() => {
    if (!allowed) return;
    loadMetricsAndResults(appliedRange);
  }, [allowed, appliedRange, loadMetricsAndResults]);

  useEffect(() => {
    if (allowed && canManage) {
      loadTemplatesForBuilder();
    }
  }, [allowed, canManage, loadTemplatesForBuilder]);

  function handleApplyDates(event) {
    event.preventDefault();
    const err = validateWindow(draftFrom, draftTo);
    if (err) {
      setWindowError(err);
      return;
    }
    setWindowError('');
    setDrilldown(null);
    setAppliedRange({ from: draftFrom, to: draftTo });
  }

  function handleResetCurrentMonth() {
    const current = solomonCurrentMonthRange();
    setDraftFrom(current.from);
    setDraftTo(current.to);
    setWindowError('');
    setDrilldown(null);
    setAppliedRange(current);
  }

  const openDrilldown = useCallback(async (metric, bucket, { cursor = null, append = false } = {}) => {
    setDrilldown({
      metricId: metric.id,
      metricName: metric.name,
      bucketKey: bucket.key,
      bucketLabel: bucket.label,
    });
    if (append) setDrillMoreLoading(true);
    else {
      setDrillLoading(true);
      setDrillRows([]);
      setDrillCursor(null);
    }
    setDrillError('');
    try {
      const res = await captureApi.getMetricRecords(metric.id, {
        from: appliedRange.from,
        to: appliedRange.to,
        bucketKey: bucket.key,
        ...(cursor ? { cursor } : {}),
      });
      const items = Array.isArray(res?.items) ? res.items : [];
      setDrillRows((prev) => (append ? [...prev, ...items] : items));
      setDrillCursor(res?.nextCursor || null);
    } catch (err) {
      setDrillError(err.message || 'Could not load contributing records.');
    } finally {
      setDrillLoading(false);
      setDrillMoreLoading(false);
    }
  }, [appliedRange]);

  const selectedTemplate = useMemo(
    () => publishedTemplates.find((t) => t.id === form.templateId) || null,
    [publishedTemplates, form.templateId],
  );

  const numberFields = useMemo(
    () => (selectedTemplate?.publishedVersion?.fields || []).filter((f) => f.type === 'number'),
    [selectedTemplate],
  );

  const choiceFields = useMemo(
    () => (selectedTemplate?.publishedVersion?.fields || []).filter((f) => f.type === 'choice'),
    [selectedTemplate],
  );

  function updateForm(patch) {
    setForm((prev) => ({ ...prev, ...patch }));
    setPreviewResult(null);
    setFormAlert('');
  }

  function handleTemplateChange(nextTemplateId) {
    const tpl = publishedTemplates.find((t) => t.id === nextTemplateId) || null;
    const tplFields = tpl?.publishedVersion?.fields || [];
    const hasNumeric = tplFields.some((f) => f.id === form.numericFieldId && f.type === 'number');
    const hasChoice = tplFields.some((f) => f.id === form.groupFieldId && f.type === 'choice');
    updateForm({
      templateId: nextTemplateId,
      numericFieldId: hasNumeric ? form.numericFieldId : '',
      groupFieldId: hasChoice ? form.groupFieldId : '',
    });
    setFormErrors((p) => ({ ...p, templateId: undefined, numericFieldId: undefined, groupFieldId: undefined }));
  }

  function validateBuilderForm() {
    const errs = {};
    const name = form.name.trim();
    if (!name || name.length > 120) {
      errs.name = 'Enter a metric name (1–120 characters).';
    }
    if (!form.templateId) {
      errs.templateId = 'Choose a published form template.';
    }
    if (form.operation === 'sum' && !form.numericFieldId) {
      errs.numericFieldId = 'Choose a number field to sum.';
    }
    if (form.groupBy === 'choice' && !form.groupFieldId) {
      errs.groupFieldId = 'Choose a choice field for grouping.';
    }
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function buildMetricPayload() {
    return {
      name: form.name.trim(),
      templateId: form.templateId,
      operation: form.operation,
      ...(form.operation === 'sum' ? { numericFieldId: form.numericFieldId } : {}),
      groupBy: form.groupBy,
      ...(form.groupBy === 'choice' ? { groupFieldId: form.groupFieldId } : {}),
    };
  }

  async function handlePreview() {
    if (!validateBuilderForm()) return;
    setPreviewBusy(true);
    setFormAlert('');
    try {
      const res = await captureApi.previewMetric({
        ...buildMetricPayload(),
        from: appliedRange.from,
        to: appliedRange.to,
      });
      setPreviewResult({
        from: res?.item?.from || appliedRange.from,
        to: res?.item?.to || appliedRange.to,
        buckets: Array.isArray(res?.item?.buckets) ? res.item.buckets : [],
      });
    } catch (err) {
      setFormAlert(err.message || 'Could not preview metric.');
      if (err.details?.fields) setFormErrors(err.details.fields);
    } finally {
      setPreviewBusy(false);
    }
  }

  async function handleSaveMetric(event) {
    event.preventDefault();
    if (inFlight.current || !validateBuilderForm()) return;
    inFlight.current = true;
    setSaveBusy(true);
    setFormAlert('');
    try {
      const payload = buildMetricPayload();
      if (form.id) {
        await captureApi.updateMetric(form.id, { ...payload, expectedRevision: form.revision });
        notify('Metric updated.');
      } else {
        await captureApi.createMetric(payload);
        notify('Metric card created.');
      }
      setForm(emptyMetricDraft());
      setFormErrors({});
      setPreviewResult(null);
      await loadMetricsAndResults(appliedRange);
    } catch (err) {
      setFormAlert(err.message || 'Could not save metric.');
      if (err.details?.fields) setFormErrors(err.details.fields);
    } finally {
      inFlight.current = false;
      setSaveBusy(false);
    }
  }

  function startEditMetric(metric) {
    setForm({
      id: metric.id,
      revision: metric.revision,
      name: metric.name || '',
      templateId: metric.templateId || '',
      operation: metric.operation || 'count',
      numericFieldId: metric.numericFieldId || '',
      groupBy: metric.groupBy || 'none',
      groupFieldId: metric.groupFieldId || '',
    });
    setFormErrors({});
    setFormAlert('');
    setPreviewResult(null);
  }

  async function handleArchiveMetric(metricId) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaveBusy(true);
    try {
      await captureApi.archiveMetric(metricId);
      setArchiveConfirmId(null);
      if (form.id === metricId) setForm(emptyMetricDraft());
      if (drilldown?.metricId === metricId) setDrilldown(null);
      notify('Metric archived.');
      await loadMetricsAndResults(appliedRange);
    } catch (err) {
      notify(err.message || 'Could not archive metric.');
    } finally {
      inFlight.current = false;
      setSaveBusy(false);
    }
  }

  if (!allowed) {
    return (
      <section className="page-content">
        <div className="inline-alert" role="status">
          <strong>Access unavailable.</strong> Your signed-in account does not have permission to view private field metrics.
        </div>
      </section>
    );
  }

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADAPTIVE CAPTURE · PRIVATE METRICS</p>
          <h1>Private Field Metrics</h1>
          <p className="page-description">
            Aggregates approved form records internally within the selected visit-date window (max {MAX_REPORT_DAYS} days).
          </p>
        </div>
        <span className="tag tag-private">Internal staff only</span>
      </div>

      <section className="panel" style={{ marginBottom: 18, padding: 16 }} aria-label="Reporting date window">
        <form onSubmit={handleApplyDates} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div>
            <label className="form-label" htmlFor="metrics-from-date" style={{ marginTop: 0 }}>
              From visit date
            </label>
            <input
              id="metrics-from-date"
              type="date"
              className="text-input"
              style={{ marginBottom: 0, width: 170 }}
              value={draftFrom}
              onChange={(e) => {
                setDraftFrom(e.target.value);
                setWindowError('');
              }}
              aria-invalid={Boolean(windowError)}
              aria-describedby={windowError ? 'metrics-window-error' : undefined}
            />
          </div>
          <div>
            <label className="form-label" htmlFor="metrics-to-date" style={{ marginTop: 0 }}>
              To visit date
            </label>
            <input
              id="metrics-to-date"
              type="date"
              className="text-input"
              style={{ marginBottom: 0, width: 170 }}
              value={draftTo}
              onChange={(e) => {
                setDraftTo(e.target.value);
                setWindowError('');
              }}
              aria-invalid={Boolean(windowError)}
              aria-describedby={windowError ? 'metrics-window-error' : undefined}
            />
          </div>
          <button type="submit" className="button button-primary">
            Apply dates
          </button>
          <button type="button" className="button button-secondary" onClick={handleResetCurrentMonth}>
            Current month
          </button>
          <span className="toolbar-caption" style={{ marginLeft: 'auto' }}>
            Showing {appliedRange.from} to {appliedRange.to}
          </span>
        </form>
        {windowError && (
          <p id="metrics-window-error" className="error-note" role="alert" style={{ marginTop: 8, marginBottom: 0 }}>
            {windowError}
          </p>
        )}
      </section>

      {metricsError ? (
        <div className="inline-alert error-note" role="alert" style={{ marginBottom: 18 }}>
          <strong>Metrics unavailable:</strong> {metricsError}{' '}
          <button
            type="button"
            className="button button-secondary"
            onClick={() => loadMetricsAndResults(appliedRange)}
            style={{ marginLeft: 8 }}
          >
            Retry
          </button>
        </div>
      ) : loadingMetrics ? (
        <div className="panel" style={{ marginBottom: 18 }}>
          <p className="muted">Loading saved metrics…</p>
        </div>
      ) : metrics.length === 0 ? (
        <div className="panel empty-state" style={{ marginBottom: 18 }}>
          <span aria-hidden="true">✧</span>
          <strong>No active metrics configured</strong>
          <p>{canManage ? 'Create a metric card below to track approved form totals.' : 'Ask an Admin to configure capture metrics.'}</p>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: 14,
            marginBottom: 18,
          }}
        >
          {metrics.map((metric) => {
            const res = resultsById[metric.id];
            const buckets = res?.buckets || [];
            const isSingleSummary = metric.groupBy === 'none' && buckets.length <= 1;
            const singleBucket = isSingleSummary ? (buckets[0] || { key: 'all', label: 'All approved records', value: null, contributingCount: 0 }) : null;

            return (
              <article key={metric.id} className="panel detail-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow" style={{ marginBottom: 4 }}>
                      {metric.templateTitle || 'Form template'} · {metric.operation === 'sum' ? 'Sum' : 'Count'}
                    </p>
                    <h2>{metric.name}</h2>
                    <p>{GROUP_BY_LABELS[metric.groupBy] || metric.groupBy} · rev {metric.revision}</p>
                  </div>
                  {canManage && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => startEditMetric(metric)}
                        disabled={saveBusy}
                      >
                        Edit
                      </button>
                      {archiveConfirmId === metric.id ? (
                        <>
                          <button
                            type="button"
                            className="button button-danger"
                            onClick={() => handleArchiveMetric(metric.id)}
                            disabled={saveBusy}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => setArchiveConfirmId(null)}
                            disabled={saveBusy}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="button button-danger-quiet"
                          onClick={() => setArchiveConfirmId(metric.id)}
                          disabled={saveBusy}
                        >
                          Archive
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {res?.loading ? (
                  <p className="muted">Calculating results…</p>
                ) : res?.error ? (
                  <div className="inline-alert error-note" role="alert">
                    {res.error}{' '}
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => fetchResultForCard(metric.id, appliedRange)}
                      style={{ marginLeft: 8 }}
                    >
                      Retry
                    </button>
                  </div>
                ) : isSingleSummary && singleBucket ? (
                  <div className="metric-card metric-green" style={{ minHeight: 'auto', boxShadow: 'none' }}>
                    <span className="metric-label">{singleBucket.label}</span>
                    <strong style={{ fontSize: singleBucket.value === null ? 16 : 27 }}>
                      {formatBucketValue(singleBucket.value)}
                    </strong>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                      <span className="metric-detail">
                        {singleBucket.contributingCount} contributing record{singleBucket.contributingCount === 1 ? '' : 's'}
                      </span>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => openDrilldown(metric, singleBucket)}
                      >
                        View records
                      </button>
                    </div>
                  </div>
                ) : buckets.length === 0 ? (
                  <p className="muted">No approved records in this date window.</p>
                ) : (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {buckets.map((bucket) => (
                      <div
                        key={bucket.key}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                          padding: '8px 10px',
                          background: '#f8faf7',
                          borderRadius: 8,
                          border: '1px solid #edf0ed',
                        }}
                      >
                        <div>
                          <strong style={{ display: 'block', fontSize: 12, color: '#203b35' }}>
                            {bucket.label}
                          </strong>
                          <small className="muted">
                            {bucket.contributingCount} entr{bucket.contributingCount === 1 ? 'y' : 'ies'}
                          </small>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <strong style={{ fontSize: bucket.value === null ? 11 : 16, color: bucket.value === null ? '#71817a' : '#25674f' }}>
                            {formatBucketValue(bucket.value)}
                          </strong>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => openDrilldown(metric, bucket)}
                          >
                            View records
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {drilldown && (
        <section className="panel detail-card" style={{ marginBottom: 18 }} aria-label="Metric contributing records drill-down">
          <div className="panel-heading" style={{ marginBottom: 12 }}>
            <div>
              <p className="eyebrow" style={{ marginBottom: 4 }}>METRIC DRILL-DOWN</p>
              <h2>{drilldown.metricName} — {drilldown.bucketLabel}</h2>
              <p>Approved records contributing between {appliedRange.from} and {appliedRange.to}.</p>
            </div>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setDrilldown(null)}
            >
              Close drill-down
            </button>
          </div>

          {drillError ? (
            <div className="inline-alert error-note" role="alert">
              {drillError}{' '}
              <button
                type="button"
                className="button button-secondary"
                onClick={() =>
                  openDrilldown(
                    { id: drilldown.metricId, name: drilldown.metricName },
                    { key: drilldown.bucketKey, label: drilldown.bucketLabel },
                  )
                }
                style={{ marginLeft: 8 }}
              >
                Retry
              </button>
            </div>
          ) : drillLoading ? (
            <p className="muted">Loading contributing records…</p>
          ) : drillRows.length === 0 ? (
            <div className="empty-state">
              <strong>No contributing records</strong>
              <p>No approved records matched this bucket in the selected date window.</p>
            </div>
          ) : (
            <>
              <div className="record-list">
                {drillRows.map((rec) => (
                  <Link
                    key={rec.id}
                    to={`/staff/admin/capture/records?recordId=${encodeURIComponent(rec.id)}`}
                    className="record-row"
                    style={{ minHeight: 62 }}
                  >
                    <span className="record-type-icon water-icon">FM</span>
                    <span className="record-summary">
                      <span className="record-title-line">
                        <strong>{rec.templateTitle || 'Capture form'}{rec.versionNo ? ` · v${rec.versionNo}` : ''}</strong>
                        <span className="status-pill status-good"><span className="status-dot" />{rec.status}</span>
                      </span>
                      <span className="record-meta">
                        <span>Visit {rec.visitDate}</span>
                        <span>Submitted by {rec.submitterName}</span>
                      </span>
                    </span>
                    <span className="row-chevron" aria-hidden="true">›</span>
                  </Link>
                ))}
              </div>
              {drillCursor && (
                <div style={{ marginTop: 12, textAlign: 'center' }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() =>
                      openDrilldown(
                        { id: drilldown.metricId, name: drilldown.metricName },
                        { key: drilldown.bucketKey, label: drilldown.bucketLabel },
                        { cursor: drillCursor, append: true },
                      )
                    }
                    disabled={drillMoreLoading}
                  >
                    {drillMoreLoading ? 'Loading more…' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {canManage && (
        <section className="panel detail-card" aria-label={form.id ? 'Edit metric card' : 'Create metric card'}>
          <div className="panel-heading" style={{ marginBottom: 12 }}>
            <div>
              <p className="eyebrow" style={{ marginBottom: 4 }}>METRIC BUILDER</p>
              <h2>{form.id ? `Edit metric (rev ${form.revision})` : 'Create metric'}</h2>
              <p>Configure a private aggregate over approved records from a published form template.</p>
            </div>
            {form.id && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setForm(emptyMetricDraft());
                  setFormErrors({});
                  setFormAlert('');
                  setPreviewResult(null);
                }}
                disabled={saveBusy}
              >
                Cancel editing
              </button>
            )}
          </div>

          {templatesError && (
            <div className="inline-alert error-note" role="alert" style={{ marginBottom: 12 }}>
              {templatesError}{' '}
              <button type="button" className="button button-secondary" onClick={loadTemplatesForBuilder} style={{ marginLeft: 8 }}>
                Retry
              </button>
            </div>
          )}

          {formAlert && (
            <div className="inline-alert error-note" role="alert" style={{ marginBottom: 12 }}>
              {formAlert}
            </div>
          )}

          <form onSubmit={handleSaveMetric}>
            <div className="detail-grid" style={{ marginTop: 0 }}>
              <div>
                <label className="form-label" htmlFor="metric-name-input">
                  Metric name <span className="required">*</span>
                </label>
                <input
                  id="metric-name-input"
                  className="text-input"
                  maxLength={120}
                  value={form.name}
                  disabled={saveBusy}
                  onChange={(e) => {
                    updateForm({ name: e.target.value });
                    setFormErrors((p) => ({ ...p, name: undefined }));
                  }}
                  aria-invalid={Boolean(formErrors.name)}
                  aria-describedby={formErrors.name ? 'metric-name-err' : undefined}
                  placeholder="e.g. Total Fee Support (SBD)"
                />
                {formErrors.name && (
                  <p id="metric-name-err" className="error-note">{formErrors.name}</p>
                )}
              </div>

              <div>
                <label className="form-label" htmlFor="metric-template-select">
                  Published form template <span className="required">*</span>
                </label>
                <select
                  id="metric-template-select"
                  className="text-input"
                  value={form.templateId}
                  disabled={saveBusy}
                  onChange={(e) => handleTemplateChange(e.target.value)}
                  aria-invalid={Boolean(formErrors.templateId)}
                  aria-describedby={formErrors.templateId ? 'metric-template-err' : undefined}
                >
                  <option value="">Choose a published template…</option>
                  {publishedTemplates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.title} (v{tpl.publishedVersion?.versionNo ?? '?'})
                    </option>
                  ))}
                </select>
                {formErrors.templateId && (
                  <p id="metric-template-err" className="error-note">{formErrors.templateId}</p>
                )}
              </div>

              <div>
                <label className="form-label" htmlFor="metric-operation-select">
                  Operation <span className="required">*</span>
                </label>
                <select
                  id="metric-operation-select"
                  className="text-input"
                  value={form.operation}
                  disabled={saveBusy}
                  onChange={(e) => {
                    const nextOp = e.target.value;
                    updateForm({
                      operation: nextOp,
                      numericFieldId: nextOp === 'sum' ? form.numericFieldId : '',
                    });
                    setFormErrors((p) => ({ ...p, operation: undefined, numericFieldId: undefined }));
                  }}
                >
                  <option value="count">Count approved records</option>
                  <option value="sum">Sum a numeric field</option>
                </select>
              </div>

              {form.operation === 'sum' && (
                <div>
                  <label className="form-label" htmlFor="metric-numeric-field-select">
                    Numeric field to sum <span className="required">*</span>
                  </label>
                  <select
                    id="metric-numeric-field-select"
                    className="text-input"
                    value={form.numericFieldId}
                    disabled={saveBusy || !form.templateId}
                    onChange={(e) => {
                      updateForm({ numericFieldId: e.target.value });
                      setFormErrors((p) => ({ ...p, numericFieldId: undefined }));
                    }}
                    aria-invalid={Boolean(formErrors.numericFieldId)}
                    aria-describedby={formErrors.numericFieldId ? 'metric-numeric-field-err' : undefined}
                  >
                    <option value="">
                      {!form.templateId
                        ? 'Select a template first…'
                        : numberFields.length === 0
                          ? 'No number fields on this template'
                          : 'Choose a number field…'}
                    </option>
                    {numberFields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}{f.unit ? ` (${f.unit})` : ''}
                      </option>
                    ))}
                  </select>
                  {formErrors.numericFieldId && (
                    <p id="metric-numeric-field-err" className="error-note">{formErrors.numericFieldId}</p>
                  )}
                </div>
              )}

              <div>
                <label className="form-label" htmlFor="metric-groupby-select">
                  Group by <span className="required">*</span>
                </label>
                <select
                  id="metric-groupby-select"
                  className="text-input"
                  value={form.groupBy}
                  disabled={saveBusy}
                  onChange={(e) => {
                    const nextGroup = e.target.value;
                    updateForm({
                      groupBy: nextGroup,
                      groupFieldId: nextGroup === 'choice' ? form.groupFieldId : '',
                    });
                    setFormErrors((p) => ({ ...p, groupBy: undefined, groupFieldId: undefined }));
                  }}
                >
                  <option value="none">None (single total)</option>
                  <option value="choice">Choice field</option>
                  <option value="week">Week</option>
                  <option value="month">Month</option>
                </select>
              </div>

              {form.groupBy === 'choice' && (
                <div>
                  <label className="form-label" htmlFor="metric-group-field-select">
                    Choice field for grouping <span className="required">*</span>
                  </label>
                  <select
                    id="metric-group-field-select"
                    className="text-input"
                    value={form.groupFieldId}
                    disabled={saveBusy || !form.templateId}
                    onChange={(e) => {
                      updateForm({ groupFieldId: e.target.value });
                      setFormErrors((p) => ({ ...p, groupFieldId: undefined }));
                    }}
                    aria-invalid={Boolean(formErrors.groupFieldId)}
                    aria-describedby={formErrors.groupFieldId ? 'metric-group-field-err' : undefined}
                  >
                    <option value="">
                      {!form.templateId
                        ? 'Select a template first…'
                        : choiceFields.length === 0
                          ? 'No choice fields on this template'
                          : 'Choose a choice field…'}
                    </option>
                    {choiceFields.map((f) => (
                      <option key={f.id} value={f.id}>{f.label}</option>
                    ))}
                  </select>
                  {formErrors.groupFieldId && (
                    <p id="metric-group-field-err" className="error-note">{formErrors.groupFieldId}</p>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={handlePreview}
                disabled={previewBusy || saveBusy}
              >
                {previewBusy ? 'Previewing…' : 'Preview'}
              </button>
              <button
                type="submit"
                className="button button-primary"
                disabled={saveBusy || previewBusy}
              >
                {saveBusy ? 'Saving…' : form.id ? 'Save changes' : 'Save metric'}
              </button>
            </div>
          </form>

          {previewResult && (
            <div className="private-preview" aria-label="Metric preview results">
              <p className="eyebrow">PREVIEW ({previewResult.from} TO {previewResult.to})</p>
              {previewResult.buckets.length === 0 ? (
                <p className="muted">No approved records match this metric in the selected date window.</p>
              ) : (
                <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                  {previewResult.buckets.map((b) => (
                    <div
                      key={b.key}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '6px 10px',
                        background: '#fff',
                        borderRadius: 6,
                        border: '1px solid #e5eae4',
                      }}
                    >
                      <span>
                        <strong>{b.label}</strong>{' '}
                        <small className="muted">({b.contributingCount} record{b.contributingCount === 1 ? '' : 's'})</small>
                      </span>
                      <strong>{formatBucketValue(b.value)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </section>
  );
}
