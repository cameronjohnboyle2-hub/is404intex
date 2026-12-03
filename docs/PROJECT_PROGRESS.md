# Local integration progress

Updated December 2, 2026. Lead coordination record for this local work session.

## User priorities and release rules

1. Working public and staff/admin pages.
2. School-fee and wash-station officer forms reachable from admin as ordinary routes.
3. Installable/offline app capabilities after the connected website workflows.
4. Clean PostgreSQL database and AWS Elastic Beanstalk handoff.

Preserve the current design pending user benchmark feedback. Test changes locally against PostgreSQL, then with the local server using the shared Supabase test database. Use fictional fixtures and targeted cleanup. Never reset shared data. No GitHub push without user approval; main publication also requires approval. Do not deploy during this local phase.

## Baseline and ownership

- Local integration branch: `feat/pm-local-integration-20261202`.
- Latest fetched main: `f1241c62c8c82d7bf21acd886e31e5792b570d23` at 22:26 UTC.
- Preserve local website editing work from `df11fd1`; merge latest main before implementation.
- Existing untracked handoff and workspace files belong to the user; leave intact.
- Lead owns git integration, server entry point, root manifests, release decisions and test sequencing.
- Conflict-resolution agent owns four conflicted files until integration completes.
- Read-only audit agent identifies route/API gaps, then receives a narrow implementation scope.
- Monitor checks remote main hourly and usage every 15 minutes while active. Pause workers at 2% remaining; resume only after five-hour allowance is at least 75% and other limits permit work. Do not consume reset credits automatically.

## Benchmarks

| Gate | Evidence | State |
|---|---|---|
| 0: latest-main baseline | Resolved merge, preserved local features, local regression checks | In progress |
| 1: page/form direction | Local preview: public pages, admin navigation, both officer forms; user review | Pending |
| 2: connected workflows | Local PostgreSQL persistence, review/public privacy gates, role checks | Pending |
| 3: shared-test parity | Local Express against Supabase; synthetic fixtures cleaned | Pending |
| 4: release handoff | Reproducible build and AWS package; user approves GitHub push | Pending |

## Current backlog

- [x] Fetch latest main and inspect local changes.
- [x] Verify public frontend baseline: 24 tests passed.
- [ ] Resolve four merge conflicts and finish local merge.
- [ ] Verify existing local PostgreSQL regression suite and both frontend builds.
- [ ] Add admin entry points and typed routes for school-fee/wash-station forms.
- [ ] Exercise both forms through PostgreSQL and staff review/public-result gates.
- [ ] Update the Supabase integration harness for current independent-reviewer policy before running it.
- [ ] Check required Supabase tables read-only; prepare additive changes only if necessary.
- [ ] Verify local browser workflows against both database targets.
- [ ] Reconcile actual FigJam must-haves when board access is available (current Figma tool quota exhausted).
- [ ] Review database inventory against retained workflows; reconcile workspace SQL/workbooks.
- [ ] Implement and test hosted AWS backend path, proxy handling, sessions and packaging after core workflows.

## Known limits

Production database workflow is still blocked by development-only connection guards. Real email, MFA, general private media uploads and production offline synchronization are not established. Service-worker shell/demo tests do not prove production sync. No push, deployment or live database inspection is implied by this record.

User-confirmed deadline: December 3, 2026 at noon Mountain. Preserve current design (confirmed).

## Usage pause

Five-hour allowance reached 0% remaining during active work; all three agents interrupted immediately. Resume only at >=75% five-hour remaining and other limits >2%. Baseline local merge 7220432 includes latest main; 37 PostgreSQL tests plus rollback content, 24 public tests, 34 staff tests and both builds passed. Typed form/admin navigation and browser harness remain in progress and are not release-verified. Supabase preflight discovered missing staff_login_credentials and inquiry_removal_request tables; no shared fixtures or schema mutations performed by this session. No GitHub push.

## Claude session handoff: admin-to-field-form workflow (December 2, 2026, ~5:00 p.m. MT)

Completed before Codex's 6:58 p.m. MT restart. Nothing committed, pushed, merged or deployed.

### Files changed (all uncommitted on `feat/pm-local-integration-20261202`)

| File | Change | Owner / note |
|---|---|---|
| `frontend/staff/src/field.jsx` | Finished the typed-route work started by Codex. This session's fix: the form's initial `type` now comes from the URL, so a direct link or reload of `/staff/field/wash_station` no longer opens the school-fee form. | Codex began it; Claude finished it. |
| `frontend/staff/src/admin.jsx` | Permission-gated `FieldEntryLinks` (shown only with `field.submit`) on the overview and the Submissions header. Container class renamed to `field-entry-links`. | Codex began it; Claude renamed the class. |
| `frontend/staff/src/styles.css` | One new rule (`.field-entry-links`) so the two links sit side by side instead of as full-width bars. No other style touched. | Claude |
| `scripts/test-field-browser.js` | New browser test. Claude added: Back/Forward, the return link, direct-URL open, a failed save keeping the typed values, a Viewer-role permission check, and an existing-project check for the Supabase target. | Codex began it; Claude extended it. |
| `scripts/test-supabase-local.js` | Updated earlier for the independent-reviewer rule. Not changed by this session. | Codex |

### Behavior now verified

- Admin links to `/staff/field/school_fee` and `/staff/field/wash_station` appear only for accounts with `field.submit`.
- Each direct URL and each reload opens the correct form. Back returns to admin; Forward reopens the same form.
- "← Return to staff portal" is on every field page.
- Submissions use the existing `POST /api/staff/field-entries`. A blank fee amount is stored as SQL `null`, not 0.
- A failed submission (simulated 503) shows a message, stays on the form and keeps every entered value; nothing was saved.
- A Viewer sees no links, sees "no permission" on the typed URL, and the API returns 403.
- A different Admin must approve; the submitter cannot approve their own entry. Private notes did not appear in the public feed.
- Standalone notes, private photo uploads and sync are disabled outside demo mode. In connected mode the UI says "Online submission available" or "Connection required"; it does not claim offline saving or sync.

### Tests run (all passed)

| Command | Target | Result |
|---|---|---|
| `npm --prefix frontend/public-site test` | n/a | 24 passed |
| `npm --prefix frontend/staff run test:production` | n/a | 34 passed (run twice) |
| `DATABASE_TARGET=local npm run test:local` | local PostgreSQL | 37 passed, content test passed |
| `node database/aws-handoff/test-local.js` | disposable local DB and `srca_app` role | passed; database and role removed |
| `node scripts/test-field-browser.js` | local PostgreSQL | all checks passed (4 runs) |
| `node scripts/test-supabase-local.js` | shared Supabase `srca_demo` | passed; fixtures removed |
| `node database/aws-handoff/test-supabase.js` | shared Supabase `srca_demo` | passed; fixtures removed |
| `node scripts/test-field-browser.js --supabase` | shared Supabase `srca_demo` | all checks passed (2 runs) |
| `npm run build` | n/a | both builds succeeded |

Supabase tests wrote only fictional, run-marked rows and deleted only those. No reset, truncate or reseed.

### Failures found and fixed

1. The wash-station link opened the school-fee form (stale initial form type). Fixed in `field.jsx`.
2. The first Supabase browser run returned 400 because the test reused the local-only `FIELD_PROJECT_ID`. Test script bug, not an app bug. It now uses `SUPABASE_TEST_PROJECT_ID`, defaulting to `P1`, like the other Supabase test.

### Remaining blockers and unverified work

- Production AWS database access is still blocked by development-only connection guards. Load-balancer HTTPS origin handling, shared sessions and persistent upload storage are not done.
- Offline persistence and sync for the real (connected) forms are not implemented. Only the explicitly labeled demo mode simulates them.
- Real email, MFA and private photo uploads are not established.
- The mobile layout was checked at 390 px width through screenshots only; it has not been tried on a real Android phone.
- Not done in this session: reconciling the FigJam must-haves, the database inventory review, and the hosted AWS backend path.

### Running servers and ports

- `node server.js --local-http` (PID 26174, started 2:55 p.m.) on `127.0.0.1:3000`. It serves the rebuilt `frontend/staff/dist`. Not started by this session; the browser tests use their own temporary servers (ports 3471 and 3472) and stop them.
- PostgreSQL (Postgres.app) on `127.0.0.1:5432`.

### Recommended next task

1. Review and commit these changes on the feature branch (user approval needed to push).
2. Then offline save and sync for the connected forms (priority 3), coordinated with Nolan's review queue.
3. Then the production database path and sessions with Lex.

### Update: review rule, form cleanup, sidebar (December 2, 2026, evening)

User decisions applied: (1) Admins may approve their own field submissions; every other role needs an Admin's approval. (2) Remove confusing form inputs. (3) Add a "Field officer" sidebar section and a clearer back button. This supersedes the earlier "a different Admin must review" rule.

- Server: `local-field.js` (only role `Admin` may review; submitter check removed) and `project-stories.js` (a field story no longer requires reviewer ≠ submitter). The database schema is unchanged; the rule was never enforced in SQL.
- Form (`field.jsx`): removed "Private participant reference" (saved as "Not recorded"); story permission boxes now say "Where is the signed permission kept?"; the disabled photo box is replaced by a plain note outside demo mode.
- Photo upload is NOT working and cannot be until Lex provides persistent private file storage (the `evidence` table only stores a file key). Not built here.
- Tests changed to the new rule: `tests/staff-management.test.js`, `scripts/test-supabase-local.js`, `database/aws-handoff/test-supabase.js`, `database/aws-handoff/test-local.js`, `scripts/test-field-browser.js` (adds an Editor check), `frontend/staff/test/production-flows.test.jsx`. Docs updated and `database/aws-handoff/CHECKSUMS.sha256` regenerated (SQL files untouched).
- Results: public 24 passed; staff 35 passed; local PostgreSQL 37 passed plus content test; handoff fresh-database test, both Supabase integration tests and the Supabase browser test passed; local browser test passed; both builds succeeded.
- Needs a team heads-up: Nolan's and Lex's handoff documents previously said self-approval is denied.

### Branch status and GitHub check (December 2, 2026, evening)

- `origin/main` is at `d4c8933`, which this branch already contains; `origin/Website` has no content this branch lacks. This branch (`feat/pm-local-integration-20261202`) is 11 commits ahead of `main`, so landing it on `main` means a pull request from this branch into `main` (course requirement: merged feature PR). Nothing was pushed or merged.
- The approval-rule change (Admins may approve their own submissions) is a shared-contract change under issue #1's rules; it is recorded in `AGENTS.md` (Current policy decisions) and `STAFF_ADMIN_FEATURES.md`, and still needs to be posted on issue #1 for Nolan, Lex and Cameron.
- Open items from Nolan's `github-review-notes` branch that affect release: Editor CSV export vs requirement #32; draft vs publish-on-save in the website text editor; the dropped 10-entries offline acceptance test; local upgrade needs two schema migrations; VPC template assumes two default-subnet zones; Facebook sign-in unverified; placeholder sign-in wordmark.
- Final retest on this code: all suites passed on local PostgreSQL and the shared Supabase test database (public 24, staff 37, local 37 plus content, fresh-database handoff test, both Supabase tests, browser tests on both databases, both builds).
