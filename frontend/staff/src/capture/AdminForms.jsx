// IS 403: Admin React screen for private versioned capture templates; gated before load by capture.manage.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context.jsx';
import { captureApi } from './api.js';
import {
  FIELD_TYPES,
  MAX_FIELDS_PER_FORM,
  MAX_HELP_LEN,
  MAX_LABEL_LEN,
  MAX_OPTIONS_PER_CHOICE,
  MAX_UNIT_LEN,
  newUuid,
  validateTemplateDraft,
} from './validation.js';

const FIELD_TYPE_LABELS = {
  text: 'Text',
  number: 'Number',
  date: 'Date',
  boolean: 'Yes / No',
  choice: 'Choice list',
};

function makeEmptyField(type = 'text') {
  const base = {
    id: newUuid(),
    label: '',
    helpText: '',
    type,
    required: false,
  };
  if (type === 'number') {
    base.unit = '';
    base.integerOnly = false;
  } else if (type === 'choice') {
    base.options = [{ id: newUuid(), label: '' }];
  }
  return base;
}

function cloneFieldsForDraft(fields) {
  return (Array.isArray(fields) ? fields : []).map((f) => {
    const copy = {
      id: f.id,
      label: f.label || '',
      helpText: f.helpText || '',
      type: f.type,
      required: Boolean(f.required),
    };
    if (f.type === 'number') {
      copy.unit = f.unit || '';
      copy.integerOnly = Boolean(f.integerOnly);
    } else if (f.type === 'choice') {
      copy.options = Array.isArray(f.options)
        ? f.options.map((o) => ({ id: o.id, label: o.label || '' }))
        : [{ id: newUuid(), label: '' }];
    }
    return copy;
  });
}

function serializeFieldsForApi(fields) {
  return fields.map((f) => {
    const clean = {
      id: f.id,
      label: (f.label || '').trim(),
      helpText: (f.helpText || '').trim(),
      type: f.type,
      required: Boolean(f.required),
    };
    if (f.type === 'number') {
      const unit = (f.unit || '').trim();
      if (unit) clean.unit = unit;
      clean.integerOnly = Boolean(f.integerOnly);
    } else if (f.type === 'choice') {
      clean.options = (f.options || []).map((o) => ({
        id: o.id,
        label: (o.label || '').trim(),
      }));
    }
    return clean;
  });
}

function TemplateStatusBadge({ template }) {
  if (template.status === 'archived' || template.archivedAt) {
    return (
      <span className="status-pill status-neutral">
        <span className="status-dot" />
        Archived
      </span>
    );
  }
  if (template.status === 'published_with_draft') {
    return (
      <span className="status-pill status-waiting">
        <span className="status-dot" />
        Published v{template.publishedVersion?.versionNo ?? '?'} + Unsaved Draft
      </span>
    );
  }
  if (template.status === 'published') {
    return (
      <span className="status-pill status-good">
        <span className="status-dot" />
        Published v{template.publishedVersion?.versionNo ?? 1}
      </span>
    );
  }
  return (
    <span className="status-pill status-waiting">
      <span className="status-dot" />
      Draft
    </span>
  );
}

function MobileFormPreview({ title, fields }) {
  return (
    <aside className="panel" aria-label="Mobile field app preview">
      <div className="panel-heading" style={{ marginBottom: 12 }}>
        <div>
          <h2>Mobile preview (360px)</h2>
          <p>How this form appears on a field worker’s phone.</p>
        </div>
        <span className="tag tag-soft">360px</span>
      </div>
      <div
        style={{
          width: 360,
          maxWidth: '100%',
          margin: '0 auto',
          border: '2px solid #cfd9d2',
          borderRadius: 18,
          overflow: 'hidden',
          background: '#f4f7f3',
        }}
      >
        <div className="field-top" style={{ padding: '0 14px', height: 52 }}>
          <div className="brand-lockup">
            <span className="brand-mark" style={{ width: 28, height: 28, fontSize: 15 }}>S</span>
            <div>
              <strong>SR&amp;C Field</strong>
              <small>Mobile preview</small>
            </div>
          </div>
          <span className="connection-chip"><i />Online</span>
        </div>
        <div style={{ padding: '14px 12px 18px' }}>
          <p className="eyebrow" style={{ marginBottom: 4 }}>FIELD CAPTURE</p>
          <h3 style={{ margin: '0 0 10px', fontSize: 18, color: '#203b35' }}>
            {title?.trim() || 'Untitled form'}
          </h3>
          <div className="field-form" style={{ marginTop: 8 }}>
            <label className="field-label">
              Visit date <span className="required">*</span>
              <input type="date" readOnly value="" aria-label="Preview visit date" />
            </label>
            {fields.length === 0 ? (
              <p className="muted">Add fields to preview them here.</p>
            ) : (
              fields.map((f) => (
                <div key={f.id} style={{ marginBottom: 12 }}>
                  <div className="field-label" style={{ marginBottom: 4 }}>
                    <span>
                      {f.label?.trim() || 'Untitled field'}
                      {f.required && <span className="required"> *</span>}
                      {f.type === 'number' && f.unit?.trim() ? ` (${f.unit.trim()})` : ''}
                    </span>
                    {f.helpText?.trim() && (
                      <small style={{ display: 'block', fontWeight: 400, color: '#71817a', marginTop: 3 }}>
                        {f.helpText.trim()}
                      </small>
                    )}
                    {f.type === 'text' && (
                      <input type="text" readOnly placeholder="Enter text" aria-label={`Preview ${f.label || 'text field'}`} />
                    )}
                    {f.type === 'number' && (
                      <input
                        type="number"
                        readOnly
                        placeholder={f.integerOnly ? 'Whole number' : '0.00'}
                        aria-label={`Preview ${f.label || 'number field'}`}
                      />
                    )}
                    {f.type === 'date' && (
                      <input type="date" readOnly value="" aria-label={`Preview ${f.label || 'date field'}`} />
                    )}
                    {f.type === 'boolean' && (
                      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                        <span className="field-button secondary" style={{ flex: 1, textAlign: 'center' }}>Yes</span>
                        <span className="field-button secondary" style={{ flex: 1, textAlign: 'center' }}>No</span>
                      </div>
                    )}
                    {f.type === 'choice' && (
                      <select disabled aria-label={`Preview ${f.label || 'choice field'}`}>
                        <option>Choose an option…</option>
                        {(f.options || []).map((opt) => (
                          <option key={opt.id}>{opt.label?.trim() || 'Option'}</option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              ))
            )}
            <label className="field-label" style={{ marginBottom: 8 }}>
              Optional note
              <textarea rows="2" readOnly placeholder="Add any site context…" aria-label="Preview optional note" />
            </label>
            <div className="field-form-actions">
              <span className="field-button primary">Save locally</span>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

export function AdminForms() {
  const { can, search, notify } = useApp();
  const allowed = can('capture.manage');

  const [templates, setTemplates] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createSourceId, setCreateSourceId] = useState(null);
  const [createTitle, setCreateTitle] = useState('');
  const [createSlug, setCreateSlug] = useState('');
  const [createError, setCreateError] = useState('');
  const [createFieldErrors, setCreateFieldErrors] = useState({});
  const [creating, setCreating] = useState(false);

  const [selectedId, setSelectedId] = useState(null);
  const [templateDetail, setTemplateDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [draftTitle, setDraftTitle] = useState('');
  const [draftFields, setDraftFields] = useState([]);
  const [newFieldType, setNewFieldType] = useState('text');
  const [pendingTypeChange, setPendingTypeChange] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [validationErrors, setValidationErrors] = useState({});
  const [actionError, setActionError] = useState('');
  const [conflictState, setConflictState] = useState(null);
  const [publishDiff, setPublishDiff] = useState(null);
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showMobilePreview, setShowMobilePreview] = useState(true);

  const inFlight = useRef(false);

  const loadTemplates = useCallback(async () => {
    setLoadingList(true);
    setListError('');
    try {
      const res = await captureApi.listTemplates();
      setTemplates(Array.isArray(res?.items) ? res.items : []);
    } catch (err) {
      setListError(err.message || 'Could not load form templates.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (allowed) loadTemplates();
  }, [allowed, loadTemplates]);

  const applyServerVersion = useCallback((detail, { preserveEdits = false } = {}) => {
    setTemplateDetail(detail);
    const ver = detail?.selectedVersion || detail?.draftVersion || detail?.latestPublishedVersion;
    if (!preserveEdits && ver) {
      setDraftTitle(ver.title || '');
      setDraftFields(cloneFieldsForDraft(ver.fields));
      setDirty(false);
      setValidationErrors({});
      setPendingTypeChange(null);
    }
  }, []);

  const openTemplate = useCallback(async (id, versionId = undefined, { preserveEdits = false } = {}) => {
    setSelectedId(id);
    setLoadingDetail(true);
    setDetailError('');
    setActionError('');
    if (!preserveEdits) {
      setConflictState(null);
      setPublishDiff(null);
      setArchiveConfirm(false);
    }
    try {
      const res = await captureApi.getTemplate(id, versionId);
      if (!res?.item) throw new Error('Template details could not be loaded.');
      applyServerVersion(res.item, { preserveEdits });
    } catch (err) {
      setDetailError(err.message || 'Could not load form template.');
    } finally {
      setLoadingDetail(false);
    }
  }, [applyServerVersion]);

  const filteredTemplates = useMemo(() => {
    const q = (search || '').trim().toLowerCase();
    if (!q) return templates;
    return templates.filter((t) =>
      `${t.title || ''} ${t.slug || ''} ${t.status || ''}`.toLowerCase().includes(q),
    );
  }, [templates, search]);

  const activeTemplates = useMemo(
    () => filteredTemplates.filter((t) => t.status !== 'archived' && !t.archivedAt),
    [filteredTemplates],
  );
  const archivedTemplates = useMemo(
    () => filteredTemplates.filter((t) => t.status === 'archived' || Boolean(t.archivedAt)),
    [filteredTemplates],
  );

  const selectedVersion = templateDetail?.selectedVersion || null;
  const draftVersion = templateDetail?.draftVersion || null;
  const latestPublishedVersion = templateDetail?.latestPublishedVersion || null;
  const isArchived = Boolean(templateDetail?.archivedAt);

  const isHistoricalReadOnly = Boolean(
    selectedVersion
    && selectedVersion.state === 'published'
    && (Boolean(draftVersion) || selectedVersion.id !== latestPublishedVersion?.id),
  );
  const canEditSelected = Boolean(templateDetail) && !isArchived && !isHistoricalReadOnly;

  const publishedFieldIds = useMemo(() => {
    const ids = new Set();
    for (const f of (latestPublishedVersion?.fields || [])) ids.add(f.id);
    return ids;
  }, [latestPublishedVersion]);

  function openCreateBar(sourceTpl = null) {
    setCreateOpen(true);
    setCreateSourceId(sourceTpl ? sourceTpl.id : null);
    setCreateTitle(sourceTpl ? `${sourceTpl.title} (copy)` : '');
    setCreateSlug('');
    setCreateError('');
    setCreateFieldErrors({});
  }

  async function handleCreateSubmit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    const trimmedTitle = createTitle.trim();
    const trimmedSlug = createSlug.trim();
    const errs = {};
    if (!trimmedTitle || trimmedTitle.length > 120) {
      errs.title = 'Enter a form title (1-120 characters).';
    }
    if (trimmedSlug && !/^[a-z0-9][a-z0-9-]{1,79}$/.test(trimmedSlug)) {
      errs.slug = 'Use 2-80 lowercase letters, numbers, and hyphens.';
    }
    if (Object.keys(errs).length) {
      setCreateFieldErrors(errs);
      return;
    }

    inFlight.current = true;
    setCreating(true);
    setCreateError('');
    setCreateFieldErrors({});
    try {
      const payload = { title: trimmedTitle };
      if (trimmedSlug) payload.slug = trimmedSlug;
      if (createSourceId) payload.duplicateFromTemplateId = createSourceId;
      const res = await captureApi.createTemplate(payload);
      const createdId = res?.item?.id;
      setCreateOpen(false);
      setCreateSourceId(null);
      setCreateTitle('');
      setCreateSlug('');
      notify(createSourceId ? 'Template duplicated as a new draft.' : 'New form draft created.');
      await loadTemplates();
      if (createdId) await openTemplate(createdId);
    } catch (err) {
      setCreateError(err.message || 'Could not create form template.');
      setCreateFieldErrors(err.details?.fields || {});
    } finally {
      inFlight.current = false;
      setCreating(false);
    }
  }

  function updateFieldAt(index, patch) {
    setDraftFields((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
    setDirty(true);
  }

  function handleAddField() {
    if (draftFields.length >= MAX_FIELDS_PER_FORM) return;
    setDraftFields((prev) => [...prev, makeEmptyField(newFieldType)]);
    setDirty(true);
  }

  function handleMoveField(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= draftFields.length) return;
    setDraftFields((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
    setValidationErrors({});
    setPendingTypeChange(null);
    setDirty(true);
  }

  function handleRemoveField(index) {
    setDraftFields((prev) => prev.filter((_, i) => i !== index));
    setValidationErrors({});
    setPendingTypeChange(null);
    setDirty(true);
  }

  function requestFieldTypeChange(index, nextType) {
    const current = draftFields[index];
    if (!current || current.type === nextType) return;
    setPendingTypeChange({ index, fieldId: current.id, nextType });
  }

  function confirmFieldTypeChange() {
    if (!pendingTypeChange) return;
    const { index, nextType } = pendingTypeChange;
    setDraftFields((prev) =>
      prev.map((f, i) => {
        if (i !== index) return f;
        const replacement = {
          id: newUuid(),
          label: f.label,
          helpText: f.helpText,
          type: nextType,
          required: Boolean(f.required),
        };
        if (nextType === 'number') {
          replacement.unit = '';
          replacement.integerOnly = false;
        } else if (nextType === 'choice') {
          replacement.options = [{ id: newUuid(), label: '' }];
        }
        return replacement;
      }),
    );
    setPendingTypeChange(null);
    setValidationErrors({});
    setDirty(true);
  }

  function handleAddOption(fieldIndex) {
    setDraftFields((prev) =>
      prev.map((f, i) => {
        if (i !== fieldIndex) return f;
        const currentOpts = Array.isArray(f.options) ? f.options : [];
        if (currentOpts.length >= MAX_OPTIONS_PER_CHOICE) return f;
        return { ...f, options: [...currentOpts, { id: newUuid(), label: '' }] };
      }),
    );
    setDirty(true);
  }

  function handleOptionLabelChange(fieldIndex, optionIndex, label) {
    setDraftFields((prev) =>
      prev.map((f, i) => {
        if (i !== fieldIndex) return f;
        return {
          ...f,
          options: (f.options || []).map((o, oi) => (oi === optionIndex ? { ...o, label } : o)),
        };
      }),
    );
    setDirty(true);
  }

  function handleRemoveOption(fieldIndex, optionIndex) {
    setDraftFields((prev) =>
      prev.map((f, i) => {
        if (i !== fieldIndex) return f;
        const currentOpts = f.options || [];
        if (currentOpts.length <= 1) return f;
        return { ...f, options: currentOpts.filter((_, oi) => oi !== optionIndex) };
      }),
    );
    setDirty(true);
  }

  async function handleSaveDraft() {
    if (!templateDetail || !canEditSelected || inFlight.current) return;
    const check = validateTemplateDraft(draftTitle, draftFields);
    if (!check.valid) {
      setValidationErrors(check.errors);
      setActionError('Fix the highlighted form template errors before saving.');
      return;
    }

    inFlight.current = true;
    setBusy(true);
    setActionError('');
    setValidationErrors({});
    setConflictState(null);

    try {
      const payload = {
        title: draftTitle.trim(),
        fields: serializeFieldsForApi(draftFields),
        expectedRevision: draftVersion ? draftVersion.revision : 0,
        basePublishedVersionId: draftVersion ? null : (latestPublishedVersion?.id || null),
      };
      const res = await captureApi.saveDraft(templateDetail.id, payload);
      notify('Draft saved.');
      await loadTemplates();
      await openTemplate(templateDetail.id, res?.item?.id);
    } catch (err) {
      if (err.status === 409) {
        setConflictState({
          message: err.message || 'Another admin updated this draft. Refresh the latest version and reapply your edits.',
          serverRevision: err.details?.currentRevision ?? null,
        });
      } else {
        setActionError(err.message || 'Could not save draft.');
        if (err.details?.fields) setValidationErrors(err.details.fields);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function handleRefreshAndReapply() {
    if (!templateDetail || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setActionError('');
    try {
      await openTemplate(templateDetail.id, undefined, { preserveEdits: true });
      setConflictState(null);
      setDirty(true);
      notify('Loaded latest server revision and kept your local edits. Review and click Save draft.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function handlePublish() {
    if (!templateDetail || !draftVersion || dirty || inFlight.current) return;
    if (draftFields.length === 0) {
      setActionError('Add at least one field and save the draft before publishing.');
      return;
    }

    inFlight.current = true;
    setBusy(true);
    setActionError('');
    setConflictState(null);
    setPublishDiff(null);

    try {
      const res = await captureApi.publishTemplate(templateDetail.id, {
        draftVersionId: draftVersion.id,
        expectedRevision: draftVersion.revision,
      });
      setPublishDiff({
        versionNo: res?.item?.versionNo,
        added: res?.diff?.added || [],
        removed: res?.diff?.removed || [],
        renamed: res?.diff?.renamed || [],
      });
      notify(`Published version ${res?.item?.versionNo ?? ''}.`);
      await loadTemplates();
      await openTemplate(templateDetail.id, res?.item?.versionId, { preserveEdits: false });
    } catch (err) {
      if (err.status === 409) {
        setConflictState({
          message: err.message || 'Draft changed before publishing. Refresh and review before publishing.',
          serverRevision: err.details?.currentRevision ?? null,
        });
      } else {
        setActionError(err.message || 'Could not publish form template.');
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function handleArchive() {
    if (!templateDetail || isArchived || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setActionError('');
    try {
      await captureApi.archiveTemplate(templateDetail.id);
      setArchiveConfirm(false);
      notify('Form template archived.');
      await loadTemplates();
      await openTemplate(templateDetail.id);
    } catch (err) {
      setActionError(err.message || 'Could not archive template.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (!allowed) {
    return (
      <section className="page-content">
        <div className="inline-alert" role="status">
          <strong>Access unavailable.</strong> Your signed-in account does not have permission to manage configurable form templates.
        </div>
      </section>
    );
  }

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADAPTIVE CAPTURE · ADMIN</p>
          <h1>Form Templates</h1>
          <p className="page-description">
            Configure field capture forms, preview mobile layouts, and publish versioned schemas.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => loadTemplates()}
            disabled={loadingList || busy}
          >
            Refresh list
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => openCreateBar(null)}
            disabled={busy}
          >
            + Create new form
          </button>
        </div>
      </div>

      {createOpen && (
        <section className="panel detail-card" style={{ marginBottom: 18 }} aria-label={createSourceId ? 'Duplicate form template' : 'Create new form template'}>
          <div className="panel-heading" style={{ marginBottom: 12 }}>
            <div>
              <h2>{createSourceId ? 'Duplicate form template' : 'Create new form'}</h2>
              <p>
                {createSourceId
                  ? 'Creates an independent draft copy with fresh field IDs.'
                  : 'Starts a new draft template that you can edit and publish.'}
              </p>
            </div>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
            >
              Close
            </button>
          </div>
          {createError && (
            <div className="inline-alert error-note" role="alert" style={{ marginBottom: 12 }}>
              {createError}
            </div>
          )}
          <form onSubmit={handleCreateSubmit}>
            <div className="detail-grid" style={{ marginTop: 0 }}>
              <div>
                <label className="form-label" htmlFor="new-template-title">
                  Form title <span className="required">*</span>
                </label>
                <input
                  id="new-template-title"
                  className="text-input"
                  maxLength={120}
                  value={createTitle}
                  onChange={(e) => {
                    setCreateTitle(e.target.value);
                    setCreateFieldErrors((p) => ({ ...p, title: undefined }));
                  }}
                  aria-invalid={Boolean(createFieldErrors.title)}
                  aria-describedby={createFieldErrors.title ? 'new-template-title-err' : undefined}
                  placeholder="e.g. Community Borehole Check"
                />
                {createFieldErrors.title && (
                  <p id="new-template-title-err" className="error-note">{createFieldErrors.title}</p>
                )}
              </div>
              <div>
                <label className="form-label" htmlFor="new-template-slug">
                  Optional slug
                </label>
                <input
                  id="new-template-slug"
                  className="text-input"
                  maxLength={80}
                  value={createSlug}
                  onChange={(e) => {
                    setCreateSlug(e.target.value);
                    setCreateFieldErrors((p) => ({ ...p, slug: undefined }));
                  }}
                  aria-invalid={Boolean(createFieldErrors.slug)}
                  aria-describedby={createFieldErrors.slug ? 'new-template-slug-err' : 'new-template-slug-hint'}
                  placeholder="auto-generated if blank"
                />
                {createFieldErrors.slug ? (
                  <p id="new-template-slug-err" className="error-note">{createFieldErrors.slug}</p>
                ) : (
                  <p id="new-template-slug-hint" className="form-hint">Lowercase letters, numbers, and hyphens.</p>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="submit" className="button button-primary" disabled={creating}>
                {creating ? 'Creating…' : createSourceId ? 'Duplicate as draft' : 'Create draft'}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setCreateOpen(false)}
                disabled={creating}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {listError && (
        <div className="inline-alert error-note" role="alert" style={{ marginBottom: 14 }}>
          {listError}{' '}
          <button type="button" className="button button-secondary" onClick={loadTemplates} style={{ marginLeft: 8 }}>
            Retry
          </button>
        </div>
      )}

      <div className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-heading" style={{ marginBottom: 12 }}>
          <div>
            <h2>All form templates</h2>
            <p>Select a form to edit its draft, inspect published versions, or duplicate it.</p>
          </div>
          <span className="toolbar-caption">
            {loadingList ? 'Loading…' : `${filteredTemplates.length} template${filteredTemplates.length === 1 ? '' : 's'}`}
          </span>
        </div>

        {!loadingList && filteredTemplates.length === 0 ? (
          <div className="empty-state">
            <span aria-hidden="true">✧</span>
            <strong>No form templates found</strong>
            <p>{search ? 'Try clearing the search box or create a new form.' : 'Create your first form template to get started.'}</p>
          </div>
        ) : (
          <>
            {activeTemplates.length > 0 && (
              <div style={{ marginBottom: archivedTemplates.length ? 16 : 0 }}>
                <p className="eyebrow" style={{ marginBottom: 8 }}>ACTIVE &amp; DRAFT TEMPLATES ({activeTemplates.length})</p>
                <div className="record-list">
                  {activeTemplates.map((tpl) => {
                    const isSelected = selectedId === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        className="record-row"
                        style={{
                          minHeight: 68,
                          background: isSelected ? '#f2f8f4' : undefined,
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div className="record-summary">
                          <div className="record-title-line">
                            <strong>{tpl.title}</strong>
                            <TemplateStatusBadge template={tpl} />
                          </div>
                          <div className="record-meta">
                            <span>Slug: {tpl.slug}</span>
                            <span>{tpl.versions?.length || 0} version{tpl.versions?.length === 1 ? '' : 's'}</span>
                            {tpl.publishedVersion && <span>Latest published: v{tpl.publishedVersion.versionNo}</span>}
                            {tpl.draftVersion && <span>Draft rev {tpl.draftVersion.revision}</span>}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => openCreateBar(tpl)}
                            disabled={busy}
                          >
                            Duplicate
                          </button>
                          <button
                            type="button"
                            className={isSelected ? 'button button-primary' : 'button button-secondary'}
                            onClick={() => openTemplate(tpl.id)}
                            disabled={busy}
                          >
                            {isSelected ? 'Editing' : 'Open builder'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {archivedTemplates.length > 0 && (
              <div>
                <p className="eyebrow" style={{ marginBottom: 8 }}>ARCHIVED TEMPLATES ({archivedTemplates.length})</p>
                <div className="record-list">
                  {archivedTemplates.map((tpl) => {
                    const isSelected = selectedId === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        className="record-row"
                        style={{
                          minHeight: 64,
                          background: isSelected ? '#f2f8f4' : undefined,
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div className="record-summary">
                          <div className="record-title-line">
                            <strong>{tpl.title}</strong>
                            <TemplateStatusBadge template={tpl} />
                          </div>
                          <div className="record-meta">
                            <span>Slug: {tpl.slug}</span>
                            <span>{tpl.versions?.length || 0} version{tpl.versions?.length === 1 ? '' : 's'}</span>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => openCreateBar(tpl)}
                            disabled={busy}
                          >
                            Duplicate
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => openTemplate(tpl.id)}
                            disabled={busy}
                          >
                            View history
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {selectedId && (
        <section className="panel detail-card" aria-label="Form Builder">
          {loadingDetail && !templateDetail ? (
            <p className="muted">Loading form template…</p>
          ) : detailError ? (
            <div className="inline-alert error-note" role="alert">
              {detailError}{' '}
              <button
                type="button"
                className="button button-secondary"
                onClick={() => openTemplate(selectedId)}
                style={{ marginLeft: 8 }}
              >
                Retry
              </button>
            </div>
          ) : templateDetail ? (
            <>
              <div className="panel-heading" style={{ flexWrap: 'wrap', marginBottom: 14 }}>
                <div>
                  <p className="eyebrow" style={{ marginBottom: 4 }}>FORM BUILDER · {templateDetail.slug}</p>
                  <h2>{draftTitle || selectedVersion?.title || templateDetail.slug}</h2>
                  <p>
                    {selectedVersion
                      ? `Viewing v${selectedVersion.versionNo} (${selectedVersion.state}, rev ${selectedVersion.revision})`
                      : 'No version selected'}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div>
                    <label className="form-label" htmlFor="template-version-select" style={{ margin: '0 0 4px' }}>
                      Version
                    </label>
                    <select
                      id="template-version-select"
                      className="text-input"
                      style={{ marginBottom: 0, width: 'auto', minWidth: 210 }}
                      value={selectedVersion?.id || ''}
                      onChange={(e) => openTemplate(templateDetail.id, e.target.value)}
                      disabled={busy || loadingDetail}
                    >
                      {(templateDetail.versions || []).map((v) => (
                        <option key={v.id} value={v.id}>
                          v{v.versionNo} · {v.state === 'draft' ? `Draft (rev ${v.revision})` : 'Published'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setShowMobilePreview((p) => !p)}
                    aria-pressed={showMobilePreview}
                  >
                    {showMobilePreview ? 'Hide mobile preview' : 'Show mobile preview'}
                  </button>
                </div>
              </div>

              {isArchived && (
                <div className="inline-alert alert-warn" role="status" style={{ marginBottom: 12 }}>
                  <strong>Archived template (read-only).</strong> Historical records and metrics remain intact. Click <strong>Duplicate</strong> above to start a new editable form.
                </div>
              )}

              {!isArchived && isHistoricalReadOnly && (
                <div className="inline-alert alert-warn" role="status" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <span>
                    <strong>Read-only historical version (v{selectedVersion?.versionNo}).</strong> Published versions are immutable so historical submissions keep their exact schema.
                  </span>
                  {draftVersion ? (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => openTemplate(templateDetail.id, draftVersion.id)}
                      disabled={busy}
                    >
                      Switch to active draft (v{draftVersion.versionNo})
                    </button>
                  ) : latestPublishedVersion && (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => openTemplate(templateDetail.id, latestPublishedVersion.id)}
                      disabled={busy}
                    >
                      Open latest published (v{latestPublishedVersion.versionNo})
                    </button>
                  )}
                </div>
              )}

              {!isArchived && !isHistoricalReadOnly && !draftVersion && latestPublishedVersion && (
                <div className="inline-alert" role="status" style={{ marginBottom: 12 }}>
                  Viewing latest published version <strong>v{latestPublishedVersion.versionNo}</strong>. Any edits saved here will create a new <strong>Draft v{latestPublishedVersion.versionNo + 1}</strong> without changing the live field form until published.
                </div>
              )}

              {conflictState && (
                <div className="inline-alert error-note" role="alert" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <span>
                    <strong>Save conflict:</strong> {conflictState.message} Your unsaved edits are still preserved below.
                  </span>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={handleRefreshAndReapply}
                    disabled={busy}
                  >
                    Refresh latest &amp; reapply my edits
                  </button>
                </div>
              )}

              {publishDiff && (
                <div className="inline-alert alert-good" role="status" style={{ marginBottom: 12 }}>
                  <strong>Published v{publishDiff.versionNo} successfully.</strong>
                  <div style={{ marginTop: 6 }}>
                    <span>Added: {publishDiff.added.length ? publishDiff.added.map((f) => f.label).join(', ') : 'None'}</span>
                    {' · '}
                    <span>Removed: {publishDiff.removed.length ? publishDiff.removed.map((f) => f.label).join(', ') : 'None'}</span>
                    {' · '}
                    <span>
                      Renamed:{' '}
                      {publishDiff.renamed.length
                        ? publishDiff.renamed.map((f) => `${f.from} → ${f.to}`).join(', ')
                        : 'None'}
                    </span>
                  </div>
                </div>
              )}

              {actionError && (
                <div className="inline-alert error-note" role="alert" style={{ marginBottom: 12 }}>
                  {actionError}
                </div>
              )}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: showMobilePreview ? 'minmax(0, 1fr) 396px' : 'minmax(0, 1fr)',
                  gap: 18,
                  alignItems: 'start',
                }}
              >
                <div>
                  <div style={{ marginBottom: 14 }}>
                    <label className="form-label" htmlFor="builder-form-title">
                      Form title <span className="required">*</span>
                    </label>
                    <input
                      id="builder-form-title"
                      className="text-input"
                      maxLength={120}
                      value={draftTitle}
                      disabled={!canEditSelected || busy}
                      onChange={(e) => {
                        setDraftTitle(e.target.value);
                        setValidationErrors((p) => ({ ...p, title: undefined }));
                        setDirty(true);
                      }}
                      aria-invalid={Boolean(validationErrors.title)}
                      aria-describedby={validationErrors.title ? 'builder-form-title-err' : undefined}
                    />
                    {validationErrors.title && (
                      <p id="builder-form-title-err" className="error-note">{validationErrors.title}</p>
                    )}
                  </div>

                  {validationErrors.fields && (
                    <p className="error-note" role="alert">{validationErrors.fields}</p>
                  )}

                  <div style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
                    {draftFields.length === 0 ? (
                      <div className="empty-state" style={{ border: '1px dashed #dce6dd', borderRadius: 10 }}>
                        <strong>No fields yet</strong>
                        <p>Use “Add field” below to build this form.</p>
                      </div>
                    ) : (
                      draftFields.map((field, idx) => {
                        const labelErr = validationErrors[`fields.${idx}.label`];
                        const helpErr = validationErrors[`fields.${idx}.helpText`];
                        const unitErr = validationErrors[`fields.${idx}.unit`];
                        const optsErr = validationErrors[`fields.${idx}.options`];
                        const isTypePromptOpen = pendingTypeChange?.index === idx && pendingTypeChange?.fieldId === field.id;
                        const existedInPublished = publishedFieldIds.has(field.id);

                        return (
                          <article
                            key={field.id}
                            className="panel"
                            style={{ background: '#f8faf7', padding: 14 }}
                            aria-label={`Field ${idx + 1}: ${field.label || 'Untitled'}`}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span className="tag tag-soft">#{idx + 1}</span>
                                <span className="tag">{FIELD_TYPE_LABELS[field.type] || field.type}</span>
                                <small className="muted">ID: {field.id.slice(0, 8)}…</small>
                              </div>
                              {canEditSelected && (
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    onClick={() => handleMoveField(idx, -1)}
                                    disabled={busy || idx === 0}
                                    aria-label={`Move ${field.label || `field ${idx + 1}`} up`}
                                  >
                                    Move up
                                  </button>
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    onClick={() => handleMoveField(idx, 1)}
                                    disabled={busy || idx === draftFields.length - 1}
                                    aria-label={`Move ${field.label || `field ${idx + 1}`} down`}
                                  >
                                    Move down
                                  </button>
                                  <button
                                    type="button"
                                    className="button button-danger-quiet"
                                    onClick={() => handleRemoveField(idx)}
                                    disabled={busy}
                                    aria-label={`Remove ${field.label || `field ${idx + 1}`}`}
                                  >
                                    Remove field
                                  </button>
                                </div>
                              )}
                            </div>

                            {existedInPublished && canEditSelected && (
                              <p className="form-hint" style={{ marginTop: 0, marginBottom: 8 }}>
                                Published field — removing it preserves historical answers on existing records.
                              </p>
                            )}

                            <div className="detail-grid" style={{ marginTop: 0, gap: 12 }}>
                              <div>
                                <label className="form-label" htmlFor={`field-${field.id}-label`}>
                                  Field label <span className="required">*</span>
                                </label>
                                <input
                                  id={`field-${field.id}-label`}
                                  className="text-input"
                                  maxLength={MAX_LABEL_LEN}
                                  value={field.label}
                                  disabled={!canEditSelected || busy}
                                  onChange={(e) => {
                                    updateFieldAt(idx, { label: e.target.value });
                                    setValidationErrors((p) => ({ ...p, [`fields.${idx}.label`]: undefined }));
                                  }}
                                  aria-invalid={Boolean(labelErr)}
                                  aria-describedby={labelErr ? `field-${field.id}-label-err` : undefined}
                                />
                                {labelErr && (
                                  <p id={`field-${field.id}-label-err`} className="error-note">{labelErr}</p>
                                )}
                              </div>

                              <div>
                                <label className="form-label" htmlFor={`field-${field.id}-type`}>
                                  Field type
                                </label>
                                <select
                                  id={`field-${field.id}-type`}
                                  className="text-input"
                                  value={isTypePromptOpen ? pendingTypeChange.nextType : field.type}
                                  disabled={!canEditSelected || busy}
                                  onChange={(e) => requestFieldTypeChange(idx, e.target.value)}
                                >
                                  {FIELD_TYPES.map((t) => (
                                    <option key={t} value={t}>{FIELD_TYPE_LABELS[t] || t}</option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            {isTypePromptOpen && (
                              <div className="inline-alert alert-warn" role="alert" style={{ marginBottom: 10 }}>
                                <strong>Replace field with {FIELD_TYPE_LABELS[pendingTypeChange.nextType]}?</strong> Changing a field’s type issues a fresh field ID so historical records and metrics never mix incompatible answer types.
                                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                                  <button type="button" className="button button-primary" onClick={confirmFieldTypeChange}>
                                    Confirm type replacement
                                  </button>
                                  <button type="button" className="button button-secondary" onClick={() => setPendingTypeChange(null)}>
                                    Keep {FIELD_TYPE_LABELS[field.type]}
                                  </button>
                                </div>
                              </div>
                            )}

                            <div>
                              <label className="form-label" htmlFor={`field-${field.id}-help`}>
                                Help text
                              </label>
                              <input
                                id={`field-${field.id}-help`}
                                className="text-input"
                                maxLength={MAX_HELP_LEN}
                                value={field.helpText || ''}
                                disabled={!canEditSelected || busy}
                                onChange={(e) => {
                                  updateFieldAt(idx, { helpText: e.target.value });
                                  setValidationErrors((p) => ({ ...p, [`fields.${idx}.helpText`]: undefined }));
                                }}
                                aria-invalid={Boolean(helpErr)}
                                aria-describedby={helpErr ? `field-${field.id}-help-err` : undefined}
                                placeholder="Optional guidance shown under the label"
                              />
                              {helpErr && (
                                <p id={`field-${field.id}-help-err`} className="error-note">{helpErr}</p>
                              )}
                            </div>

                            <label className="form-label" htmlFor={`field-${field.id}-required`} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
                              <input
                                id={`field-${field.id}-required`}
                                type="checkbox"
                                checked={Boolean(field.required)}
                                disabled={!canEditSelected || busy}
                                onChange={(e) => updateFieldAt(idx, { required: e.target.checked })}
                              />
                              Required field
                            </label>

                            {field.type === 'number' && (
                              <div className="detail-grid" style={{ marginTop: 8, gap: 12 }}>
                                <div>
                                  <label className="form-label" htmlFor={`field-${field.id}-unit`}>
                                    Unit (optional)
                                  </label>
                                  <input
                                    id={`field-${field.id}-unit`}
                                    className="text-input"
                                    maxLength={MAX_UNIT_LEN}
                                    value={field.unit || ''}
                                    disabled={!canEditSelected || busy}
                                    onChange={(e) => {
                                      updateFieldAt(idx, { unit: e.target.value });
                                      setValidationErrors((p) => ({ ...p, [`fields.${idx}.unit`]: undefined }));
                                    }}
                                    aria-invalid={Boolean(unitErr)}
                                    aria-describedby={unitErr ? `field-${field.id}-unit-err` : undefined}
                                    placeholder="e.g. SBD, taps, students"
                                  />
                                  {unitErr && (
                                    <p id={`field-${field.id}-unit-err`} className="error-note">{unitErr}</p>
                                  )}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center' }}>
                                  <label className="form-label" htmlFor={`field-${field.id}-int`} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                    <input
                                      id={`field-${field.id}-int`}
                                      type="checkbox"
                                      checked={Boolean(field.integerOnly)}
                                      disabled={!canEditSelected || busy}
                                      onChange={(e) => updateFieldAt(idx, { integerOnly: e.target.checked })}
                                    />
                                    Whole numbers only (no decimals)
                                  </label>
                                </div>
                              </div>
                            )}

                            {field.type === 'choice' && (
                              <div style={{ marginTop: 8 }}>
                                <p className="form-label" style={{ marginBottom: 6 }}>
                                  Choice options (option IDs stay stable when labels are edited)
                                </p>
                                {optsErr && <p className="error-note" role="alert">{optsErr}</p>}
                                <div style={{ display: 'grid', gap: 6 }}>
                                  {(field.options || []).map((opt, optIdx) => {
                                    const optErr = validationErrors[`fields.${idx}.options.${optIdx}.label`];
                                    return (
                                      <div key={opt.id}>
                                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                          <label className="sr-only" htmlFor={`opt-${opt.id}`}>
                                            Option {optIdx + 1} label
                                          </label>
                                          <input
                                            id={`opt-${opt.id}`}
                                            className="text-input"
                                            style={{ marginBottom: 0 }}
                                            maxLength={MAX_LABEL_LEN}
                                            value={opt.label}
                                            disabled={!canEditSelected || busy}
                                            onChange={(e) => {
                                              handleOptionLabelChange(idx, optIdx, e.target.value);
                                              setValidationErrors((p) => ({ ...p, [`fields.${idx}.options.${optIdx}.label`]: undefined }));
                                            }}
                                            aria-invalid={Boolean(optErr)}
                                            aria-describedby={optErr ? `opt-${opt.id}-err` : undefined}
                                            placeholder={`Option ${optIdx + 1}`}
                                          />
                                          {canEditSelected && (
                                            <button
                                              type="button"
                                              className="button button-danger-quiet"
                                              onClick={() => handleRemoveOption(idx, optIdx)}
                                              disabled={busy || (field.options || []).length <= 1}
                                              aria-label={`Remove option ${opt.label || optIdx + 1}`}
                                            >
                                              Remove
                                            </button>
                                          )}
                                        </div>
                                        {optErr && (
                                          <p id={`opt-${opt.id}-err`} className="error-note">{optErr}</p>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                                {canEditSelected && (
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    style={{ marginTop: 8 }}
                                    onClick={() => handleAddOption(idx)}
                                    disabled={busy || (field.options || []).length >= MAX_OPTIONS_PER_CHOICE}
                                  >
                                    + Add option
                                  </button>
                                )}
                              </div>
                            )}
                          </article>
                        );
                      })
                    )}
                  </div>

                  {canEditSelected && (
                    <div
                      className="panel"
                      style={{ background: '#f8faf7', padding: 12, marginBottom: 16, display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}
                    >
                      <div>
                        <label className="form-label" htmlFor="add-field-type-select" style={{ marginTop: 0 }}>
                          New field type
                        </label>
                        <select
                          id="add-field-type-select"
                          className="text-input"
                          style={{ marginBottom: 0, width: 180 }}
                          value={newFieldType}
                          onChange={(e) => setNewFieldType(e.target.value)}
                          disabled={busy}
                        >
                          {FIELD_TYPES.map((t) => (
                            <option key={t} value={t}>{FIELD_TYPE_LABELS[t] || t}</option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={handleAddField}
                        disabled={busy || draftFields.length >= MAX_FIELDS_PER_FORM}
                      >
                        + Add field ({draftFields.length}/{MAX_FIELDS_PER_FORM})
                      </button>
                    </div>
                  )}

                  {!isArchived && (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                        paddingTop: 12,
                        borderTop: '1px solid #e5eae4',
                      }}
                    >
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {canEditSelected && (
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={handleSaveDraft}
                            disabled={busy}
                          >
                            {busy ? 'Saving…' : 'Save draft'}
                          </button>
                        )}
                        {canEditSelected && (
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={handlePublish}
                            disabled={busy || !draftVersion || dirty || draftFields.length === 0}
                          >
                            Publish draft
                          </button>
                        )}
                        {canEditSelected && dirty && (
                          <span className="form-hint">Save draft before publishing changes.</span>
                        )}
                      </div>

                      <div>
                        {archiveConfirm ? (
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <span className="error-note">Archive this form template?</span>
                            <button
                              type="button"
                              className="button button-danger"
                              onClick={handleArchive}
                              disabled={busy}
                            >
                              Confirm archive
                            </button>
                            <button
                              type="button"
                              className="button button-secondary"
                              onClick={() => setArchiveConfirm(false)}
                              disabled={busy}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="button button-danger-quiet"
                            onClick={() => setArchiveConfirm(true)}
                            disabled={busy}
                          >
                            Archive template
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {showMobilePreview && (
                  <MobileFormPreview title={draftTitle} fields={draftFields} />
                )}
              </div>
            </>
          ) : null}
        </section>
      )}
    </section>
  );
}
