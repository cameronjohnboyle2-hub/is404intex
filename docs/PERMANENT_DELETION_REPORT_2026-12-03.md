# Admin permanent deletion: report (December 3, 2026)

Branch `feat/finalize-admin-photos-20261203`, local commits only. Nothing pushed, merged or deployed. Preview: http://127.0.0.1:3004/staff/admin (sign in as an Admin). Ports 3000–3003 were not touched. Fictional data only. The direct-to-admin sign-in fix (`login.html`, `scripts/test-field-browser.js`) and Lex's AWS files were left alone.

Labels: **Implemented** = in the code. **Automated** = a test I ran and passed. **Browser** = I did it in the preview. **Not done** = see section 6.

## 1. What an Admin sees (plain language)

On a field report, a story, or an inquiry, an Admin sees a red "Permanent deletion" box. It says deleting is different from withdrawing permission or unpublishing (those keep the record).

1. **Step 1 of 2:** a pop-up names the record (type, title, ID) and asks "is this the right one?" Buttons: *Cancel, keep it* / *Yes, this is the one*.
2. **Step 2 of 2:** the pop-up lists what will be erased and what will be kept, says it cannot be undone, and asks the Admin to type `DELETE` exactly. The red button stays grey until they do. *Cancel, keep it* is always available. Escape also cancels.

Editors and Viewers never see the box, and the server refuses them even if someone calls the address directly.

## 2. Deletion boundary: what is erased and what is kept

| Record | Erased together with it | Deliberately kept |
|---|---|---|
| **Field report** | Report details and notes; private photos/receipts and their image data; all permission records for the report; sync-conflict, upload and result rows tied to it; stories **written only from this report** (with their permissions, photo slots, and the photo data if nothing else uses the photo); links to stories shared with other reports | Stories shared with another report (only the link is removed); project; staff; unrelated reports; a photo still used by another page |
| **Story** | Title and text; its permissions; its photo slots, and the photo data if no other page uses the photo; links to field reports and the project | The field report(s), the project, other website text that merely pointed at the story (the pointer is cleared) |
| **Inquiry** | The inquiry, support interests, pillars, assignment requests, saved notification previews | Staff accounts, other inquiries |

Kept on purpose after a **field report** is deleted: only the phone's random retry ID (no content), so an old queued copy is refused instead of coming back.

Withdrawal and unpublishing are unchanged and still do **not** delete anything. The pop-up and the report page say so.

## 3. How the server enforces it (not just the screen)

- **Admin only**, checked on the server for every call, plus same-origin check.
- **Two server steps.** `POST .../prepare` (first confirmation) returns a one-time token and the list above; `DELETE ...` needs the token **and** the exact text `DELETE`.
- The token is stored in the database as a hash (works across several servers), tied to this Admin, this sign-in session, this record and the record's current contents, expires in 5 minutes, and works once. Refused (Automated): wrong or missing token, token for another record, another Admin, another sign-in session, expired, already used, record changed after step 1, lowercase `delete`.
- **All-or-nothing:** one database transaction. Forced audit failure undoes the whole deletion (Automated). Two simultaneous requests with the same token: exactly one deletes (Automated, real runtime role).
- **Audit:** one `permanent_delete` event: employee (from the session), record type, record ID, time. No title, notes, names, email or photos (Automated: details empty). Admin Activity log shows it (Browser). The app login still cannot update or delete audit rows (Automated: runtime-role check).
- **Old offline retries:** a queued copy of a deleted report gets "An Admin permanently deleted this report. Remove it from this phone." (HTTP 410) and is not saved again (Automated). A repeated public inquiry submission with the same request ID reports success but does not re-create it (Automated).

## 4. Tests actually run

| Check | Result |
|---|---|
| `tests/local-deletion.test.js` on local PostgreSQL (all three kinds; cancel/refusal keeps everything; roles, origin; token expired/stale/wrong record/user/session/reused; shared story and photo kept; image bytes erased; forced-failure rollback; duplicate request; public count drops; audit minimal and attributed; retry cannot recreate) | pass |
| Same test on shared Supabase with fictional rows (`TEST_TARGET=supabase`; rolled back, nothing left behind, checked) | pass |
| Real `srca_app` login on a disposable database (`database/aws-handoff/test-local.js`), including **true concurrent** duplicate delete, bytes erased, retry 410, audit append-only, inquiry deletion | pass |
| Upgrade and rollback (`scripts/test-deletion-upgrade.js`): old schema, migrate twice, new `04-verify.sql` passes as `srca_app`, tables match fresh install, rollback, old `04-verify.sql` passes | pass |
| `npm run test:local` | 44 pass, 0 fail (the earlier 43 plus the new test; one unrelated test was made stable, see below) |
| Staff UI `test:production` 39 / `test:demo` 2; both builds; backup/restore (now 31 tables); migration upgrade for the earlier changes; `test-supabase-local.js` | pass |
| Browser, Admin: field report (cancel at step 1 with Escape, cancel at step 2, lowercase blocked, keyboard open, full delete, list refreshed, direct DELETE without token refused, Activity log entry with employee and time); inquiry (full delete); story (picked the right one of three, full delete, list refreshed); Tab key stays inside the dialog | done |

Test-stability note: `tests/local-public-content.test.js` chose "the first staff row", which sometimes was another test's temporary person. It now uses a seeded staff row.

## 5. Migration instructions

Fresh install: nothing extra (`01-schema.sql`, `03-aws-permissions.sql`, `04-verify.sql`, `manifest.json`, `CHECKSUMS.sha256` updated; README has a new "Permanent deletion" section).

Existing database (AWS or Supabase), after a backup and **before** deploying the code: run `database/migrations/20261203_permanent_deletion.sql` as the schema owner (safe twice), run `04-verify.sql` as `srca_app`, deploy. Rollback: `20261203_permanent_deletion_rollback.sql` (drops the two new tables and the DELETE rights; it cannot bring back deleted records, only a backup can).

Exact change: two new tables (`deleted_field_report`, `deletion_confirmation`) and DELETE (plus SELECT) rights for the app login on the tables in `manifest.json`. **`audit_log` remains SELECT/INSERT only.** `project_photo_link` stays read-only.

Applied so far: local development database and the **shared Supabase test database** (the Supabase one is a shared change; nothing was reset or reseeded).

## 6. Limitations (be candid)

- **Backups and copies:** database backups, downloaded files (CSV exports, evidence downloads) and anything cached by browsers are outside this feature. A deleted record can come back by restoring an old backup.
- **Audit history is append-only by design.** Earlier events about a deleted record (for example "submitted", "approved", "assigned") stay, with the record ID, employee, time and, for some events, a one-way hash of the original request. They hold no names or text, but a hash can confirm a guess. They cannot be scrubbed without giving the app permission to alter the audit log, which I did not do.
- **Cascaded deletes are logged once:** deleting a report that also deletes its own story writes one event for the report, not a second one for the story.
- **Legacy files:** older photos saved as files in `.local-uploads` are not deleted by this feature (image data now lives in the database and is).
- **Sessions** are still in server memory (sticky sessions on AWS); a confirmation is tied to the sign-in session, so signing in again requires starting over.
- **Not browser-tested:** Editor and Viewer screens (the server refusal is automated), phone width, screen reader, and an old queued report retried from a real phone (automated only).
- **Dialog accessibility** is basic: focus moves in, Tab stays inside, Escape and Cancel work, focus returns to the button. It has not been checked with a screen reader.
- **The 5-minute token window** and "record changed" check mean a very busy record may need the two steps repeated.
- Branding, MFA, real email and AWS deployment remain deferred; AWS readiness is not claimed.

## 7. For Elizabeth

Deleting is for mistakes and privacy requests. It is permanent and removes the private details, photos and permissions with it. SR&C keeps only a short line in the Activity log (who, what kind, which ID, when). If a family asks to stop a photo or story being public, use **Withdraw** instead; that keeps the record and removes it from the public site immediately.
