# Field data, consent, totals and audit: report (December 3, 2026)

Branch `feat/finalize-admin-photos-20261203`, local commits only. Nothing is pushed, merged or deployed. Preview: http://127.0.0.1:3004/staff/admin (Admin) and http://127.0.0.1:3004/staff/field-app (phone). Ports 3000–3003 were not touched. Fictional data only.

Nolan's decision (Dec 3): only reports with a recorded permission to share count in public totals. Old checkboxes do not. The rollout compatibility view and logging of private evidence image views were implemented as proposed; Nolan did not answer those two separately, so please confirm or tell me to change them.

How to read the evidence labels: **Implemented** = in the code. **Automated** = a test run and passed. **Browser** = I did it in the preview. **Not done** = listed under gaps.

## 1. Before / after: where each piece of data lives

| Data | Before | After |
|---|---|---|
| Report details (title, community, site, private reference, notes, amount, client retry key, request hash) | `local_field_test_detail` | `field_entry_detail` (same rows, same keys; renamed, not copied) |
| "Participant agreed", "child involved", "guardian agreed", "OK to share" | Four yes/no columns on the detail row, used for eligibility | Same columns kept only as a historical copy (commented LEGACY). Eligibility is read from `consent` |
| Permission to record the activity | Checkbox | `consent` row, purpose `record_activity`, target = the report (or an evidence photo) |
| Permission to share anonymous results | Checkbox | `consent` row, purpose `share_anonymous_result`, target = the report |
| Permission to publish a story | `consent` (story target) | Same, purpose `publish_story` filled in |
| Permission to publish an identifiable photo | `consent` (photo target) | Same, purpose `publish_photo` filled in |
| Who recorded it, when, how | Not recorded for reports | `recorded_by_staff_id` (from the session), `recorded_at`, `method` (verbal/written) |
| Private subject / guardian | Not recorded for reports | `subject_ref`, `guardian_required`, `guardian_ref` (private references, not names) |
| Withdrawal | Not possible for reports | `withdrawn_at` and `withdrawn_by_staff_id`; a newer decision replaces an older one (`superseded_at`) and the old row stays as history |
| Retry safety for a consent | n/a | `client_consent_id` (unique) |
| Public eligibility rule | Repeated in four SQL queries | One SQL function `report_consent_state` and two ordinary views (`field_entry_consent_status`, `public_field_activity`) |

`consent` now has exactly one target (report, evidence, photo or story) and each purpose must fit its target (database check). Deleting a report or evidence item removes the permissions about it; the audit log keeps who did what.

## 2. Legacy checkboxes (what happened to old records)

Each existing report got two `legacy_checkbox` rows (record, share) made from its checkboxes: recorded-by = the employee who submitted it, recorded-at = when it was received, method "legacy checkbox". No subject reference, guardian reference or signed date was invented.

- They keep old reports valid and approvable, still private.
- They do **not** satisfy public sharing. Admins see "Old checkbox only (needs confirmation)" and can record a real permission on the report page.
- Reports queued on a phone before this change still send the old yes/no boxes. The server stores them as legacy rows. The retry key and request hash are unchanged, so they are **not** duplicated (Automated).

Effect on counts (read-only counts taken before the change): local database 6 reports, 3 approved, **2 publicly counted before, 0 after**. Shared Supabase: 0 field reports, so no change (1 photo consent row only had its purpose filled in).

## 3. Metric definitions (calculated from saved records; nothing stored)

| Metric | Definition |
|---|---|
| Pending review | Reports with status pending that the signed-in role may see (Admin: all; Editor: own; Viewer: none) |
| Approved activity | Approved reports visible to the role. One report is one visit or one payment |
| Public activity | Approved, released by an Admin, and a current recorded permission to share anonymous results exists (and recording permission is valid, guardian reference present for a child) |
| Not claimed | Unique students, unique beneficiaries, long-term impact. Several visits to one station stay several visits |

Dashboard, the public count on the home page, the public results list and field-linked stories all read the same function/views. The dashboard reads `/api/staff/field-summary`, counted over the whole set (not the visible page). If that request fails the tiles show "—", not 0. Consent and evidence rows are aggregated inside the function, so extra photos or people never multiply a report (Automated: three evidence rows plus extra consent rows, count stayed 1). Nothing is written to `field_result`. Withdrawal, review and consent changes show up on the next request (Automated and Browser).

## 4. Audit coverage matrix

| Action | Who | Event | Status |
|---|---|---|---|
| Submit report | Admin, Editor | `field_submitted` | Existing |
| Approve / reject | Admin | `field_approved` / `field_rejected` | Existing |
| Record a permission | Admin; Editor on own report | `consent_recorded` (purpose, decision, no reference) | **New** |
| Withdraw a permission | Admin; Editor on own report (photo/story: Admin) | `consent_withdrawn`, once only | **New** |
| Evidence upload / Admin download | Editor, Admin | `evidence_uploaded`, `evidence_downloaded` | Existing |
| Open a private evidence image | Admin, uploader | `evidence_viewed` | **New** |
| Photo slot, homepage photo, content, site text, map, stories | Editor, Admin | existing names | Existing |
| Inquiry assign / responded / removal | per role | existing names | Existing |
| Inquiry CSV export | Admin | `inquiries_exported` (row count; written before data is sent; "generated", not "received") | **New** |
| Staff create / update / delete | Admin | `staff_*` (`passwordSet` flag, never the password) | Existing, detail added |
| Successful sign-in | all staff | `sign_in` (short session correlation, not the cookie) | **New** |
| Sign-out | all staff | `sign_out` (session revoked first; a log failure cannot keep it alive) | **New** |
| Failed sign-in | unknown | `sign_in_failed`, actor empty, no email stored, capped at 30 per minute | **New** |
| Permanent deletion | Admin | not built, so not logged | **Not done** |

Rules implemented: employee comes from the server session; mutation events share the change's transaction (Automated: with the audit write forced to fail, the withdrawal was undone and no event remained); repeated withdrawals add no second event; the app database role stays insert/select only on `audit_log` (checked by `04-verify.sql` as `srca_app`). Sign-in/out are best-effort security events: a write failure is logged on the server console only.

**Deliberately not logged:** ordinary list and dashboard reads, public pages, thumbnails of public content. So this is "business actions and sensitive access", not every click. Admin-only **Activity log** at `/staff/admin/activity`: read-only, filters for employee/action/date, 25 per page (Automated: Admin 200, Editor 403, filters, bad date 400; Browser).

Side effect to know about: because sign-ins are now logged, a person who has signed in can no longer be deleted, only deactivated (history is kept). A person who never acted can still be deleted.

## 5. Tests actually run

| Check | Result |
|---|---|
| Local PostgreSQL suite `npm run test:local` | 43 pass, 0 fail (includes new `tests/local-field-consent.test.js`, extended `local-server`) |
| Staff UI `test:production` / `test:demo` | 39 pass / 2 pass |
| Both builds `npm run build` | built |
| Migration upgrade proof `scripts/test-migration-upgrade.js` (old schema + legacy rows → migrate) | Pass: rows, client IDs and hashes identical; safe to run twice; occupied destination refused; legacy honest; no public count; migrated schema = fresh schema for the two tables; rollback restores old name with data; forward again works |
| Fresh AWS schema + runtime role `database/aws-handoff/test-local.js` (real `srca_app` login) | Pass, including consent withdrawal, Activity log and public-count change |
| Backup / restore `scripts/test-backup-restore.js` | Pass: 29 tables incl. consent links and image bytes; consent state matches after restore |
| Shared Supabase (migrations applied; fictional run-owned fixtures) | `test-supabase-local.js` pass; photo/map/evidence tests 3 pass; no fixtures left; existing rows preserved |
| Browser (preview, Admin) | Phone form with new consent fields → saved to server → review shows permissions → approve → dashboard pending 3→2, approved 5→6, public 0→1, public feed 1 → Withdraw in UI → public 0, feed empty → Activity log lists sign-in, submit, approve, withdraw with names |

Covered in the automated suite: old queued retry, guardian reference required for a child, recorder taken from the session, consent retry idempotent, owner/Admin-only withdrawal (another employee gets 404), supersede after withdrawal, approval blocked when recording permission is withdrawn, role-scoped totals, failed sign-in never attributed, CSV event, sign-out event, rollback of failed audit write.

## 6. Remaining gaps (be candid)

- Not browser-tested: Editor and Viewer screens, phone-width layout of the new consent fields, an old queued report retried from a real phone.
- Withdrawing photo or story consent works through the same endpoint (Automated for report consent) but has no button yet; those still use their existing screens.
- Permanent deletion with two confirmations does not exist yet, so its audit event and "withdrawal is not deletion" wording are only specified.
- Evidence-level consent exists in the database and API target rules but the phone form only records report-level consent.
- Several people per report: the form records one "who gave permission". More can be added through the Admin "Record a permission" form, but a later grant replaces an earlier one for the same purpose (one subject per purpose per report).
- Real email, MFA, shared sessions across servers, and AWS deployment remain as in the earlier report. The compatibility view must be dropped after rollout.
- Audit failure policy for sign-in is best-effort and not automatically tested; logout revocation order was source-reviewed only.
- The upgrade proof reads the old schema from local commit `ee688a5`.

## 7. Migration and AWS instructions

See "Upgrading an existing database" in `database/aws-handoff/README.md`. Short version: backup → `20261203_field_entry_detail.sql` → `20261203_consent_model.sql` → `20261203_field_consent_views.sql` → `20261203_audit_activity_index.sql` → deploy code → later `..._drop_compat.sql`. Fresh installs use the updated `01-schema.sql` / `03-aws-permissions.sql` / `04-verify.sql`. `manifest.json` and `CHECKSUMS.sha256` are updated and verified.

## 8. What this means for Elizabeth and SR&C (plain language)

- **Elizabeth's workflow:** field staff now say who gave permission (a code, not a name), how, and for a child, who the guardian was. The office sees this beside the report and can fix or withdraw it with one click, instead of trusting a tick box.
- **Accuracy:** the numbers on the dashboard and the public site come straight from saved records and always agree. A report counts once, however many photos it has. We do not claim these are unique students or people.
- **Privacy:** a report only counts publicly when there is a real recorded permission. Withdrawing it removes the report from public totals immediately. Old tick boxes keep records private and usable but never count publicly until someone records a real permission. Private photos are never made public by this.
- **Accountability:** sign-ins, sign-outs, exports, downloads, permission changes and reviews are recorded with the employee's name and time, and an Admin can read them in one screen. We describe it as business actions and sensitive access, not every click.
