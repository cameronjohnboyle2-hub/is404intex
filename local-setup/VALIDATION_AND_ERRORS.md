# Shared validation and errors — local implementation

Implemented on `feat/staff-management-local`. No schema changes, Supabase changes or GitHub push were made for this work. The app continues to use local PostgreSQL.

## Small shared helpers

- `validation.js`: text-length/required checks and email format checks. Business rules remain visible in their own endpoints.
- `api-errors.js`: predictable JSON errors, database-error translation, record-ID checks and the final Express parser/error handler.
- `frontend/staff/src/api.js`: shared staff requests, session-expiry handling, unreadable-response detection, and confirmed-save/list-refresh separation.

Errors preserve the existing `error` message and add a stable `code`. Validation may include a `fields` map, for example `{ error: 'Please correct the highlighted staff details.', code: 'VALIDATION_ERROR', fields: { email: 'Enter a valid email address.' } }`.

HTTP meanings: 400 invalid input, 401 sign-in required, 403 denied permission, 404 missing record/service, 409 duplicate/referenced/stale/conflicting records, 413 oversized request, 429 rate limit, 503 unavailable service, and 500 an unexpected server error. Malformed or oversized JSON never returns Express's HTML stack trace or echoes the submitted body. Unknown database errors use a safe message; SQL, connection details and password values are not returned. Known email uniqueness errors identify the email field. Existing transaction rollback remains in place before error responses.

ID checks run after authorization on protected record routes. Text IDs support the existing letters/numbers/hyphens/underscores up to 200 characters. Field-entry IDs must be positive PostgreSQL bigint values. Missing valid IDs remain 404, while malformed IDs return 400.

## Form behavior

Staff account forms display server errors next to the relevant fields with aria-invalid and aria-describedby. Failed saves retain entered values; confirmed saves clear the form and password. A confirmed save followed by failed list refresh reports both facts and offers Refresh staff list without submitting again. A synchronous in-flight guard prevents double clicks. Staff email uniqueness remains a database constraint.

Inquiry forms use the same text limits as Express and display server field errors with their existing accessible labels/errors. Field submission forms show returned validation details and retain entries and their existing stable retry IDs. Staff content, media and ownership actions reuse shared request or refresh handling, so failed refreshes are not described as failed writes. Unreadable successful responses never trigger a confirmed-save message. Session expiry still clears protected workspace state and requires sign-in.

## Safe inquiry retries

The public form keeps one random UUID submission reference while the form stays open. Express accepts optional `requestId` for backward compatibility, uses it as the inquiry ID, serializes concurrent retries with a PostgreSQL transaction lock, and stores a payload hash in the existing audit table. An unchanged retry returns the original ID without another inquiry, audit receipt or notification preview. A changed payload using the same ID returns 409 instead of pretending those changed details were saved. Tests verify retries across an Express server restart.

The audit stores a hash, not a second copy of the contact/message payload. No schema addition was needed. Retrying the same open form is protected; deliberately reloading/opening a new form creates a new reference. Older API callers that omit requestId retain their existing submission behavior. A current browser supporting crypto.randomUUID over HTTPS/localhost is required for the built-in form. Requests are not automatically retried.

## Verification

- 33 local backend/integration checks passed, plus the rollback-only content/media scenario.
- 24 staff UI tests passed, including server field errors, retained input, malformed success responses and a confirmed save with failed list refresh.
- 20 public-site tests passed, including server field errors, safe database failures and matching text limits.
- Both frontend builds passed.
- Forced failure of the credential INSERT verified that the preceding staff INSERT rolls back; no partial account remained.
- HTTP tests cover bad IDs, bigint overflow, malformed/oversized JSON, known database conflicts, unexpected failures and absence of private details in responses.
- Login/server tests now create their own fictional accounts rather than depending on staff accounts the user may edit. Fixtures were cleaned and temporary test servers closed. Existing user-started servers were not stopped.

No new browser end-to-end run or hosted deployment verification is claimed by this change.
