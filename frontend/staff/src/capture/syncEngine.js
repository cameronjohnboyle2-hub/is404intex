// IS 403: Capture sync module drains a private FIFO outbox with atomic leases and server idempotency for exactly-once retry.
import { captureApi } from './api.js';
import {
  claimNextOutboxItem,
  lockEnrollment,
  markNeedsAttention,
  markSyncedReceipt,
  markTransientFailure,
} from './idb.js';

export const RETRY_BACKOFF_MS = Object.freeze([2000, 5000, 15000, 30000, 60000]);

const activeDrains = new Map();
const retryTimers = new Map();

export function clearSyncRetry(staffId = null) {
  if (staffId) {
    const timer = retryTimers.get(staffId);
    if (timer) {
      clearTimeout(timer);
      retryTimers.delete(staffId);
    }
    return;
  }
  for (const timer of retryTimers.values()) {
    clearTimeout(timer);
  }
  retryTimers.clear();
}

function isPageVisible() {
  if (typeof document === 'undefined') return true;
  return document.visibilityState !== 'hidden';
}

function isNonRetryableValidationOrConflict(error) {
  const status = error?.status;
  const code = error?.details?.code;
  return (
    status === 400
    || status === 409
    || status === 413
    || status === 422
    || code === 'SUBMISSION_CONFLICT'
  );
}

function computeRetryDelayMs(attempts, retryAfterSeconds) {
  const idx = Math.min(Math.max(0, (attempts || 1) - 1), RETRY_BACKOFF_MS.length - 1);
  let delayMs = RETRY_BACKOFF_MS[idx];
  const retryAfter = Number(retryAfterSeconds || 0);
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    const cappedServerDelay = Math.min(retryAfter * 1000, 60000);
    delayMs = Math.min(Math.max(delayMs, cappedServerDelay), 60000);
  }
  return delayMs;
}

function scheduleRetry(staffId, delayMs, { onUpdate, onAuthStopped }) {
  clearSyncRetry(staffId);
  if (!isPageVisible()) return;
  const timer = setTimeout(() => {
    retryTimers.delete(staffId);
    if (!isPageVisible()) return;
    drainOutbox({ staffId, onUpdate, onAuthStopped }).catch(() => {});
  }, delayMs);
  retryTimers.set(staffId, timer);
}

/**
 * Drains queued outbox items for staffId one at a time in FIFO order.
 * Stops immediately on 401/403 (locking local enrollment without deleting queued data),
 * marks 400/409 validation or conflict errors as needs_attention, and retries
 * transient errors with capped backoff while the document is visible.
 */
export function drainOutbox({ staffId, onUpdate, onAuthStopped } = {}) {
  if (!staffId) {
    return Promise.resolve({ stoppedForAuth: false, syncedCount: 0, needsAttentionCount: 0 });
  }
  if (activeDrains.has(staffId)) {
    return activeDrains.get(staffId);
  }

  clearSyncRetry(staffId);

  const run = (async () => {
    let syncedCount = 0;
    let needsAttentionCount = 0;

    while (true) {
      const item = await claimNextOutboxItem(staffId);
      if (!item) {
        return { stoppedForAuth: false, syncedCount, needsAttentionCount };
      }

      onUpdate?.({ type: 'syncing', localId: item.localId });

      const payload = {
        clientSubmissionId: item.clientSubmissionId,
        kind: item.kind === 'note' ? 'note' : 'form',
        templateVersionId: item.kind === 'note' ? null : (item.templateVersionId || null),
        visitDate: item.visitDate,
        answers: item.kind === 'note' ? {} : (item.answers || {}),
        note: typeof item.note === 'string' && item.note.trim() ? item.note.trim() : null,
      };

      try {
        const response = await captureApi.submitRecord(payload);
        const serverItem = response?.item || (response?.id ? response : null);
        if (
          !serverItem?.id
          || (serverItem.clientSubmissionId && serverItem.clientSubmissionId !== item.clientSubmissionId)
        ) {
          throw new Error('Server acknowledgment did not match the queued submission.');
        }

        await markSyncedReceipt(staffId, item.localId, serverItem);
        syncedCount += 1;
        onUpdate?.({ type: 'synced', localId: item.localId, serverItem });
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await markTransientFailure(staffId, item.localId, 'Sign in to sync');
          await lockEnrollment(staffId, error.message || 'Sign in to sync');
          clearSyncRetry(staffId);
          onAuthStopped?.({
            status: error.status,
            message: 'Sign in to sync',
            detail: error.message,
          });
          onUpdate?.({ type: 'auth_stopped', localId: item.localId });
          return { stoppedForAuth: true, syncedCount, needsAttentionCount };
        }

        if (isNonRetryableValidationOrConflict(error)) {
          const reason = error?.message || 'Submission could not be accepted. Create a corrected draft.';
          await markNeedsAttention(staffId, item.localId, reason);
          needsAttentionCount += 1;
          onUpdate?.({ type: 'needs_attention', localId: item.localId, reason });
          continue;
        }

        const reason = error?.message || 'Could not reach the staff server. Saved work stays on this device.';
        const updated = await markTransientFailure(staffId, item.localId, reason);
        const retryInMs = computeRetryDelayMs(updated?.attempts, error?.retryAfterSeconds);
        onUpdate?.({ type: 'transient_failure', localId: item.localId, reason, retryInMs });
        scheduleRetry(staffId, retryInMs, { onUpdate, onAuthStopped });
        return {
          stoppedForAuth: false,
          syncedCount,
          needsAttentionCount,
          transientFailure: true,
          retryInMs,
        };
      }
    }
  })().finally(() => {
    activeDrains.delete(staffId);
  });

  activeDrains.set(staffId, run);
  return run;
}
