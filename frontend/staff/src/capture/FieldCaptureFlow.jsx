// IS 403: Mobile React capture screen for private offline forms, notes, and queued sync; requires a real capture.use session.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context.jsx';
import { captureApi } from './api.js';
import {
  cloneCorrectedDraft,
  countUnsynced,
  discardRecord,
  freezeDraftToOutbox,
  getCachedCatalog,
  getCachedFormVersion,
  getOfflineEnrollmentState,
  listRecords,
  lockEnrollment,
  prepareForOffline,
  recordOnlineAuth,
  saveDraftRecord,
} from './idb.js';
import { clearSyncRetry, drainOutbox } from './syncEngine.js';
import {
  MAX_NOTE_LEN,
  MAX_TEXT_ANSWER_LEN,
  newUuid,
  solomonToday,
  validateCaptureFormInputs,
  validateCaptureNoteInputs,
} from './validation.js';
import { VoicePanel } from './VoicePanel.jsx';

const CAPTURE_BASE = '/staff/field/capture';

function resolveSubView(path) {
  const clean = String(path || '').replace(/\/+$/, '');
  if (clean === `${CAPTURE_BASE}/form`) return 'form';
  if (clean === `${CAPTURE_BASE}/note`) return 'note';
  if (clean === `${CAPTURE_BASE}/saved`) return 'saved';
  return 'home';
}

function collectFieldShellAssetUrls() {
  const urls = ['/staff/field/', '/staff/field/capture/'];
  if (typeof document !== 'undefined') {
    const elements = document.querySelectorAll("script[src], link[rel='stylesheet']");
    for (const el of elements) {
      const url = el.src || el.href;
      if (!url) continue;
      try {
        const parsed = new URL(url, window.location.origin);
        if (parsed.origin === window.location.origin) {
          urls.push(parsed.pathname + parsed.search);
        }
      } catch {
        // Ignore malformed asset URLs
      }
    }
  }
  return Array.from(new Set(urls));
}

async function defaultVerifyServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { ok: false, error: 'Service worker is not supported in this browser.' };
  }
  if (typeof window === 'undefined' || !('caches' in window)) {
    return { ok: false, error: 'Cache Storage is unavailable in this browser.' };
  }

  let registration = null;
  try {
    registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker not ready yet.')), 2500)),
    ]);
  } catch (error) {
    return { ok: false, error: error?.message || 'Field service worker is not active yet.' };
  }

  const urls = collectFieldShellAssetUrls();
  const worker = registration?.active;
  if (worker) {
    worker.postMessage({ type: 'CACHE_FIELD_ASSETS', urls });
  }

  const requiredPaths = ['/staff/field/', '/staff/field/capture/'];
  const assetPaths = urls.filter((u) => u.startsWith('/staff/assets/'));
  const allRequired = [...requiredPaths, ...assetPaths];

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const matches = await Promise.all(allRequired.map((u) => window.caches.match(u)));
    if (matches.every(Boolean)) {
      return {
        ok: true,
        detail: `Cached ${allRequired.length} shell/asset entries.`,
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  const missing = [];
  for (const u of allRequired) {
    if (!(await window.caches.match(u))) missing.push(u);
  }
  return {
    ok: false,
    error: `Offline shell missing cached entries (${missing.join(', ')}). Reload /staff/field/ online and try again.`,
  };
}

function formatAnswerForReview(field, value) {
  if (value === undefined || value === null || value === '') return 'Not recorded';
  if (!field) return String(value);
  if (field.type === 'boolean') return value === true ? 'Yes' : 'No';
  if (field.type === 'choice') {
    const option = (field.options || []).find((o) => o.id === value);
    return option ? option.label : String(value);
  }
  if (field.type === 'number' && field.unit) return `${value} ${field.unit}`;
  return String(value);
}

function formatShortTimestamp(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString('en', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function stepMarkStyle(ok) {
  return {
    display: 'inline-grid',
    placeItems: 'center',
    width: 22,
    height: 22,
    borderRadius: '50%',
    fontSize: 11,
    fontWeight: 700,
    flexShrink: 0,
    background: ok ? '#e8f4eb' : '#fae9e5',
    color: ok ? '#2d704b' : '#a75343',
  };
}

export function OfflinePrepareCard({
  staffId: staffIdProp,
  isOnline: isOnlineProp,
  onPrepared,
  swCheckFn,
}) {
  const app = useApp();
  const identityCandidate = staffIdProp ?? app?.session?.user?.staffId ?? app?.session?.user?.id ?? app?.session?.staffId ?? '';
  const staffId = typeof identityCandidate === 'string' && identityCandidate.trim().length > 0 && identityCandidate.trim().length <= 200
    ? identityCandidate.trim()
    : '';
  const isOnline = isOnlineProp ?? app?.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);

  const [preparing, setPreparing] = useState(false);
  const [enrollment, setEnrollment] = useState(null);
  const [lastResult, setLastResult] = useState(null);

  useEffect(() => {
    let active = true;
    if (!staffId) {
      setEnrollment(null);
      return;
    }
    getOfflineEnrollmentState(staffId)
      .then((state) => {
        if (active) setEnrollment(state);
      })
      .catch(() => {
        if (active) setEnrollment(null);
      });
    return () => { active = false; };
  }, [staffId]);

  const handlePrepare = async () => {
    if (!staffId || !isOnline || preparing) return;
    setPreparing(true);
    try {
      const catalogRes = await captureApi.getCatalog();
      const items = Array.isArray(catalogRes) ? catalogRes : (catalogRes?.items || []);
      const result = await prepareForOffline(staffId, items, swCheckFn || defaultVerifyServiceWorker);
      setLastResult(result);
      const nextEnrollment = await getOfflineEnrollmentState(staffId).catch(() => null);
      setEnrollment(nextEnrollment);
      onPrepared?.(result);
      if (result.ok) {
        app?.notify?.('Phone is ready for offline field visits.');
      }
    } catch (error) {
      const errResult = {
        ok: false,
        persistentGranted: false,
        checks: {
          idb: { ok: false, error: null },
          sw: { ok: false, error: null },
          catalog: { ok: false, count: 0, error: error?.message || 'Could not fetch form catalog.' },
        },
        error: error?.message || 'Could not prepare offline storage.',
      };
      setLastResult(errResult);
      onPrepared?.(errResult);
    } finally {
      setPreparing(false);
    }
  };

  const isReady = lastResult ? lastResult.ok : Boolean(enrollment?.offlineReady && enrollment?.valid);
  const showError = lastResult && !lastResult.ok;

  return (
    <section className="panel" aria-label="Offline device preparation" style={{ marginBottom: 14, padding: 15 }}>
      <div className="panel-heading" style={{ alignItems: 'center', marginBottom: 10 }}>
        <div>
          <h2 style={{ fontSize: 14 }}>Offline field readiness</h2>
          <p style={{ marginTop: 4 }}>
            Download published forms and verify device storage before heading out of signal.
          </p>
        </div>
        {isReady ? (
          <span className="status-pill status-good">
            <span className="status-dot" />
            Ready for field visits
          </span>
        ) : (
          <span className="status-pill status-waiting">
            <span className="status-dot" />
            Not prepared yet
          </span>
        )}
      </div>

      {showError && (
        <div className="inline-alert alert-warn" role="alert" style={{ marginBottom: 10 }}>
          <strong>Storage unavailable</strong> — {lastResult.error || 'Offline preparation could not be completed.'}
        </div>
      )}

      {lastResult && (
        <div className="check-list" style={{ paddingTop: 4, paddingBottom: 8 }}>
          <p style={{ margin: '6px 0', fontSize: 11 }}>
            <span style={stepMarkStyle(lastResult.checks?.idb?.ok)}>
              {lastResult.checks?.idb?.ok ? '✓' : '!'}
            </span>
            <span>
              Local database (<code>srnc-capture-v1</code>):{' '}
              {lastResult.checks?.idb?.ok ? 'Write & read verified' : (lastResult.checks?.idb?.error || 'Failed')}
            </span>
          </p>
          <p style={{ margin: '6px 0', fontSize: 11 }}>
            <span style={stepMarkStyle(lastResult.checks?.sw?.ok)}>
              {lastResult.checks?.sw?.ok ? '✓' : '!'}
            </span>
            <span>
              Offline app shell:{' '}
              {lastResult.checks?.sw?.ok ? 'Field shell & assets cached' : (lastResult.checks?.sw?.error || 'Not cached')}
            </span>
          </p>
          <p style={{ margin: '6px 0', fontSize: 11 }}>
            <span style={stepMarkStyle(lastResult.checks?.catalog?.ok)}>
              {lastResult.checks?.catalog?.ok ? '✓' : '!'}
            </span>
            <span>
              Published forms:{' '}
              {lastResult.checks?.catalog?.ok
                ? `${lastResult.checks.catalog.count} form${lastResult.checks.catalog.count === 1 ? '' : 's'} cached`
                : (lastResult.checks?.catalog?.error || 'Unavailable')}
            </span>
          </p>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 10 }}>
            {lastResult.persistentGranted
              ? 'Persistent device storage granted by browser.'
              : 'Standard browser storage active (persistent lock unavailable; avoid clearing site data).'}
          </p>
        </div>
      )}

      <button
        type="button"
        className="field-button primary"
        style={{ width: '100%', minHeight: 44, fontSize: 13 }}
        disabled={!isOnline || !staffId || preparing}
        onClick={handlePrepare}
      >
        {preparing
          ? 'Preparing device…'
          : !isOnline
            ? 'Connect online to prepare phone'
            : isReady
              ? 'Refresh offline forms & checks'
              : 'Prepare for offline'}
      </button>
    </section>
  );
}

export function FieldCaptureFlow({
  staffId: staffIdProp,
  staffName: staffNameProp,
  staffEmail: staffEmailProp,
  isOnline: isOnlineProp,
  offlineMode = false,
  path: pathProp,
  navigate: navigateProp,
  swCheckFn,
}) {
  const app = useApp();
  const staffId = staffIdProp ?? app?.session?.user?.id ?? app?.session?.user?.staffId ?? app?.session?.staffId ?? '';
  const staffName = staffNameProp ?? app?.session?.user?.name ?? '';
  const staffEmail = staffEmailProp ?? app?.session?.user?.email ?? '';
  const isOnline = isOnlineProp ?? app?.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  const canUseOnlineApi = isOnline && !offlineMode;

  const [localPath, setLocalPath] = useState(() => (typeof window !== 'undefined' ? window.location.pathname : CAPTURE_BASE));
  const currentPath = pathProp ?? app?.path ?? localPath;
  const view = resolveSubView(currentPath);

  const navigateTo = useCallback((to) => {
    if (typeof navigateProp === 'function') {
      navigateProp(to);
      return;
    }
    if (typeof app?.navigate === 'function') {
      app.navigate(to);
      return;
    }
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', to);
    }
    setLocalPath(to);
  }, [app, navigateProp]);

  const [enrollment, setEnrollment] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [records, setRecords] = useState([]);
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [voiceStatus, setVoiceStatus] = useState({ enabled: false, simulated: false });
  const [authStopped, setAuthStopped] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');

  // Form entry state
  const [formStep, setFormStep] = useState('select'); // select | edit | review | confirmed
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [formDraftId, setFormDraftId] = useState(null);
  const [visitDate, setVisitDate] = useState(() => solomonToday());
  const [answers, setAnswers] = useState({});
  const [formNote, setFormNote] = useState('');
  const [formErrors, setFormErrors] = useState({});
  const [formAutosave, setFormAutosave] = useState('idle'); // idle | saving | saved | error
  const [voiceFilledIds, setVoiceFilledIds] = useState(() => new Set());
  const [savingOutbox, setSavingOutbox] = useState(false);

  // Note entry state
  const [noteStep, setNoteStep] = useState('edit'); // edit | review | confirmed
  const [noteDraftId, setNoteDraftId] = useState(null);
  const [noteVisitDate, setNoteVisitDate] = useState(() => solomonToday());
  const [noteText, setNoteText] = useState('');
  const [noteErrors, setNoteErrors] = useState({});
  const [noteAutosave, setNoteAutosave] = useState('idle');

  // Saved work filter
  const [savedFilter, setSavedFilter] = useState('all'); // all | draft | queued | attention | synced

  // Refs for debounced autosave and flush on blur / pagehide
  const formTimerRef = useRef(null);
  const noteTimerRef = useRef(null);
  const formDraftIdRef = useRef(null);
  const noteDraftIdRef = useRef(null);
  const latestFormRef = useRef(null);
  const latestNoteRef = useRef(null);
  const mountedRef = useRef(true);

  const reloadRecordsAndEnrollment = useCallback(async () => {
    if (!staffId) return;
    const [recs, count, enrollState] = await Promise.all([
      listRecords(staffId).catch(() => []),
      countUnsynced(staffId).catch(() => 0),
      getOfflineEnrollmentState(staffId).catch(() => null),
    ]);
    if (!mountedRef.current) return;
    setRecords(recs);
    setUnsyncedCount(count);
    setEnrollment(enrollState);
  }, [staffId]);

  const loadCatalog = useCallback(async () => {
    if (!staffId) return;
    if (canUseOnlineApi) {
      try {
        const res = await captureApi.getCatalog();
        const items = Array.isArray(res) ? res : (res?.items || []);
        if (mountedRef.current) setCatalog(items);
        return;
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          setAuthStopped(true);
        }
      }
    }
    const cached = await getCachedCatalog(staffId).catch(() => []);
    if (mountedRef.current) setCatalog(cached);
  }, [canUseOnlineApi, staffId]);

  const runSync = useCallback(async () => {
    if (!staffId || !canUseOnlineApi || authStopped) return;
    setSyncingNow(true);
    try {
      const result = await drainOutbox({
        staffId,
        onUpdate: () => {
          reloadRecordsAndEnrollment();
        },
        onAuthStopped: () => {
          if (mountedRef.current) {
            setAuthStopped(true);
          }
          reloadRecordsAndEnrollment();
        },
      });
      if (mountedRef.current && result?.syncedCount > 0) {
        app?.notify?.(`Synced ${result.syncedCount} record${result.syncedCount === 1 ? '' : 's'}.`);
      }
    } finally {
      if (mountedRef.current) setSyncingNow(false);
      reloadRecordsAndEnrollment();
    }
  }, [app, authStopped, canUseOnlineApi, reloadRecordsAndEnrollment, staffId]);

  // Initial auth recording, catalog load, voice check, and sync triggers
  useEffect(() => {
    mountedRef.current = true;
    const onRecordsChanged = () => { reloadRecordsAndEnrollment(); };
    if (typeof window !== 'undefined') {
      window.addEventListener('srnc:capture-records-changed', onRecordsChanged);
    }
    return () => {
      mountedRef.current = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('srnc:capture-records-changed', onRecordsChanged);
      }
      clearSyncRetry(staffId);
    };
  }, [reloadRecordsAndEnrollment, staffId]);

  useEffect(() => {
    if (!staffId) return;
    let active = true;
    (async () => {
      if (canUseOnlineApi && app?.session?.user) {
        await recordOnlineAuth(staffId, staffName, staffEmail).catch(() => {});
        if (active) setAuthStopped(false);
      }
      await reloadRecordsAndEnrollment();
      await loadCatalog();

      if (canUseOnlineApi) {
        try {
          const vs = await captureApi.getVoiceStatus();
          if (active) setVoiceStatus(vs || { enabled: false, simulated: false });
        } catch {
          if (active) setVoiceStatus({ enabled: false, simulated: false });
        }
        if (active) runSync();
      } else {
        if (active) setVoiceStatus({ enabled: false, simulated: false });
      }
    })();
    return () => { active = false; };
  }, [app?.session?.user, canUseOnlineApi, loadCatalog, reloadRecordsAndEnrollment, runSync, staffEmail, staffId, staffName]);

  // Foreground / online sync triggers
  useEffect(() => {
    if (typeof window === 'undefined' || !staffId) return;
    const handleForeground = () => {
      if (document.visibilityState !== 'hidden' && canUseOnlineApi && !authStopped) {
        runSync();
      }
    };
    window.addEventListener('online', handleForeground);
    window.addEventListener('focus', handleForeground);
    document.addEventListener('visibilitychange', handleForeground);
    return () => {
      window.removeEventListener('online', handleForeground);
      window.removeEventListener('focus', handleForeground);
      document.removeEventListener('visibilitychange', handleForeground);
    };
  }, [authStopped, canUseOnlineApi, runSync, staffId]);

  const isOfflineLocked = Boolean(
    authStopped || ((!canUseOnlineApi || offlineMode) && enrollment && !enrollment.valid),
  );
  const lockReason = enrollment?.reason || 'Offline capture is locked. Connect and sign in to continue.';

  async function handleSignOut() {
    if (staffId) await lockEnrollment(staffId, 'Signed out. Sign in again before syncing saved capture work.').catch(() => {});
    await app?.signOut?.();
  }

  // Keep latest form state ref updated for flush
  useEffect(() => {
    latestFormRef.current = selectedVersion && formStep === 'edit' && !isOfflineLocked
      ? {
        localId: formDraftId,
        kind: 'form',
        templateId: selectedVersion.templateId || null,
        templateVersionId: selectedVersion.versionId || selectedVersion.id,
        templateTitle: selectedVersion.title || 'Field form',
        visitDate,
        answers,
        note: formNote,
      }
      : null;
  }, [answers, formDraftId, formNote, formStep, isOfflineLocked, selectedVersion, visitDate]);

  useEffect(() => {
    latestNoteRef.current = noteStep === 'edit' && !isOfflineLocked
      ? {
        localId: noteDraftId,
        kind: 'note',
        visitDate: noteVisitDate,
        note: noteText,
      }
      : null;
  }, [isOfflineLocked, noteDraftId, noteStep, noteText, noteVisitDate]);

  const flushFormDraft = useCallback(async () => {
    if (formTimerRef.current) {
      clearTimeout(formTimerRef.current);
      formTimerRef.current = null;
    }
    const payload = latestFormRef.current;
    if (!staffId || !payload) return null;
    const localId = payload.localId || (formDraftIdRef.current ??= newUuid());
    formDraftIdRef.current = localId;
    setFormAutosave('saving');
    try {
      const saved = await saveDraftRecord(staffId, { ...payload, localId });
      if (mountedRef.current) {
        setFormDraftId(saved.localId);
        setFormAutosave('saved');
      }
      await reloadRecordsAndEnrollment();
      return saved;
    } catch {
      if (mountedRef.current) setFormAutosave('error');
      return null;
    }
  }, [reloadRecordsAndEnrollment, staffId]);

  const flushNoteDraft = useCallback(async () => {
    if (noteTimerRef.current) {
      clearTimeout(noteTimerRef.current);
      noteTimerRef.current = null;
    }
    const payload = latestNoteRef.current;
    if (!staffId || !payload) return null;
    if (!payload.localId && !noteDraftIdRef.current && !payload.note.trim()) return null;
    const localId = payload.localId || (noteDraftIdRef.current ??= newUuid());
    noteDraftIdRef.current = localId;
    setNoteAutosave('saving');
    try {
      const saved = await saveDraftRecord(staffId, { ...payload, localId });
      if (mountedRef.current) {
        setNoteDraftId(saved.localId);
        setNoteAutosave('saved');
      }
      await reloadRecordsAndEnrollment();
      return saved;
    } catch {
      if (mountedRef.current) setNoteAutosave('error');
      return null;
    }
  }, [reloadRecordsAndEnrollment, staffId]);

  const scheduleFormAutosave = useCallback(() => {
    if (formTimerRef.current) clearTimeout(formTimerRef.current);
    setFormAutosave('idle');
    formTimerRef.current = setTimeout(() => {
      flushFormDraft();
    }, 250);
  }, [flushFormDraft]);

  const scheduleNoteAutosave = useCallback(() => {
    if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
    setNoteAutosave('idle');
    noteTimerRef.current = setTimeout(() => {
      flushNoteDraft();
    }, 250);
  }, [flushNoteDraft]);

  // Flush pending drafts on pagehide / hidden
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePageHide = () => {
      if (formTimerRef.current || latestFormRef.current) {
        flushFormDraft();
      }
      if (noteTimerRef.current || latestNoteRef.current) {
        flushNoteDraft();
      }
    };
    const handleVis = () => {
      if (document.visibilityState === 'hidden') handlePageHide();
    };
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVis);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVis);
      if (formTimerRef.current) clearTimeout(formTimerRef.current);
      if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
    };
  }, [flushFormDraft, flushNoteDraft]);

  const startFreshForm = () => {
    formDraftIdRef.current = null;
    setSelectedVersion(null);
    setFormDraftId(null);
    setVisitDate(solomonToday());
    setAnswers({});
    setFormNote('');
    setFormErrors({});
    setFormAutosave('idle');
    setVoiceFilledIds(new Set());
    setStatusBanner('');
    setFormStep('select');
    navigateTo(`${CAPTURE_BASE}/form`);
  };

  const selectFormVersion = (item) => {
    formDraftIdRef.current = null;
    setSelectedVersion(item);
    setFormDraftId(null);
    setVisitDate(solomonToday());
    setAnswers({});
    setFormNote('');
    setFormErrors({});
    setFormAutosave('idle');
    setVoiceFilledIds(new Set());
    setFormStep('edit');
  };

  const startFreshNote = () => {
    noteDraftIdRef.current = null;
    setNoteDraftId(null);
    setNoteVisitDate(solomonToday());
    setNoteText('');
    setNoteErrors({});
    setNoteAutosave('idle');
    setStatusBanner('');
    setNoteStep('edit');
    navigateTo(`${CAPTURE_BASE}/note`);
  };

  const resumeDraft = async (record) => {
    if (isOfflineLocked) return;
    setStatusBanner('');
    if (record.kind === 'note') {
      noteDraftIdRef.current = record.localId;
      setNoteDraftId(record.localId);
      setNoteVisitDate(record.visitDate || solomonToday());
      setNoteText(record.note || '');
      setNoteErrors({});
      setNoteAutosave('saved');
      setNoteStep('edit');
      navigateTo(`${CAPTURE_BASE}/note`);
      return;
    }

    const versionId = record.templateVersionId;
    let version = catalog.find((c) => (c.versionId || c.id) === versionId) || null;
    if (!version && versionId) {
      version = await getCachedFormVersion(staffId, versionId);
    }
    if (!version && canUseOnlineApi && record.templateId && versionId) {
      try {
        const res = await captureApi.getTemplate(record.templateId, versionId);
        version = res?.version || res?.item || null;
      } catch {
        version = null;
      }
    }
    if (!version) {
      setStatusBanner('This draft’s form definition is not cached on this phone. Connect online to resume it.');
      return;
    }
    setSelectedVersion(version);
    formDraftIdRef.current = record.localId;
    setFormDraftId(record.localId);
    setVisitDate(record.visitDate || solomonToday());
    setAnswers(record.answers || {});
    setFormNote(record.note || '');
    setFormErrors({});
    setFormAutosave('saved');
    setVoiceFilledIds(new Set());
    setFormStep('edit');
    navigateTo(`${CAPTURE_BASE}/form`);
  };

  const handleUpdateAnswer = (fieldId, value) => {
    setAnswers((prev) => {
      const next = { ...prev };
      if (value === undefined || value === null || value === '') {
        delete next[fieldId];
      } else {
        next[fieldId] = value;
      }
      return next;
    });
    setFormErrors((prev) => {
      if (!prev[`answers.${fieldId}`] && !prev._form) return prev;
      const next = { ...prev };
      delete next[`answers.${fieldId}`];
      delete next._form;
      return next;
    });
    scheduleFormAutosave();
  };

  const handleApplyVoiceSuggestion = (fieldId, value) => {
    setAnswers((prev) => ({ ...prev, [fieldId]: value }));
    setVoiceFilledIds((prev) => {
      const next = new Set(prev);
      next.add(fieldId);
      return next;
    });
    setFormErrors((prev) => {
      const next = { ...prev };
      delete next[`answers.${fieldId}`];
      delete next._form;
      return next;
    });
    scheduleFormAutosave();
  };

  const handleInvalidateVoice = () => {
    setVoiceFilledIds(new Set());
  };

  const handleReviewForm = async (event) => {
    event.preventDefault();
    const validation = validateCaptureFormInputs(selectedVersion, visitDate, answers, formNote);
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }
    setFormErrors({});
    await flushFormDraft();
    setFormStep('review');
  };

  const handleConfirmForm = async () => {
    if (savingOutbox || isOfflineLocked) return;
    setSavingOutbox(true);
    try {
      const saved = await flushFormDraft();
      const targetId = saved?.localId || formDraftIdRef.current || formDraftId;
      if (!targetId) throw new Error('Could not save draft before confirming.');
      await freezeDraftToOutbox(staffId, targetId);
      formDraftIdRef.current = null;
      setFormDraftId(null);
      setFormStep('confirmed');
      setStatusBanner('Saved on this phone');
      await reloadRecordsAndEnrollment();
      if (canUseOnlineApi && !authStopped) {
        runSync();
      }
    } catch (error) {
      setFormErrors({ _form: error?.message || 'Could not save entry to phone outbox.' });
      setFormStep('edit');
    } finally {
      setSavingOutbox(false);
    }
  };

  const handleReviewNote = async (event) => {
    event.preventDefault();
    const validation = validateCaptureNoteInputs(noteVisitDate, noteText);
    if (!validation.valid) {
      setNoteErrors(validation.errors);
      return;
    }
    setNoteErrors({});
    await flushNoteDraft();
    setNoteStep('review');
  };

  const handleConfirmNote = async () => {
    if (savingOutbox || isOfflineLocked) return;
    setSavingOutbox(true);
    try {
      const saved = await flushNoteDraft();
      const targetId = saved?.localId || noteDraftIdRef.current || noteDraftId;
      if (!targetId) throw new Error('Could not save note draft before confirming.');
      await freezeDraftToOutbox(staffId, targetId);
      noteDraftIdRef.current = null;
      setNoteDraftId(null);
      setNoteStep('confirmed');
      setStatusBanner('Saved on this phone');
      await reloadRecordsAndEnrollment();
      if (canUseOnlineApi && !authStopped) {
        runSync();
      }
    } catch (error) {
      setNoteErrors({ note: error?.message || 'Could not save note to phone outbox.' });
      setNoteStep('edit');
    } finally {
      setSavingOutbox(false);
    }
  };

  const handleCloneCorrected = async (failedLocalId) => {
    if (isOfflineLocked) return;
    const newDraft = await cloneCorrectedDraft(staffId, failedLocalId);
    await reloadRecordsAndEnrollment();
    await resumeDraft(newDraft);
  };

  const handleDiscardRecord = async (localId) => {
    await discardRecord(staffId, localId);
    await reloadRecordsAndEnrollment();
  };

  const grouped = useMemo(() => {
    const drafts = [];
    const queued = [];
    const attention = [];
    const synced = [];
    for (const r of records) {
      if (r.syncStatus === 'draft') drafts.push(r);
      else if (r.syncStatus === 'waiting' || r.syncStatus === 'syncing') queued.push(r);
      else if (r.syncStatus === 'needs_attention') attention.push(r);
      else if (r.syncStatus === 'synced') synced.push(r);
    }
    return { drafts, queued, attention, synced };
  }, [records]);

  const showSignInToSync = offlineMode || authStopped || Boolean(enrollment?.locked);

  return (
    <div className="field-app" style={{ paddingBottom: 32 }}>
      <header className="field-top">
        <div className="brand-lockup">
          <span className="brand-mark">S</span>
          <div>
            <strong>SR&amp;C Capture</strong>
            <small>{staffName || 'FIELD WORKSPACE'}</small>
          </div>
        </div>
        <span className={`connection-chip ${canUseOnlineApi ? 'online' : 'offline'}`}>
          <i />
          {canUseOnlineApi ? 'Online' : 'Offline'}
        </span>
        <button type="button" className="field-signout" onClick={handleSignOut}>Sign out</button>
      </header>

      <main className="field-main">
        {view !== 'home' && (
          <div style={{ marginBottom: 12 }}>
            <button
              type="button"
              className="field-button secondary"
              style={{ minHeight: 44, padding: '8px 14px', fontSize: 12 }}
              onClick={() => navigateTo(`${CAPTURE_BASE}/`)}
            >
              ‹ Back to capture home
            </button>
          </div>
        )}

        {isOfflineLocked && (
          <div className="inline-alert alert-warn" role="alert" style={{ marginBottom: 14, fontSize: 12 }}>
            <strong>Offline access locked:</strong> {lockReason}
          </div>
        )}

        {showSignInToSync && (
          <div className="inline-alert alert-warn" role="status" style={{ marginBottom: 14, fontSize: 12 }}>
            <strong>Sign in to sync</strong> — Saved work stays safely on this phone until you sign in again online.
          </div>
        )}

        {statusBanner && (
          <div className="inline-alert alert-good" role="status" style={{ marginBottom: 14, fontSize: 12 }}>
            <strong>{statusBanner}</strong>
          </div>
        )}

        {/* HOME SUB-VIEW */}
        {view === 'home' && (
          <>
            <div className="field-greeting">
              <div>
                <p className="eyebrow">FIELD VISIT CAPTURE</p>
                <h1>{staffName ? `Hello, ${staffName}` : 'Field capture'}</h1>
                <p>Complete forms or follow-up notes even without signal.</p>
              </div>
              <button
                type="button"
                className="field-button secondary"
                style={{ minHeight: 44, fontSize: 11 }}
                onClick={() => navigateTo('/staff/field/')}
              >
                Field home
              </button>
            </div>

            <section className="field-status-card" style={{ marginBottom: 14 }}>
              <div className="status-icon">{canUseOnlineApi ? '↥' : '⌁'}</div>
              <div>
                <strong>
                  {showSignInToSync
                    ? 'Sign in to sync'
                    : unsyncedCount > 0
                      ? `${unsyncedCount} item${unsyncedCount === 1 ? '' : 's'} on this phone`
                      : 'All saved work is synced'}
                </strong>
                <p>
                  {grouped.queued.length > 0
                    ? `${grouped.queued.length} waiting to sync`
                    : 'Drafts and confirmed work are stored privately on this device.'}
                </p>
              </div>
              <button
                type="button"
                className="field-sync-button"
                style={{ minHeight: 44, padding: '8px 14px', fontSize: 12 }}
                disabled={!canUseOnlineApi || showSignInToSync || syncingNow || grouped.queued.length === 0}
                onClick={runSync}
              >
                {syncingNow ? 'Syncing…' : 'Sync now'}
              </button>
            </section>

            <OfflinePrepareCard
              staffId={staffId}
              isOnline={canUseOnlineApi}
              swCheckFn={swCheckFn}
              onPrepared={() => {
                reloadRecordsAndEnrollment();
                loadCatalog();
              }}
            />

            <div className="field-quick-actions" style={{ gridTemplateColumns: '1fr', gap: 10 }}>
              <button
                type="button"
                style={{ minHeight: 56, padding: '12px 14px' }}
                disabled={isOfflineLocked}
                onClick={startFreshForm}
              >
                <span className="quick-icon green">＋</span>
                <span>
                  <strong style={{ fontSize: 13 }}>Fill out a form</strong>
                  <small style={{ fontSize: 11 }}>Structured visit record ({catalog.length} published)</small>
                </span>
                <b>›</b>
              </button>

              <button
                type="button"
                style={{ minHeight: 56, padding: '12px 14px' }}
                disabled={isOfflineLocked}
                onClick={startFreshNote}
              >
                <span className="quick-icon gold">✎</span>
                <span>
                  <strong style={{ fontSize: 13 }}>Take a note</strong>
                  <small style={{ fontSize: 11 }}>Quick follow-up or observation</small>
                </span>
                <b>›</b>
              </button>

              <button
                type="button"
                style={{ minHeight: 56, padding: '12px 14px' }}
                onClick={() => navigateTo(`${CAPTURE_BASE}/saved`)}
              >
                <span className="quick-icon green">▤</span>
                <span>
                  <strong style={{ fontSize: 13 }}>Saved work ({records.length})</strong>
                  <small style={{ fontSize: 11 }}>
                    {grouped.drafts.length} draft · {grouped.queued.length} waiting · {grouped.attention.length} attention
                  </small>
                </span>
                <b>›</b>
              </button>
            </div>
          </>
        )}

        {/* FORM SUB-VIEW */}
        {view === 'form' && (
          <section aria-label="Fill out a form">
            <div className="field-greeting">
              <div>
                <p className="eyebrow">STRUCTURED VISIT FORM</p>
                <h1>{selectedVersion ? selectedVersion.title : 'Choose a form'}</h1>
              </div>
            </div>

            {formStep === 'select' && (
              <div style={{ display: 'grid', gap: 10 }}>
                {catalog.length === 0 ? (
                  <div className="field-empty">
                    <span>!</span>
                    <strong>No published forms available on this phone</strong>
                    <p>Connect online and tap Prepare for offline to download published forms.</p>
                  </div>
                ) : (
                  catalog.map((item) => (
                    <button
                      key={item.versionId || item.id}
                      type="button"
                      className="saved-work-card"
                      style={{
                        textAlign: 'left',
                        width: '100%',
                        minHeight: 56,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                      disabled={isOfflineLocked}
                      onClick={() => selectFormVersion(item)}
                    >
                      <span>
                        <strong style={{ display: 'block', fontSize: 14, color: '#203b35' }}>{item.title}</strong>
                        <small style={{ fontSize: 11, color: '#71817a' }}>
                          {(item.fields || []).length} field{(item.fields || []).length === 1 ? '' : 's'} · v{item.versionNo || 1}
                        </small>
                      </span>
                      <span style={{ fontSize: 20, color: '#28694d' }}>›</span>
                    </button>
                  ))
                )}
              </div>
            )}

            {formStep === 'edit' && selectedVersion && (
              <form className="field-form" onSubmit={handleReviewForm} noValidate>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
                  <button
                    type="button"
                    className="field-button secondary"
                    style={{ minHeight: 44, fontSize: 11 }}
                    onClick={() => setFormStep('select')}
                  >
                    Switch form
                  </button>
                  <span aria-live="polite" style={{ fontSize: 11, color: formAutosave === 'error' ? '#a75343' : '#39754c', fontWeight: 600 }}>
                    {formAutosave === 'saving' && 'Saving locally…'}
                    {formAutosave === 'saved' && 'Autosaved locally'}
                    {formAutosave === 'error' && 'Could not autosave locally'}
                  </span>
                </div>

                {formErrors._form && (
                  <div className="inline-alert alert-warn" role="alert" style={{ marginBottom: 12, fontSize: 12 }}>
                    {formErrors._form}
                  </div>
                )}

                <VoicePanel
                  formVersion={selectedVersion}
                  isOnline={canUseOnlineApi}
                  voiceStatus={voiceStatus}
                  currentAnswers={answers}
                  onApplySuggestion={handleApplyVoiceSuggestion}
                  onInvalidateVoice={handleInvalidateVoice}
                />

                <label className="field-label" htmlFor="capture-visit-date" style={{ fontSize: 12 }}>
                  Visit date *
                  <input
                    id="capture-visit-date"
                    type="date"
                    value={visitDate}
                    disabled={isOfflineLocked}
                    onChange={(e) => {
                      setVisitDate(e.target.value);
                      setFormErrors((prev) => ({ ...prev, visitDate: undefined }));
                      scheduleFormAutosave();
                    }}
                    onBlur={flushFormDraft}
                    style={{ minHeight: 44, fontSize: 14 }}
                  />
                  {formErrors.visitDate && (
                    <span className="error-note" role="alert" style={{ display: 'block', marginTop: 4, fontSize: 11 }}>
                      {formErrors.visitDate}
                    </span>
                  )}
                </label>

                {(selectedVersion.fields || []).map((field) => {
                  const val = answers[field.id];
                  const err = formErrors[`answers.${field.id}`];
                  const inputId = `field-${field.id}`;
                  const isVoiceFilled = voiceFilledIds.has(field.id);

                  return (
                    <div key={field.id} style={{ marginBottom: 16 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                        <label htmlFor={inputId} style={{ fontSize: 12, fontWeight: 700, color: '#203b35' }}>
                          {field.label}{field.required ? ' *' : ''}
                        </label>
                        <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          {field.type === 'number' && field.unit && (
                            <span className="tag tag-soft">{field.unit}</span>
                          )}
                          {isVoiceFilled && (
                            <span className="tag tag-private">Voice suggested</span>
                          )}
                        </span>
                      </div>

                      {field.helpText && (
                        <p className="muted" style={{ margin: '0 0 6px', fontSize: 11 }}>
                          {field.helpText}
                        </p>
                      )}

                      {field.type === 'text' && (
                        <input
                          id={inputId}
                          type="text"
                          className="text-input"
                          maxLength={MAX_TEXT_ANSWER_LEN}
                          value={val ?? ''}
                          disabled={isOfflineLocked}
                          onChange={(e) => handleUpdateAnswer(field.id, e.target.value)}
                          onBlur={flushFormDraft}
                          style={{ minHeight: 44, fontSize: 14, marginBottom: 2 }}
                        />
                      )}

                      {field.type === 'number' && (
                        <>
                          <input
                            id={inputId}
                            type="number"
                            className="text-input"
                            inputMode={field.integerOnly ? 'numeric' : 'decimal'}
                            step={field.integerOnly ? '1' : '0.01'}
                            value={val ?? ''}
                            disabled={isOfflineLocked}
                            onChange={(e) => handleUpdateAnswer(field.id, e.target.value)}
                            onBlur={flushFormDraft}
                            style={{ minHeight: 44, fontSize: 14, marginBottom: 2 }}
                          />
                          {field.integerOnly && (
                            <span className="form-hint" style={{ display: 'block', marginTop: 2 }}>
                              Enter a whole number
                            </span>
                          )}
                        </>
                      )}

                      {field.type === 'date' && (
                        <input
                          id={inputId}
                          type="date"
                          className="text-input"
                          value={val ?? ''}
                          disabled={isOfflineLocked}
                          onChange={(e) => handleUpdateAnswer(field.id, e.target.value)}
                          onBlur={flushFormDraft}
                          style={{ minHeight: 44, fontSize: 14, marginBottom: 2 }}
                        />
                      )}

                      {field.type === 'boolean' && (
                        <div
                          id={inputId}
                          role="group"
                          aria-label={field.label}
                          style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}
                        >
                          {[
                            { label: 'Yes', boolVal: true },
                            { label: 'No', boolVal: false },
                          ].map((opt) => {
                            const selected = val === opt.boolVal;
                            return (
                              <button
                                key={opt.label}
                                type="button"
                                aria-pressed={selected}
                                disabled={isOfflineLocked}
                                onClick={() => {
                                  const nextVal = selected && !field.required ? undefined : opt.boolVal;
                                  handleUpdateAnswer(field.id, nextVal);
                                }}
                                style={{
                                  minHeight: 44,
                                  borderRadius: 8,
                                  fontWeight: 700,
                                  fontSize: 13,
                                  border: selected ? '2px solid #25674f' : '1px solid #dce6de',
                                  background: selected ? '#e8f2ec' : '#fff',
                                  color: selected ? '#164d3d' : '#203b35',
                                }}
                              >
                                {selected ? `✓ ${opt.label}` : opt.label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {field.type === 'choice' && (
                        <div
                          id={inputId}
                          role="radiogroup"
                          aria-label={field.label}
                          style={{ display: 'grid', gap: 8 }}
                        >
                          {(field.options || []).map((opt) => {
                            const selected = val === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                disabled={isOfflineLocked}
                                onClick={() => {
                                  const nextVal = selected && !field.required ? undefined : opt.id;
                                  handleUpdateAnswer(field.id, nextVal);
                                }}
                                style={{
                                  minHeight: 44,
                                  padding: '10px 12px',
                                  borderRadius: 8,
                                  textAlign: 'left',
                                  fontWeight: selected ? 700 : 500,
                                  fontSize: 13,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  border: selected ? '2px solid #25674f' : '1px solid #dce6de',
                                  background: selected ? '#e8f2ec' : '#fff',
                                  color: selected ? '#164d3d' : '#203b35',
                                }}
                              >
                                <span>{opt.label}</span>
                                <span>{selected ? '●' : '○'}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {err && (
                        <span className="error-note" role="alert" style={{ display: 'block', marginTop: 4, fontSize: 11 }}>
                          {err}
                        </span>
                      )}
                    </div>
                  );
                })}

                <label className="field-label" htmlFor="capture-form-note" style={{ fontSize: 12 }}>
                  Optional notes ({formNote.length}/{MAX_NOTE_LEN})
                  <textarea
                    id="capture-form-note"
                    rows={4}
                    maxLength={MAX_NOTE_LEN}
                    value={formNote}
                    disabled={isOfflineLocked}
                    placeholder="Add context or follow-up details…"
                    onChange={(e) => {
                      setFormNote(e.target.value);
                      setFormErrors((prev) => ({ ...prev, note: undefined, _form: undefined }));
                      scheduleFormAutosave();
                    }}
                    onBlur={flushFormDraft}
                    style={{ minHeight: 88, fontSize: 13 }}
                  />
                  {formErrors.note && (
                    <span className="error-note" role="alert" style={{ display: 'block', marginTop: 4, fontSize: 11 }}>
                      {formErrors.note}
                    </span>
                  )}
                </label>

                <div className="field-form-actions" style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="field-button secondary"
                    style={{ minHeight: 44, fontSize: 12 }}
                    onClick={() => navigateTo(`${CAPTURE_BASE}/`)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="field-button primary"
                    style={{ minHeight: 44, fontSize: 13 }}
                    disabled={isOfflineLocked}
                  >
                    Review entry
                  </button>
                </div>
              </form>
            )}

            {formStep === 'review' && selectedVersion && (
              <section className="panel" aria-label="Review form entry" style={{ padding: 16 }}>
                <h2 style={{ marginBottom: 6 }}>Review before saving</h2>
                <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
                  Confirm these details. Once saved to your phone, this entry cannot be edited.
                </p>

                <div className="saved-work-card" style={{ background: '#f8faf7' }}>
                  <p style={{ margin: '0 0 6px', fontSize: 11, color: '#71817a' }}>Form</p>
                  <strong>{selectedVersion.title}</strong>
                  <p style={{ margin: '8px 0 0', fontSize: 11, color: '#71817a' }}>Visit date</p>
                  <strong>{visitDate}</strong>
                </div>

                <div style={{ display: 'grid', gap: 8, margin: '12px 0' }}>
                  {(selectedVersion.fields || []).map((field) => (
                    <div key={field.id} className="field-result-line">
                      <span>
                        <strong>{field.label}</strong>
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#203b35' }}>
                        {formatAnswerForReview(field, answers[field.id])}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="saved-work-card" style={{ background: '#f8faf7' }}>
                  <p style={{ margin: '0 0 4px', fontSize: 11, color: '#71817a' }}>Notes</p>
                  <p style={{ margin: 0, fontSize: 12, color: '#203b35', whiteSpace: 'pre-wrap' }}>
                    {formNote.trim() ? formNote.trim() : 'No note added'}
                  </p>
                </div>

                <div className="field-form-actions" style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="field-button secondary"
                    style={{ minHeight: 44, fontSize: 12 }}
                    disabled={savingOutbox}
                    onClick={() => setFormStep('edit')}
                  >
                    Back to edit
                  </button>
                  <button
                    type="button"
                    className="field-button primary"
                    style={{ minHeight: 44, fontSize: 13 }}
                    disabled={savingOutbox || isOfflineLocked}
                    onClick={handleConfirmForm}
                  >
                    {savingOutbox ? 'Saving…' : 'Confirm & save to phone'}
                  </button>
                </div>
              </section>
            )}

            {formStep === 'confirmed' && (
              <section className="panel" aria-label="Entry confirmed" style={{ padding: 18 }}>
                <span className="status-pill status-good" style={{ marginBottom: 10 }}>
                  <span className="status-dot" />
                  Saved on this phone
                </span>
                <h2>Entry saved to your outbox</h2>
                <p className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
                  {canUseOnlineApi && !showSignInToSync
                    ? 'Sending to the staff service when connection is ready.'
                    : 'This record is stored safely on this phone and will sync when you are online and signed in.'}
                </p>
                <div className="field-form-actions" style={{ marginTop: 14, justifyContent: 'flex-start' }}>
                  <button
                    type="button"
                    className="field-button primary"
                    style={{ minHeight: 44, fontSize: 12 }}
                    onClick={() => navigateTo(`${CAPTURE_BASE}/saved`)}
                  >
                    View saved work
                  </button>
                  <button
                    type="button"
                    className="field-button secondary"
                    style={{ minHeight: 44, fontSize: 12 }}
                    onClick={startFreshForm}
                  >
                    Fill another form
                  </button>
                </div>
              </section>
            )}
          </section>
        )}

        {/* NOTE SUB-VIEW */}
        {view === 'note' && (
          <section aria-label="Take a note">
            <div className="field-greeting">
              <div>
                <p className="eyebrow">PRIVATE FIELD NOTE</p>
                <h1>Take a note</h1>
              </div>
            </div>

            {noteStep === 'edit' && (
              <form className="field-form" onSubmit={handleReviewNote} noValidate>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <span className="muted" style={{ fontSize: 11 }}>Private follow-up reminder</span>
                  <span aria-live="polite" style={{ fontSize: 11, color: noteAutosave === 'error' ? '#a75343' : '#39754c', fontWeight: 600 }}>
                    {noteAutosave === 'saving' && 'Saving locally…'}
                    {noteAutosave === 'saved' && 'Autosaved locally'}
                    {noteAutosave === 'error' && 'Could not autosave locally'}
                  </span>
                </div>

                <label className="field-label" htmlFor="capture-note-date" style={{ fontSize: 12 }}>
                  Visit date *
                  <input
                    id="capture-note-date"
                    type="date"
                    value={noteVisitDate}
                    disabled={isOfflineLocked}
                    onChange={(e) => {
                      setNoteVisitDate(e.target.value);
                      setNoteErrors((prev) => ({ ...prev, visitDate: undefined }));
                      scheduleNoteAutosave();
                    }}
                    onBlur={flushNoteDraft}
                    style={{ minHeight: 44, fontSize: 14 }}
                  />
                  {noteErrors.visitDate && (
                    <span className="error-note" role="alert" style={{ display: 'block', marginTop: 4, fontSize: 11 }}>
                      {noteErrors.visitDate}
                    </span>
                  )}
                </label>

                <label className="field-label" htmlFor="capture-note-body" style={{ fontSize: 12 }}>
                  Field note * ({noteText.length}/{MAX_NOTE_LEN})
                  <textarea
                    id="capture-note-body"
                    rows={6}
                    maxLength={MAX_NOTE_LEN}
                    value={noteText}
                    disabled={isOfflineLocked}
                    placeholder="Write what happened or what needs follow-up…"
                    onChange={(e) => {
                      setNoteText(e.target.value);
                      setNoteErrors((prev) => ({ ...prev, note: undefined }));
                      scheduleNoteAutosave();
                    }}
                    onBlur={flushNoteDraft}
                    style={{ minHeight: 120, fontSize: 13 }}
                  />
                  {noteErrors.note && (
                    <span className="error-note" role="alert" style={{ display: 'block', marginTop: 4, fontSize: 11 }}>
                      {noteErrors.note}
                    </span>
                  )}
                </label>

                <div className="field-form-actions" style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="field-button secondary"
                    style={{ minHeight: 44, fontSize: 12 }}
                    onClick={() => navigateTo(`${CAPTURE_BASE}/`)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="field-button primary"
                    style={{ minHeight: 44, fontSize: 13 }}
                    disabled={isOfflineLocked}
                  >
                    Review note
                  </button>
                </div>
              </form>
            )}

            {noteStep === 'review' && (
              <section className="panel" aria-label="Review field note" style={{ padding: 16 }}>
                <h2 style={{ marginBottom: 6 }}>Review note</h2>
                <div className="saved-work-card" style={{ background: '#f8faf7', marginTop: 10 }}>
                  <p style={{ margin: '0 0 4px', fontSize: 11, color: '#71817a' }}>Visit date</p>
                  <strong>{noteVisitDate}</strong>
                  <p style={{ margin: '10px 0 4px', fontSize: 11, color: '#71817a' }}>Note</p>
                  <p style={{ margin: 0, fontSize: 13, color: '#203b35', whiteSpace: 'pre-wrap' }}>
                    {noteText.trim()}
                  </p>
                </div>
                <div className="field-form-actions" style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="field-button secondary"
                    style={{ minHeight: 44, fontSize: 12 }}
                    disabled={savingOutbox}
                    onClick={() => setNoteStep('edit')}
                  >
                    Back to edit
                  </button>
                  <button
                    type="button"
                    className="field-button primary"
                    style={{ minHeight: 44, fontSize: 13 }}
                    disabled={savingOutbox || isOfflineLocked}
                    onClick={handleConfirmNote}
                  >
                    {savingOutbox ? 'Saving…' : 'Confirm & save to phone'}
                  </button>
                </div>
              </section>
            )}

            {noteStep === 'confirmed' && (
              <section className="panel" aria-label="Note confirmed" style={{ padding: 18 }}>
                <span className="status-pill status-good" style={{ marginBottom: 10 }}>
                  <span className="status-dot" />
                  Saved on this phone
                </span>
                <h2>Note saved to your outbox</h2>
                <p className="muted" style={{ fontSize: 12 }}>
                  Your note stays privately on this device until synced.
                </p>
                <div className="field-form-actions" style={{ marginTop: 14, justifyContent: 'flex-start' }}>
                  <button
                    type="button"
                    className="field-button primary"
                    style={{ minHeight: 44, fontSize: 12 }}
                    onClick={() => navigateTo(`${CAPTURE_BASE}/saved`)}
                  >
                    View saved work
                  </button>
                  <button
                    type="button"
                    className="field-button secondary"
                    style={{ minHeight: 44, fontSize: 12 }}
                    onClick={startFreshNote}
                  >
                    Take another note
                  </button>
                </div>
              </section>
            )}
          </section>
        )}

        {/* SAVED WORK SUB-VIEW */}
        {view === 'saved' && (
          <section aria-label="Saved work">
            <div className="field-greeting" style={{ alignItems: 'center' }}>
              <div>
                <p className="eyebrow">DEVICE OUTBOX &amp; RECEIPTS</p>
                <h1>Saved work</h1>
              </div>
              <button
                type="button"
                className="field-button primary"
                style={{ minHeight: 44, fontSize: 12 }}
                disabled={!canUseOnlineApi || showSignInToSync || syncingNow || grouped.queued.length === 0}
                onClick={runSync}
              >
                {syncingNow ? 'Syncing…' : 'Sync now'}
              </button>
            </div>

            <div className="filter-tabs" role="tablist" aria-label="Filter saved records" style={{ marginBottom: 14 }}>
              {[
                ['all', 'All', records.length],
                ['draft', 'Draft', grouped.drafts.length],
                ['queued', 'Saved on this phone', grouped.queued.length],
                ['attention', 'Needs attention', grouped.attention.length],
                ['synced', 'Synced', grouped.synced.length],
              ].map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={savedFilter === key}
                  className={savedFilter === key ? 'selected' : ''}
                  style={{ minHeight: 44 }}
                  onClick={() => setSavedFilter(key)}
                >
                  {label}
                  <span className="tab-count">{count}</span>
                </button>
              ))}
            </div>

            {records.length === 0 && (
              <div className="field-empty">
                <span>✓</span>
                <strong>No saved work on this device yet</strong>
                <p>Start a form or note from Capture home.</p>
              </div>
            )}

            {(savedFilter === 'all' || savedFilter === 'draft') && grouped.drafts.length > 0 && (
              <section style={{ marginBottom: 18 }}>
                <div className="field-section-title">
                  <h2>Draft</h2>
                  <span className="field-count">{grouped.drafts.length}</span>
                </div>
                {grouped.drafts.map((rec) => (
                  <article key={rec.localId} className="saved-work-card">
                    <div className="saved-card-top">
                      <span className="mini-kind">{rec.kind === 'note' ? 'NOTE' : 'FORM'}</span>
                      <span className="status-pill status-neutral">
                        <span className="status-dot" />
                        Draft
                      </span>
                    </div>
                    <strong>{rec.templateTitle || (rec.kind === 'note' ? 'Field note' : 'Field form')}</strong>
                    <p>Visit date: {rec.visitDate || 'Not set'}</p>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                      <button
                        type="button"
                        className="field-button primary"
                        style={{ minHeight: 44, fontSize: 12 }}
                        disabled={isOfflineLocked}
                        onClick={() => resumeDraft(rec)}
                      >
                        Resume editing
                      </button>
                      <button
                        type="button"
                        className="button button-danger-quiet"
                        style={{ minHeight: 44, fontSize: 12 }}
                        onClick={() => handleDiscardRecord(rec.localId)}
                      >
                        Discard
                      </button>
                    </div>
                  </article>
                ))}
              </section>
            )}

            {(savedFilter === 'all' || savedFilter === 'queued') && grouped.queued.length > 0 && (
              <section style={{ marginBottom: 18 }}>
                <div className="field-section-title">
                  <h2>Saved on this phone</h2>
                  <span className="field-count">{grouped.queued.length}</span>
                </div>
                {grouped.queued.map((rec) => (
                  <article key={rec.localId} className="saved-work-card">
                    <div className="saved-card-top">
                      <span className="mini-kind">{rec.kind === 'note' ? 'NOTE' : 'FORM'}</span>
                      <span className="status-pill status-waiting">
                        <span className="status-dot" />
                        {showSignInToSync
                          ? 'Sign in to sync'
                          : rec.syncStatus === 'syncing'
                            ? 'Syncing…'
                            : 'Saved on this phone'}
                      </span>
                    </div>
                    <strong>{rec.templateTitle || (rec.kind === 'note' ? 'Field note' : 'Field form')}</strong>
                    <p>
                      Visit date: {rec.visitDate || '—'} · Confirmed {formatShortTimestamp(rec.frozenAt)}
                    </p>
                    {rec.lastError && !showSignInToSync && (
                      <p style={{ marginTop: 6, fontSize: 11, color: '#967020' }}>{rec.lastError}</p>
                    )}
                  </article>
                ))}
              </section>
            )}

            {(savedFilter === 'all' || savedFilter === 'attention') && grouped.attention.length > 0 && (
              <section style={{ marginBottom: 18 }}>
                <div className="field-section-title">
                  <h2>Needs attention</h2>
                  <span className="field-count">{grouped.attention.length}</span>
                </div>
                {grouped.attention.map((rec) => (
                  <article key={rec.localId} className="saved-work-card">
                    <div className="saved-card-top">
                      <span className="mini-kind">{rec.kind === 'note' ? 'NOTE' : 'FORM'}</span>
                      <span className="status-pill status-bad">
                        <span className="status-dot" />
                        Needs attention
                      </span>
                    </div>
                    <strong>{rec.templateTitle || (rec.kind === 'note' ? 'Field note' : 'Field form')}</strong>
                    <p>Visit date: {rec.visitDate || '—'}</p>
                    <p className="error-note" role="alert" style={{ marginTop: 6, fontSize: 11 }}>
                      {rec.lastError || 'Server rejected this submission.'}
                    </p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                      <button
                        type="button"
                        className="field-button primary"
                        style={{ minHeight: 44, fontSize: 12 }}
                        disabled={isOfflineLocked}
                        onClick={() => handleCloneCorrected(rec.localId)}
                      >
                        Create corrected draft
                      </button>
                      <button
                        type="button"
                        className="button button-danger-quiet"
                        style={{ minHeight: 44, fontSize: 12 }}
                        onClick={() => handleDiscardRecord(rec.localId)}
                      >
                        Discard
                      </button>
                    </div>
                  </article>
                ))}
              </section>
            )}

            {(savedFilter === 'all' || savedFilter === 'synced') && grouped.synced.length > 0 && (
              <section style={{ marginBottom: 18 }}>
                <div className="field-section-title">
                  <h2>Synced</h2>
                  <span className="field-count">{grouped.synced.length}</span>
                </div>
                {grouped.synced.map((rec) => (
                  <article key={rec.localId} className="saved-work-card">
                    <div className="saved-card-top">
                      <span className="mini-kind">{rec.kind === 'note' ? 'NOTE' : 'FORM'}</span>
                      <span className="status-pill status-good">
                        <span className="status-dot" />
                        {rec.serverStatus || 'Synced'}
                      </span>
                    </div>
                    <strong>{rec.templateTitle || (rec.kind === 'note' ? 'Field note' : 'Field form')}</strong>
                    <p>
                      Visit date: {rec.visitDate || '—'} · Synced {formatShortTimestamp(rec.syncedAt || rec.receivedAt)}
                    </p>
                  </article>
                ))}
              </section>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
