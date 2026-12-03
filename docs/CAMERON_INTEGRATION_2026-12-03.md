# Integration checkpoint for Cameron (December 3, 2026)

All examples use fictional data. Nothing here is deployed to AWS. Do not merge into `main` until Nolan approves.

## 1. What to pull

| | |
|---|---|
| Repository | `cameronjohnboyle2-hub/is404intex` |
| Branch | `feat/finalize-admin-photos-20261203` (base: `main` at `5a2d192`, no newer commits on `main` at publish time) |
| Tested revision | `49dbafc` (this document and any later docs-only commits sit on top of it; `git log` on the branch shows the head) |
| PR | https://github.com/cameronjohnboyle2-hub/is404intex/compare/main...feat/finalize-admin-photos-20261203?expand=1 — PR: https://github.com/cameronjohnboyle2-hub/is404intex/pull/28 |

Not in this release (kept out on purpose): `.env` files, credentials, `node_modules`, the old Beanstalk ZIP and patch in `aws-handoff-for-teammate/`, local-only handoff briefs, logo/branding changes and MFA (both deferred).

## 2. Local setup

```bash
git fetch origin && git checkout feat/finalize-admin-photos-20261203
npm install && npm --prefix frontend/staff install
npm run build            # builds the public site and the staff app
cp .env.example .env     # then fill in values (never commit .env)
PORT=3004 node server.js --local-http
```

Configuration variable **names** (values stay in your ignored `.env`): `DATABASE_TARGET` (`local` | `supabase` | `aws`), `LOCAL_DATABASE_URL`, `SUPABASE_DATABASE_URL`, `AWS_DATABASE_URL`, `DATABASE_CA_FILE`, `ENABLE_LOCAL_STAFF_AUTH`, `ENABLE_LOCAL_INQUIRIES`, `ENABLE_SUPABASE_LOCAL_TESTING`, `FIELD_PROJECT_ID`, `HOST`, `PORT`, `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `STAFF_EMAILS`, `STAFF_PASSWORD_HASHES`, `HTTPS_PORT`. Local sign-in: ask Nolan for the fictional test login (it is not stored in the repository).

Staff React app: `frontend/staff` (Vite). Dev server: `npm --prefix frontend/staff run dev`; it expects the Express backend on the same origin (relative `/api/...` and `/auth/...` URLs, cookies, no CORS).

## 3. Authentication and roles

Cookie session (HttpOnly) set by the server. Every state-changing request must come from the same origin (`Origin` header); otherwise 403.

- `POST /auth/password` `{ "email": "jacob@example.org", "password": "…" }` → `200 { "email", "name" }` and a session cookie.
- `GET /auth/me` → `200 { "email", "name", "staffId", "role": "Admin", "capabilities": { "field.read": true, …, "records.delete": true } }`, or `401`.
- `POST /auth/logout` → `200 { "signedOut": true }`.
- **Use `capabilities`, not the role name, to show or hide controls.** The server checks every call again.

**Direct-to-admin sign-in (UI change required).** `login.html` no longer shows an intermediate "Your account / Open staff admin" screen. After a successful sign-in (password, Facebook, Google) and when an existing session is found, it calls `window.location.replace("/staff/admin")`. If your UI replaces `login.html` or its script, keep that behavior: no account page, no extra click, and use `replace` so Back does not return to a finished login. `scripts/test-field-browser.js` exercises it.

| Capability | Admin | Editor | Viewer |
|---|---|---|---|
| `field.read`, `inquiry.read`, `content.read`, `results.read` | yes | yes | yes |
| `field.submit`, `content.edit`, `content.publish`, `inquiry.owned.update`, `inquiry.details`, `inquiry.removal.request` | yes | yes | no |
| `field.review` (approve/reject), `media.review`, `field.evidence.read`, `inquiry.update`, `inquiry.assign`, `inquiry.export`, `staff.manage`, `records.delete` | yes | no | no |

Field-submission policy (Dec 2): only an Admin approves or rejects, and an Admin may approve their own submission. Editor submissions need an Admin. A Viewer cannot submit or review.

## 4. Endpoint contracts

Errors are JSON: `{ "error": "Readable message", "code": "VALIDATION_ERROR", "fields": { "title": "…" } }` (`fields` only for validation). Statuses used: 400, 401 (sign in again), 403, 404, 409, 410, 5xx.

### 4.1 Field reports
- `POST /api/staff/field-entries` (Admin, Editor). Idempotent by `clientId`: the same request again returns `200` with the same id; a different body with the same `clientId` returns `409`.
```json
{ "clientId": "7d65b6ee-d470-423e-a020-11e606774ee5", "type": "wash_station", "title": "Fictional wash station visit",
  "community": "Fictional place", "site": "Fictional station", "visitDate": "2026-12-03", "participantReference": "QA-REF",
  "notes": "Fictional note", "amount": null, "involvesChild": false,
  "consent": { "participant": true, "guardian": false, "publicShare": true, "method": "verbal", "subjectRef": "QA-REF" },
  "peopleInMedia": [], "privateEvidence": [] }
```
→ `201 { "item": { "id": "703" } }`. If `involvesChild` is true, `consent.guardianRef` (private reference) is required. `type` is `school_fee` or `wash_station`. Old queued phones that omit `method`/`subjectRef` are still accepted and stored as "legacy checkbox" permissions.
- A report an Admin permanently deleted answers `410 { "error": "An Admin permanently deleted this report. Remove it from this phone." }`. **Phone/queue UI must treat 410 as final**: show the message and offer "remove from this phone"; do not retry.
- `GET /api/staff/field-entries` → `{ "items": [ { "id", "clientId", "type", "title", "status": "pending|approved|rejected", "consent": { "participant", "guardian", "publicShare", "recordState", "shareState", "recordText", "shareText" }, "hasPrivateEvidence", … } ] }` (scoped by role).
- `PATCH /api/staff/field-entries/:id` (Admin) `{ "status": "approved" }` or `{ "status": "rejected", "rejectionReason": "…" }` → `204`. Approval is refused (409/400) if required recording permission is missing or withdrawn.

### 4.2 Consent (permissions) on a report
- `GET /api/staff/field-entries/:id/consents` → `{ "items": [ { "id", "purpose": "record_activity|share_anonymous_result", "decision", "origin": "recorded|legacy_checkbox", "subjectRef", "guardianRequired", "guardianRef", "method", "recordedAt", "recordedBy", "withdrawnAt", "supersededAt" } ] }` (superseded rows are history).
- `POST /api/staff/field-entries/:id/consents` (Admin; Editor on own report) `{ "clientConsentId": "consent-<uuid>", "purpose": "share_anonymous_result", "decision": "granted", "method": "verbal|written", "subjectRef": "QA-REF", "guardianRequired": false, "guardianRef": "" }` → `201`; retrying the same `clientConsentId` is safe.
- `POST /api/staff/consents/:consentId/withdraw` `{}` → `200`. Withdrawal removes the report from public totals immediately. It does **not** delete anything.
- Only reports with a **recorded** (not legacy-checkbox) permission to share count publicly. Show the `recordText`/`shareText` labels ("Permission recorded", "Old checkbox only (needs confirmation)").

### 4.3 Calculated totals
- `GET /api/staff/field-summary` → `{ "pending": 3, "approved": 6, "publicActivity": 0 }`, counted over the whole set for the caller's role, never stored. If the request fails, show "—", not 0. Definitions: `docs/FIELD_DATA_AUDIT_REPORT_2026-12-03.md` section 3. One report = one visit; these are not unique students or people.
- `GET /api/staff/public-results` → `{ "items": [...] }` (approved, released and consented only). Public: `GET /api/public/local-field-results`, `GET /api/public/impact`.

### 4.4 Photo and receipt uploads (database-stored image bytes)
- `POST /api/staff/field-entries/:id/evidence` — `multipart/form-data`: `clientAttachmentId` (text, retry-safe id), `evidenceType` (`site_photo` or `receipt`), `image` (one file; JPEG, PNG or WebP, size-limited and re-encoded to WebP by the server; up to 5 per report) → `201 { "item": { "id": "12", "sha256": "…" } }`; `409` when the limit is reached.
- `GET /api/staff/field-entries/:id/evidence` → list; `GET /api/staff/evidence/:evidenceId/image` (Admin or uploader; add `?download=1` for a download). Viewing is audited (`evidence_viewed`).
- Website photo slots: `GET /api/staff/photo-targets`, `GET|POST|DELETE /api/staff/photo-slots/:kind/:targetId`, `POST .../publish`, `POST .../withdraw`; the upload needs `alt` (1–500 chars) and `expectedPhotoId`. Public image: `GET /api/public/photos/:kind/:targetId/image`.
- Policy: photo and receipt uploads in a **connected AWS deployment** stay off until private persistent storage exists (Lex's AWS work); here the bytes are in PostgreSQL.

### 4.5 Stories
- `GET /api/staff/project-stories` → `{ "items": [ { "id", "title", "body", "projectId", "status", "fingerprint", "validConsent", "fieldReports": [...] } ], "options": { "projects": [...] } }`.
- `POST /api/staff/project-stories` `{ "requestId": "<uuid>", "projectId", "title", "body", "consent": { "participant", "publicShare", "involvesChild", "guardian", "subjectRef", "guardianRef" } }` → `201 { "id": "…" }`.
- `POST /api/staff/project-stories/:id/publish|withdraw` `{ "fingerprint": "…", "confirmed": true }` (Admin). Public: `GET /api/public/stories`.
- Stories linked to a field report follow that report's approval and permission state.

### 4.6 Inquiries
- Public: `POST /api/inquiries` `{ "contact": { "name": "Fictional Visitor", "email": "visitor@example.org", "phone": "" }, "organization": "", "location": "", "message": "Fictional message", "consentToContact": true, "supportInterests": ["volunteer"], "program": "", "givingRange": "", "requestId": "<uuid>" }` → `201 { "id": "<uuid>" }`. A repeated `requestId` is safe (and will not re-create an Admin-deleted inquiry).
- Staff: `GET /api/staff/inquiries`, `PATCH /api/staff/inquiries/:id` `{ "status": "responded" }`, `POST .../assign` `{ "staffId" }`, `POST .../removal-request`, `GET /api/staff/inquiries-export` (CSV, Admin; audited as `inquiries_exported`).

### 4.7 Permanent deletion: two-confirmation flow (UI change required)
Admin only (`capabilities["records.delete"]`). `kind` is `field`, `story` or `inquiry`; `id` is the record id used above. Reference implementation: `frontend/staff/src/DeleteRecord.jsx`, used on the field report page, inquiry page and story cards.

1. Show a pop-up naming the record (type, title, id). If the Admin confirms it is the right one, call:
   `POST /api/staff/permanent-deletions/:kind/:id/prepare` `{ "confirmed": true }` →
```json
{ "token": "LVMgoPiBnzPC7N1fsvh7NetqH7jcNds-FT3VAYiT7fA",
  "label": { "type": "Field report", "title": "Fictional wash station visit", "id": "703", "status": "pending" },
  "consequences": ["The report details, notes and private reference.", "0 private photos and receipts (the image data is erased).", "2 permission records for this report.", "No stories are owned by this report.", "It stops counting in dashboard and public totals."],
  "expiresAt": "2026-12-03T18:59:25.212Z" }
```
   Nothing is deleted yet. `400` if `confirmed` is not `true`; `404` if the record is gone.
2. Show `consequences` and require the Admin to type `DELETE` exactly. Only then enable the red button and call:
   `DELETE /api/staff/permanent-deletions/:kind/:id` `{ "token": "<from step 1>", "confirmation": "DELETE" }` → `200 { "deleted": true, "type": "Field report", "id": "703" }`.
3. Cancel at either step = do nothing (the unused token just expires, 5 minutes).

Server refusals to handle: `400` wrong text or missing token; `403` not Admin, wrong record/user/sign-in session; `409` already used, or the record changed since step 1 (start again); `410` expired (start again); `404` already deleted. Duplicate clicks: disable the button while the request runs (the server also allows only one success). After success: navigate away from the deleted record, refresh lists, totals and public feeds, and show a confirmation. Never describe withdraw/unpublish as deletion, and never call the DELETE endpoint without the prepare step. What is erased and kept: `docs/PERMANENT_DELETION_REPORT_2026-12-03.md` section 2.

### 4.8 Activity log (Admin)
`GET /api/staff/activity?employee=<staffId>&action=<name>&from=2026-12-01&to=2026-12-03&page=1&pageSize=25` →
```json
{ "total": 154, "page": 1, "pageSize": 25,
  "items": [ { "id": "…", "action": "field_submitted", "record": "field_entry 703", "at": "2026-12-03T18:54:25.190Z", "employeeId": "ST1", "employee": "Jacob Example", "outcome": "success" } ],
  "actions": ["assigned", "consent_withdrawn", "…"] }
```
Read-only; Editors get `403`; a bad date is `400`. Events include sign_in, sign_out, sign_in_failed (no employee), consent_recorded/withdrawn, evidence_viewed, inquiries_exported and `permanent_delete`. It records business actions and sensitive access, not every click.

## 5. Migrations and order (existing databases)

Back up first. Run as the schema owner, in this order, each safe to run twice (older ones only if the database predates them): `20261202_add_workflow_support.sql`, `20261202_inquiry_removal_requests.sql`, `20261202_staff_management.sql`, `20261203_business_map_visibility.sql`, `20261203_photo_image_bytes.sql`, then `20261203_field_entry_detail.sql` → `20261203_consent_model.sql` → `20261203_field_consent_views.sql` → `20261203_audit_activity_index.sql` → `20261203_permanent_deletion.sql`. Deploy the code. Later, once no old server runs: `20261203_field_entry_detail_drop_compat.sql`. Rollback files exist for the rename, consent, views and deletion migrations. Apply with `node scripts/apply-migration.js local|supabase <file>`. Fresh installs use `database/aws-handoff/01..04` instead. Details: `database/aws-handoff/README.md`. The shared Supabase test database already has everything through `permanent_deletion`.

## 6. What works (tested)

PostgreSQL local, then shared Supabase with fictional fixtures: 44 local tests; deletion, evidence, photo-slot, map and Supabase suites; real `srca_app` role run; upgrade and rollback proof; backup/restore; staff UI 39 + 2; both builds; browser run of sign-in, phone form, review, deletion of a report, inquiry and story.

## 7. Known limitations

Backups and downloaded copies are not erased by deletion; audit history is append-only (some earlier events keep one-way request hashes); legacy `.local-uploads` files are not deleted; sessions are in server memory (sticky sessions on AWS); Editor/Viewer screens, phone width and screen readers not browser-tested; the report form records one permission subject per purpose (more through the Admin "Record a permission" form); real email, MFA and branding are deferred; AWS is not deployed or claimed ready.

## 8. Acceptance checks for your UI

1. Sign in lands straight on `/staff/admin`; Back does not show the sign-in page as a completed login.
2. Controls are driven by `capabilities`; an Editor sees no delete or Activity log entries, and calling them returns 403.
3. Deleting a report, story and inquiry: cancel at step 1, cancel at step 2, lowercase `delete` blocked, success refreshes lists and totals, double click deletes once.
4. A queued phone report that gets `410` shows the message and can be removed.
5. Dashboard shows "—" if `/api/staff/field-summary` fails; numbers match the server.
6. Withdraw a permission: the report leaves public results at once and nothing is deleted.
7. Run `npm run test:local`, `npm --prefix frontend/staff run test:production`, `npm run build`.

## 9. Keeping contracts from drifting

Do not change a path, field name or status code in the table above without telling Nolan and updating this file in the same PR. If your UI needs a new field, ask for it; the server tests (`tests/`) and the mock in `frontend/staff/test` are the contract checks.
