// IS 403: Separate browser IndexedDB for private capture drafts; partition by authenticated staff identity and store no credentials.
import { newUuid } from './validation.js';

export const CAPTURE_DB_NAME = 'srnc-capture-v1';
export const CAPTURE_DB_VERSION = 1;
export const OFFLINE_WINDOW_MS = 72 * 3600 * 1000;
export const CLOCK_SKEW_GRACE_MS = 60 * 1000;

const STORES = Object.freeze({
  ENROLLMENT: 'enrollment',
  META: 'meta',
  CATALOG: 'catalog',
  RECORDS: 'records',
});

const UNSYNCED_STATUSES = new Set(['draft', 'waiting', 'syncing', 'needs_attention']);

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
  });
}

function clonePlain(value) {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

export function openCaptureDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available on this device.'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(CAPTURE_DB_NAME, CAPTURE_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.ENROLLMENT)) {
        db.createObjectStore(STORES.ENROLLMENT, { keyPath: 'staffId' });
      }
      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.CATALOG)) {
        db.createObjectStore(STORES.CATALOG, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.RECORDS)) {
        const records = db.createObjectStore(STORES.RECORDS, { keyPath: 'localId' });
        records.createIndex('staffId', 'staffId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local capture database.'));
  });
}

async function withDb(storeNames, mode, fn) {
  const db = await openCaptureDb();
  try {
    const tx = db.transaction(storeNames, mode);
    const stores = {};
    for (const name of storeNames) {
      stores[name] = tx.objectStore(name);
    }
    const result = await fn(stores, tx);
    await txDone(tx);
    return result;
  } finally {
    db.close();
  }
}

/**
 * Records a verified online authentication for staffId, unlocking only that account's
 * enrollment while leaving all other accounts' records untouched on disk.
 */
export async function recordOnlineAuth(staffId, name = '', email = '') {
  // Record only server-verified identity; this is distinct from device enrollment and never creates a session.
  if (!staffId) throw new Error('staffId is required to record online authentication.');
  const now = Date.now();
  return withDb([STORES.ENROLLMENT, STORES.META], 'readwrite', async ({ enrollment, meta }) => {
    const existing = await reqToPromise(enrollment.get(staffId));
    const nextEnrollment = {
      staffId,
      name: name || existing?.name || '',
      email: email || existing?.email || '',
      enrolledAt: existing?.enrolledAt || now,
      lastVerifiedAt: now,
      maxTimestampSeen: Math.max(existing?.maxTimestampSeen || 0, now),
      offlineReady: Boolean(existing?.offlineReady),
      locked: false,
      lockReason: null,
      lockedAt: null,
    };
    enrollment.put(nextEnrollment);
    meta.put({ key: 'lastOwner', staffId, updatedAt: now });
    try { window.localStorage?.setItem('srnc_capture_enrolled', '1'); } catch {}
    return nextEnrollment;
  });
}

/**
 * Evaluates offline enrollment state for target staffId (or lastOwner if omitted).
 * Detects locked accounts, backwards device clock, and 72-hour window expiration,
 * and advances maxTimestampSeen on valid access.
 */
export async function getOfflineEnrollmentState(staffId = null) {
  if (typeof indexedDB === 'undefined') {
    return {
      valid: false,
      enrolled: false,
      offlineReady: false,
      locked: false,
      staffId: staffId || null,
      reason: 'IndexedDB is not available on this device.',
    };
  }
  if (typeof indexedDB.databases === 'function') {
    const dbs = await indexedDB.databases();
    if (!dbs.some((db) => db.name === CAPTURE_DB_NAME)) {
      return {
        valid: false,
        enrolled: false,
        offlineReady: false,
        locked: false,
        staffId: staffId || null,
        reason: 'No offline account is enrolled on this device.',
      };
    }
  }
  const now = Date.now();
  return withDb([STORES.META, STORES.ENROLLMENT], 'readwrite', async ({ meta, enrollment }) => {
    let targetStaffId = staffId;
    if (!targetStaffId) {
      const lastOwner = await reqToPromise(meta.get('lastOwner'));
      targetStaffId = lastOwner?.staffId || null;
    }
    if (!targetStaffId) {
      return {
        valid: false,
        enrolled: false,
        offlineReady: false,
        locked: false,
        staffId: null,
        reason: 'No offline account is enrolled on this device.',
      };
    }

    const rec = await reqToPromise(enrollment.get(targetStaffId));
    if (!rec) {
      return {
        valid: false,
        enrolled: false,
        offlineReady: false,
        locked: false,
        staffId: targetStaffId,
        reason: 'Sign in online and prepare this phone for offline visits first.',
      };
    }

    if (rec.locked) {
      return {
        valid: false,
        enrolled: true,
        offlineReady: Boolean(rec.offlineReady),
        locked: true,
        staffId: targetStaffId,
        name: rec.name || '',
        email: rec.email || '',
        reason: rec.lockReason || 'Account locked on this device. Sign in to sync.',
      };
    }

    if (now + CLOCK_SKEW_GRACE_MS < (rec.maxTimestampSeen || 0)) {
      return {
        valid: false,
        enrolled: true,
        offlineReady: Boolean(rec.offlineReady),
        locked: false,
        clockBackwards: true,
        staffId: targetStaffId,
        name: rec.name || '',
        email: rec.email || '',
        reason: 'Device clock moved backwards. Connect and sign in to verify the time.',
      };
    }

    if (!rec.lastVerifiedAt || now - rec.lastVerifiedAt > OFFLINE_WINDOW_MS) {
      return {
        valid: false,
        enrolled: true,
        offlineReady: Boolean(rec.offlineReady),
        locked: false,
        expired: true,
        staffId: targetStaffId,
        name: rec.name || '',
        email: rec.email || '',
        reason: '72-hour offline window expired. Connect and sign in to continue.',
      };
    }

    const updatedMaxTs = Math.max(rec.maxTimestampSeen || 0, now);
    if (updatedMaxTs !== rec.maxTimestampSeen) {
      enrollment.put({ ...rec, maxTimestampSeen: updatedMaxTs });
    }

    if (!rec.offlineReady) {
      return {
        valid: false,
        enrolled: true,
        offlineReady: false,
        locked: false,
        staffId: targetStaffId,
        name: rec.name || '',
        email: rec.email || '',
        enrolledAt: rec.enrolledAt,
        lastVerifiedAt: rec.lastVerifiedAt,
        maxTimestampSeen: updatedMaxTs,
        reason: 'Prepare this phone for offline visits while online first.',
      };
    }

    return {
      valid: true,
      enrolled: true,
      offlineReady: true,
      locked: false,
      staffId: targetStaffId,
      name: rec.name || '',
      email: rec.email || '',
      enrolledAt: rec.enrolledAt,
      lastVerifiedAt: rec.lastVerifiedAt,
      maxTimestampSeen: updatedMaxTs,
      reason: null,
    };
  });
}

/**
 * Locks a staff account's offline enrollment on explicit 401/403 denial without
 * deleting its queued drafts or unsynced records.
 */
export async function lockEnrollment(staffId, reason = 'Sign in to sync') {
  if (!staffId) return null;
  return withDb([STORES.ENROLLMENT], 'readwrite', async ({ enrollment }) => {
    const existing = await reqToPromise(enrollment.get(staffId));
    const next = {
      staffId,
      name: existing?.name || '',
      email: existing?.email || '',
      enrolledAt: existing?.enrolledAt || null,
      lastVerifiedAt: existing?.lastVerifiedAt || 0,
      maxTimestampSeen: existing?.maxTimestampSeen || 0,
      offlineReady: Boolean(existing?.offlineReady),
      locked: true,
      lockReason: reason || 'Sign in to sync',
      lockedAt: Date.now(),
    };
    enrollment.put(next);
    return next;
  });
}

/**
 * Prepares the device for offline capture:
 * 1) Requests navigator.storage.persist() without failing if unsupported.
 * 2) Runs an IndexedDB write/read probe.
 * 3) Runs swCheckFn() to verify the field shell & capture assets are cached.
 * 4) Saves active catalog items keyed by `${staffId}::${versionId}` while preserving
 *    any historical definitions still referenced by unsynced records for staffId.
 * Updates enrollment.offlineReady = true ONLY if all checks succeed.
 */
export async function prepareForOffline(staffId, catalogItems = [], swCheckFn) {
  if (!staffId) {
    return {
      ok: false,
      persistentGranted: false,
      checks: {
        idb: { ok: false, error: 'Staff account is required.' },
        sw: { ok: false, error: 'Staff account is required.' },
        catalog: { ok: false, error: 'Staff account is required.' },
      },
      error: 'Sign in with a staff account before preparing offline storage.',
    };
  }

  let persistentGranted = false;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      persistentGranted = Boolean(await navigator.storage.persist());
    }
  } catch {
    persistentGranted = false;
  }

  const checks = {
    idb: { ok: false, error: null },
    sw: { ok: false, error: null },
    catalog: { ok: false, count: 0, error: null },
  };

  // Step 2: IndexedDB write/read probe
  try {
    const probeKey = `probe::${staffId}`;
    const probeStamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const readBack = await withDb([STORES.META], 'readwrite', async ({ meta }) => {
      meta.put({ key: probeKey, stamp: probeStamp });
      const loaded = await reqToPromise(meta.get(probeKey));
      meta.delete(probeKey);
      return loaded;
    });
    if (!readBack || readBack.stamp !== probeStamp) {
      throw new Error('Local database probe readback did not match.');
    }
    checks.idb = { ok: true, error: null };
  } catch (error) {
    checks.idb = { ok: false, error: error?.message || 'Storage unavailable on this device.' };
  }

  // Step 3: Service worker shell & asset check
  try {
    if (typeof swCheckFn !== 'function') {
      throw new Error('Service worker cache check is unavailable.');
    }
    const swResult = await swCheckFn();
    const swOk = typeof swResult === 'boolean' ? swResult : Boolean(swResult?.ok);
    if (!swOk) {
      throw new Error((typeof swResult === 'object' && swResult?.error) || 'Field shell is not cached for offline use.');
    }
    checks.sw = { ok: true, detail: swResult?.detail || 'Field shell cached.', error: null };
  } catch (error) {
    checks.sw = { ok: false, error: error?.message || 'Offline app shell could not be verified.' };
  }

  // Step 4: Save catalog items while preserving definitions referenced by existing records
  if (checks.idb.ok) {
    try {
      const items = Array.isArray(catalogItems) ? catalogItems : [];
      const now = Date.now();
      await withDb([STORES.CATALOG, STORES.RECORDS, STORES.ENROLLMENT], 'readwrite', async ({ catalog, records, enrollment }) => {
        const staffRecords = await reqToPromise(records.index('staffId').getAll(staffId));
        const referencedVersionIds = new Set();
        for (const rec of staffRecords) {
          if (UNSYNCED_STATUSES.has(rec.syncStatus) && rec.templateVersionId) {
            referencedVersionIds.add(rec.templateVersionId);
          }
        }

        const incomingByVersionId = new Map();
        for (const item of items) {
          const versionId = item?.versionId || item?.id;
          if (!versionId) continue;
          incomingByVersionId.set(versionId, item);
        }

        const existingAll = await reqToPromise(catalog.getAll());
        for (const entry of existingAll) {
          if (entry.staffId !== staffId) continue;
          if (incomingByVersionId.has(entry.versionId)) continue;
          if (referencedVersionIds.has(entry.versionId)) {
            catalog.put({ ...entry, inActiveCatalog: false });
          } else {
            catalog.delete(entry.key);
          }
        }

        for (const [versionId, item] of incomingByVersionId.entries()) {
          catalog.put({
            ...clonePlain(item),
            key: `${staffId}::${versionId}`,
            staffId,
            versionId,
            inActiveCatalog: true,
            cachedAt: now,
          });
        }

        const existingEnrollment = await reqToPromise(enrollment.get(staffId));
        const allOk = checks.idb.ok && checks.sw.ok;
        if (existingEnrollment || allOk) {
          enrollment.put({
            staffId,
            name: existingEnrollment?.name || '',
            email: existingEnrollment?.email || '',
            enrolledAt: existingEnrollment?.enrolledAt || now,
            lastVerifiedAt: existingEnrollment?.lastVerifiedAt || now,
            maxTimestampSeen: Math.max(existingEnrollment?.maxTimestampSeen || 0, now),
            locked: Boolean(existingEnrollment?.locked),
            lockReason: existingEnrollment?.lockReason || null,
            lockedAt: existingEnrollment?.lockedAt || null,
            offlineReady: allOk ? true : Boolean(existingEnrollment?.offlineReady),
          });
          if (allOk) {
            try { window.localStorage?.setItem('srnc_capture_enrolled', '1'); } catch {}
          }
        }
      });
      checks.catalog = { ok: true, count: (Array.isArray(catalogItems) ? catalogItems.length : 0), error: null };
    } catch (error) {
      checks.catalog = { ok: false, count: 0, error: error?.message || 'Could not cache published forms.' };
    }
  } else {
    checks.catalog = { ok: false, count: 0, error: 'Skipped because local storage probe failed.' };
  }

  const ok = checks.idb.ok && checks.sw.ok && checks.catalog.ok;
  const firstError = [checks.idb.error, checks.sw.error, checks.catalog.error].find(Boolean) || null;
  return { ok, persistentGranted, checks, error: firstError };
}

export async function getCachedCatalog(staffId) {
  if (!staffId) return [];
  return withDb([STORES.CATALOG], 'readonly', async ({ catalog }) => {
    const all = await reqToPromise(catalog.getAll());
    return all
      .filter((entry) => entry.staffId === staffId && entry.inActiveCatalog !== false)
      .sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
  });
}

export async function getCachedFormVersion(staffId, versionId) {
  if (!staffId || !versionId) return null;
  return withDb([STORES.CATALOG], 'readonly', async ({ catalog }) => {
    const entry = await reqToPromise(catalog.get(`${staffId}::${versionId}`));
    return entry || null;
  });
}

export async function listRecords(staffId) {
  if (!staffId) return [];
  return withDb([STORES.RECORDS], 'readonly', async ({ records }) => {
    const list = await reqToPromise(records.index('staffId').getAll(staffId));
    return list.sort((a, b) => {
      const ta = String(a.updatedAt || a.createdAt || '');
      const tb = String(b.updatedAt || b.createdAt || '');
      return tb.localeCompare(ta);
    });
  });
}

export async function countUnsynced(staffId) {
  if (!staffId) return 0;
  return withDb([STORES.RECORDS], 'readonly', async ({ records }) => {
    const list = await reqToPromise(records.index('staffId').getAll(staffId));
    return list.filter((rec) => UNSYNCED_STATUSES.has(rec.syncStatus)).length;
  });
}

export async function saveDraftRecord(staffId, draftObj) {
  if (!staffId) throw new Error('staffId is required to save a draft.');
  const nowIso = new Date().toISOString();
  const localId = draftObj?.localId || newUuid();

  return withDb([STORES.RECORDS], 'readwrite', async ({ records }) => {
    const existing = await reqToPromise(records.get(localId));
    if (existing) {
      if (existing.staffId !== staffId) {
        throw new Error('Cannot overwrite another staff member’s draft.');
      }
      if (existing.syncStatus !== 'draft') {
        throw new Error('Queued or synced records are read-only and cannot be edited.');
      }
    }

    const record = {
      localId,
      clientSubmissionId: existing?.clientSubmissionId || draftObj?.clientSubmissionId || newUuid(),
      staffId,
      kind: draftObj?.kind === 'note' ? 'note' : 'form',
      templateId: draftObj?.kind === 'note' ? null : (draftObj?.templateId ?? existing?.templateId ?? null),
      templateVersionId: draftObj?.kind === 'note' ? null : (draftObj?.templateVersionId ?? existing?.templateVersionId ?? null),
      templateTitle: draftObj?.kind === 'note' ? 'Field note' : (draftObj?.templateTitle ?? existing?.templateTitle ?? 'Field form'),
      visitDate: draftObj?.visitDate ?? existing?.visitDate ?? '',
      answers: draftObj?.kind === 'note' ? {} : clonePlain(draftObj?.answers ?? existing?.answers ?? {}),
      note: typeof draftObj?.note === 'string' ? draftObj.note : (existing?.note ?? ''),
      syncStatus: 'draft',
      correctedFromLocalId: existing?.correctedFromLocalId ?? draftObj?.correctedFromLocalId ?? null,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      frozenAt: null,
      syncedAt: null,
      attempts: 0,
      lastError: null,
      leaseUntil: null,
    };
    records.put(record);
    return record;
  });
}

export async function freezeDraftToOutbox(staffId, localId) {
  if (!staffId || !localId) throw new Error('staffId and localId are required.');
  const nowIso = new Date().toISOString();
  return withDb([STORES.RECORDS], 'readwrite', async ({ records }) => {
    const rec = await reqToPromise(records.get(localId));
    if (!rec || rec.staffId !== staffId) {
      throw new Error('Draft record could not be found.');
    }
    if (rec.syncStatus !== 'draft') {
      throw new Error('Only drafts can be confirmed into the outbox.');
    }
    const frozen = {
      ...rec,
      syncStatus: 'waiting',
      frozenAt: nowIso,
      updatedAt: nowIso,
      attempts: 0,
      lastError: null,
      leaseUntil: null,
    };
    records.put(frozen);
    return frozen;
  });
}

export async function claimNextOutboxItem(staffId, leaseMs = 30000) {
  if (!staffId) return null;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  return withDb([STORES.RECORDS], 'readwrite', async ({ records }) => {
    const all = await reqToPromise(records.index('staffId').getAll(staffId));
    const eligible = all
      .filter((rec) => {
        if (rec.syncStatus === 'waiting') {
          return !rec.leaseUntil || rec.leaseUntil < now;
        }
        if (rec.syncStatus === 'syncing') {
          return Boolean(rec.leaseUntil && rec.leaseUntil < now);
        }
        return false;
      })
      .sort((a, b) => {
        const fa = String(a.frozenAt || a.createdAt || '');
        const fb = String(b.frozenAt || b.createdAt || '');
        return fa.localeCompare(fb);
      });

    if (eligible.length === 0) return null;
    const next = {
      ...eligible[0],
      syncStatus: 'syncing',
      leaseUntil: now + leaseMs,
      updatedAt: nowIso,
    };
    records.put(next);
    return next;
  });
}

export async function markSyncedReceipt(staffId, localId, serverItem) {
  if (!staffId || !localId) throw new Error('staffId and localId are required.');
  const nowIso = new Date().toISOString();
  return withDb([STORES.RECORDS], 'readwrite', async ({ records }) => {
    const rec = await reqToPromise(records.get(localId));
    if (!rec || rec.staffId !== staffId) {
      throw new Error('Queued record could not be found.');
    }
    const receipt = { ...rec };
    delete receipt.answers;
    delete receipt.note;
    receipt.syncStatus = 'synced';
    receipt.serverRecordId = serverItem?.id || null;
    receipt.serverStatus = serverItem?.status || 'pending';
    receipt.receivedAt = serverItem?.receivedAt || nowIso;
    receipt.syncedAt = nowIso;
    receipt.updatedAt = nowIso;
    receipt.leaseUntil = null;
    receipt.lastError = null;
    records.put(receipt);
    return receipt;
  });
}

export async function markNeedsAttention(staffId, localId, reason) {
  if (!staffId || !localId) throw new Error('staffId and localId are required.');
  const nowIso = new Date().toISOString();
  return withDb([STORES.RECORDS], 'readwrite', async ({ records }) => {
    const rec = await reqToPromise(records.get(localId));
    if (!rec || rec.staffId !== staffId) {
      throw new Error('Queued record could not be found.');
    }
    const updated = {
      ...rec,
      syncStatus: 'needs_attention',
      lastError: reason || 'Server rejected this submission.',
      leaseUntil: null,
      updatedAt: nowIso,
    };
    records.put(updated);
    return updated;
  });
}

export async function markTransientFailure(staffId, localId, reason) {
  if (!staffId || !localId) throw new Error('staffId and localId are required.');
  const nowIso = new Date().toISOString();
  return withDb([STORES.RECORDS], 'readwrite', async ({ records }) => {
    const rec = await reqToPromise(records.get(localId));
    if (!rec || rec.staffId !== staffId) {
      throw new Error('Queued record could not be found.');
    }
    const updated = {
      ...rec,
      syncStatus: 'waiting',
      attempts: (rec.attempts || 0) + 1,
      lastError: reason || 'Temporary error while syncing.',
      leaseUntil: null,
      updatedAt: nowIso,
    };
    records.put(updated);
    return updated;
  });
}

export async function cloneCorrectedDraft(staffId, failedLocalId) {
  if (!staffId || !failedLocalId) throw new Error('staffId and failedLocalId are required.');
  const nowIso = new Date().toISOString();
  return withDb([STORES.RECORDS], 'readwrite', async ({ records }) => {
    const failed = await reqToPromise(records.get(failedLocalId));
    if (!failed || failed.staffId !== staffId) {
      throw new Error('Failed record could not be found.');
    }
    const draft = {
      localId: newUuid(),
      clientSubmissionId: newUuid(),
      staffId,
      kind: failed.kind === 'note' ? 'note' : 'form',
      templateId: failed.kind === 'note' ? null : (failed.templateId ?? null),
      templateVersionId: failed.kind === 'note' ? null : (failed.templateVersionId ?? null),
      templateTitle: failed.kind === 'note' ? 'Field note' : (failed.templateTitle ?? 'Field form'),
      visitDate: failed.visitDate || '',
      answers: failed.kind === 'note' ? {} : clonePlain(failed.answers || {}),
      note: failed.note || '',
      syncStatus: 'draft',
      correctedFromLocalId: failedLocalId,
      createdAt: nowIso,
      updatedAt: nowIso,
      frozenAt: null,
      syncedAt: null,
      attempts: 0,
      lastError: null,
      leaseUntil: null,
    };
    records.put(draft);
    return draft;
  });
}

export async function discardRecord(staffId, localId) {
  if (!staffId || !localId) return false;
  return withDb([STORES.RECORDS], 'readwrite', async ({ records }) => {
    const rec = await reqToPromise(records.get(localId));
    if (!rec || rec.staffId !== staffId) return false;
    records.delete(localId);
    return true;
  });
}
