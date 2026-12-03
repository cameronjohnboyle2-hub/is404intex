# Proposal for Nolan's review: field data, consent, totals and audit (Dec 3, 2026)

Nothing in this file has been built yet. It is based on reading the current code and on read-only counts from the local and shared Supabase databases (fictional data only). Decisions that need Nolan are at the bottom.

## 1. Renaming the report details table

`srca_demo.local_field_test_detail` becomes `srca_demo.field_entry_detail`.

- Method: one transaction, `ALTER TABLE ... RENAME` plus renaming its key, unique and foreign-key constraints. A rename keeps every row, the primary key (`field_entry_id`), the unique `client_id`, `request_hash`, row-level security and grants. No copy, no reseed, so there are never two copies of the data.
- Safety checks inside the migration: stop with a clear message if `field_entry_detail` already exists as a real table; do nothing if the rename was already done.
- Deployment order: (1) take a backup, (2) run the migration, (3) start the new code. Because the Beanstalk site runs 2 servers, the migration also leaves a temporary one-line view named `local_field_test_detail` so old servers keep working during the rollout. A second small migration drops that view after every server runs the new code.
- Rollback: rename back (a second SQL file). Safe as long as no new-only columns were relied on.
- Queued phones: the retry key is `client_id` plus `request_hash`, both kept unchanged, so a report queued before the migration still matches its saved copy and is not duplicated.
- Code to change: `local-field.js`, `local-evidence.js`, `local-public-content.js`, `project-stories.js`, the AWS `01-schema.sql`, `03-aws-permissions.sql`, `04-verify.sql`, `manifest.json`, the tests, the backup/restore test, `local-setup/field-test.sql` and the migration docs.

## 2. Consent: smallest consistent model

Keep one consent table (`srca_demo.consent`) and extend it. No second consent store.

New columns on `consent`:

| Column | Meaning |
|---|---|
| `field_entry_id` (FK) | Consent about a whole report |
| `evidence_id` (FK) | Consent about one private evidence photo |
| (existing) `photo_id`, `story_id` | Public photo or story, as today |
| `purpose` | One of: `record_activity`, `share_anonymous_result`, `publish_story`, `publish_photo` |
| `origin` | `recorded` (a staff member recorded it in the app) or `legacy_checkbox` (old yes/no box, unknown details) |
| `withdrawn_by_staff_id` | Who withdrew it |
| `client_consent_id` (unique) | Lets an offline retry avoid a duplicate |

Existing columns reused: `subject_ref` (private reference, not a full name), `decision`, `recorded_by_staff_id` (always the signed-in employee, never from the form), `recorded_at`, `method`, `guardian_required`, `guardian_ref`, `withdrawn_at`.

The old check ("exactly a photo or a story") becomes "exactly one target among report, evidence, photo, story", plus a rule that each purpose fits its target (for example `publish_photo` only on a photo, `share_anonymous_result` only on a report).

Four separate permissions, each its own row:

1. **Record private activity or evidence:** target is the report or evidence photo.
2. **Share anonymous results:** target is the report. Counts toward public totals.
3. **Publish a story:** target is the story. Per person.
4. **Publish an identifiable photo:** target is the photo. Per identifiable person, and a guardian reference when the person is a child.

One rule decides public eligibility everywhere (totals, stories, photo feed, direct image link): approved by an Admin, released, and the matching purpose has a current granted, not-withdrawn consent (with guardian reference when a child is involved). Approval, release and consent stay three separate gates. Withdrawing or changing consent changes the consent fingerprint, so earlier reviews stop counting and the public image link closes at once. Private evidence never becomes public by itself.

Field form: short labels, "Private reference" instead of names, a guardian reference only when a child is involved. The recorder comes from the session.

## 3. Legacy checkboxes (how old records are treated)

Each old report gets honest `legacy_checkbox` consent rows made from its checkboxes:

- Recorded-by = the staff member who submitted that report; recorded-at = when it was received; method says "legacy checkbox"; subject reference and guardian reference stay empty. No signed consent, guardian reference or date is invented.
- A legacy row can satisfy "record private activity", so old reports stay valid and approvable and stay private.
- A legacy row does **not** satisfy "share anonymous results" for public totals. Those reports stay approved but show "Needs confirmation" to the Admin until someone records a proper consent.

Effect on existing data (read-only counts today):

| Database | Reports | Approved | Counted in public totals today | After the change |
|---|---|---|---|---|
| Local | 6 | 3 | 2 | 0 until confirmed |
| Shared Supabase | 0 | 0 | 0 | no change |

Existing consent rows on photos and stories (local 5, Supabase 1) are kept and only get their `purpose` filled in from what they already point to.

## 4. Metrics (calculated from saved records, nothing stored)

| Metric | Definition |
|---|---|
| Pending review | Reports with status `pending` that the signed-in role may see (Admin all; Editor own; Viewer none) |
| Approved activity | Approved reports (one report = one visit or one payment) |
| Public activity | Approved reports that are released and have a current share-anonymous consent |
| Not claimed | Unique students, unique beneficiaries, long-term impact. Several visits to one station stay several visits |

Totals use plain queries (or ordinary views) that count distinct reports, so several photos or consent rows cannot multiply a report. Counts come from the server for the whole set, not the visible page. If the server cannot answer, the screen shows "Unavailable", not 0. Nothing is written into `field_result`.

## 5. Audit coverage matrix

Existing events are kept. "Gap" rows are what this work adds.

| Action | Roles | Event | Today |
|---|---|---|---|
| Submit field report | Admin, Editor | `field_submitted` | Logged |
| Approve / reject report | Admin | `field_approved` / `field_rejected` | Logged |
| Upload evidence photo | Admin, Editor (own) | `evidence_uploaded` | Logged |
| Download evidence / photo | Admin | `evidence_downloaded`, photo download | Logged |
| View a private evidence image | Admin, uploader | `evidence_viewed` | **Gap: add** |
| Record / withdraw consent | Admin, Editor on own report | `consent_recorded`, `consent_withdrawn` | **Gap: add** |
| Photo slot upload / publish / withdraw / remove | Editor, Admin | `photo_*` | Logged |
| Homepage photo, content, site text, map | Editor, Admin | existing names | Logged |
| Story submit / publish / withdraw | Editor, Admin | `project_story_*` | Logged |
| Inquiry assign, responded, removal request | per role | existing names | Logged |
| Inquiry CSV export | Admin | `inquiries_exported` | **Gap: add** (written before data is sent) |
| Staff create / change role / deactivate | Admin | `staff_*` | Logged; password reset to be checked |
| Successful sign-in | all staff | `sign_in` | **Gap: add** |
| Sign-out | all staff | `sign_out` | **Gap: add** (session is revoked even if the log write fails) |
| Failed sign-in | unknown | `sign_in_failed`, actor empty, no email stored | **Gap: add** |
| Permanent deletion | Admin | `permanent_delete` | Not built; will be added with the feature |

Rules: the signed-in employee ID comes from the server session; the success event is saved in the same transaction as the change; exports are described as "generated/served", not "received"; no passwords, tokens, image bytes or whole forms are stored; the application role stays insert/select only on `audit_log`.

Deliberately not logged: ordinary list and dashboard reads, public pages, and thumbnails shown in the review list. The log will therefore be described as "business actions and sensitive access", not every click.

New Admin-only **Activity log** screen: read-only, filters for employee, action and date, paged.

## 6. Order of work and checkpoints

1. Migration + code rename, local tests, Supabase tests. 2. Consent table changes and form. 3. Totals. 4. Audit events and Activity log. 5. AWS files, checksums, restore proof, restricted-role check. 6. Browser check of the checkpoint you asked for: capture one report, review it, see totals, withdraw consent, see the public change and who did it. Work stays on this branch; nothing pushed.

## Decisions needed from Nolan

1. **Legacy public counts:** OK that the 2 locally counted reports stop counting publicly until a real consent is recorded? (Recommended.) The alternative keeps them counting as legacy.
2. **Rollout view:** OK with the temporary compatibility view for the 2-server rollout, removed afterwards?
3. **Evidence views:** OK to log private evidence image views (not list pages)?
