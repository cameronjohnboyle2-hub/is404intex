# Finalization report (December 3, 2026)

Branch: `feat/finalize-admin-photos-20261203` (local, built on the PR #25 checkpoint `5a2d192`). Nothing from this work is on `main`; publishing needs Nolan's fresh permission.

## 1. What was built, in plain words

Elizabeth and her team can now take a photo of a school-fee receipt or a water station on a modest phone, save it even with no signal, and have it reach the office once the phone is back online. An Admin sees the photo and what permission was recorded, approves the report, and can download the photo to use elsewhere. Public photos (projects, businesses, stories, homepage) stay private until an Admin explicitly publishes them, and withdrawing one closes its public address immediately. Projects and businesses can be placed on the public map as a general place only, hidden until someone switches them on. Photos are stored inside the database, so they survive restarts and work on every AWS server.

## 2. Requirement checklist (evidence = automated test unless stated)

| Area | Status | Evidence / gap |
|---|---|---|
| Dashboard pending count and queue link | Done | `frontend/staff` tests; counts refresh after review |
| Submissions: filters, detail, evidence, consent | Done | staff tests; evidence photos shown with recorded permissions (browser pass by Nolan) |
| Approve/reject with reviewer, time, reason; Admin-only; self-approval allowed | Done | `tests/local-server.test.js`, `tests/local-results.test.js` and handoff `test-local.js` (run as the real runtime role) |
| Inquiries: assignment, owner, responded, 5-business-day overdue, Admin-only CSV | Done | `tests/local-server.test.js`, `staff-management.test.js`, handoff test |
| Notification previews vs real email | Partial | Outbox rows are labeled as previews. **No email is delivered**; needs a configured provider and authorized recipients (Cameron/Lex) |
| Website content: private draft, preview, publish, withdraw | Done | `tests/local-site-content.test.js`, `scripts/test-local-content.js` |
| Map administration (details, general place, explicit visibility) | Done (new) | `tests/local-map-admin.test.js`; rounds coordinates to 2 decimals; hidden until switched on |
| Photos in PostgreSQL (BYTEA) | Done (new) | `tests/local-evidence.test.js`, `local-photo-slots.test.js`, `local-homepage-photo.test.js` |
| Upload limits and content validation | Done | non-image, empty, oversized, bad permission, missing guardian tested |
| Consent gates on the image URL itself | Done | withdrawn permission, withdraw, remove, replace tested against the public image address |
| Admin download of any photo (audited) | Done | Editor/Viewer 403 tested; audit row checked |
| Offline photo queue (IndexedDB), honest status labels | Done, browser-verified Dec 3 (desktop preview, fictional data) | Saved a water-station report with a photo while "no signal" was on (photo shrunk 29 KB to 13 KB on the phone); refresh kept the report and photo; going online asked for sign-in; it then showed "Saved to server"; the server holds 1 entry with 1 private WebP photo (5.6 KB); the phone copy was deleted after confirmation; Admin can view and download it (audited); a signed-out request gets 401; image sent as private, no-store |
| Real conflict resolution | **Missing** | the Demo tools card is still a labeled simulation; the server rejects a reused client ID with different content (409) but there is no screen comparing two stored versions |
| Resumable upload | **Not implemented** | an interrupted photo is re-sent from the start (one small file, safe to repeat). This is a retry, not a byte-level resume |
| MFA | Deferred | by Nolan's decision |
| Supabase run | Done (December 3, 2026, with Nolan's permission) | additive migration `20261203_photo_image_bytes.sql` applied to the shared test database (27 → 29 tables); evidence, photo-slot and map tests plus `scripts/test-supabase-local.js` pass against it with `TEST_TARGET=supabase`; run-owned fictional rows removed (verified zero left); no reset or reseed |
| Phone layouts, keyboard focus, first-load size | Partial | responsive CSS in place; not measured with real devices or an automated accessibility tool |

## 3. Five-to-ten-minute demonstration

1. Start: `PORT=3004 node server.js --local-http` and open http://127.0.0.1:3004/staff/sign-in. Sign in as an Admin.
2. Dashboard (30 s): pending count; click through to Submissions.
3. Field App (3 min): top bar → Field App. Tick "Pretend this phone has no signal". Water station report with a photo → Save. Note "Saved on this device / Waiting for connection". Untick; sign in at the prompt; watch it become "Saved to server".
4. Review (2 min): Field submissions → open the new report → see the private photo, the recorded permissions and the Download link. Approve it.
5. Public photo journey (3 min): Website content → Photos → choose a project → upload with a description and the permission box (private draft) → Publish photo → open the public Our Work page / map and show it → Withdraw → refresh: gone; open the old image address: 404.
6. Map (1 min): Website content → Map → set a general place, switch on "Show on the public map".
7. Close with the limits in section 5.

## 4. Setup, migration and tests

- New dependency: `multer` (see `package.json`). Existing `sharp` is reused.
- Existing database: run `database/migrations/20261203_photo_image_bytes.sql` once as the schema owner, then apply the new grants from `03-aws-permissions.sql` (evidence INSERT; photo_image and evidence_image SELECT/INSERT; project and business UPDATE). Fresh installs get everything from 01–03.
- Supabase: `TEST_TARGET=supabase node --test tests/local-evidence.test.js tests/local-photo-slots.test.js tests/local-map-admin.test.js` and `node scripts/test-supabase-local.js` (need the ignored `.env`).
- Local suite: `npm run test:local` (41 pass), `node database/aws-handoff/test-local.js` (disposable database, real non-owner role), `node scripts/test-backup-restore.js` (29 tables, image bytes identical after restore), staff tests `npm --prefix frontend/staff run test:production`, public tests `npm --prefix frontend/public-site test`, `npm run build`.
- Preview restart: `PORT=3004 node server.js --local-http` from the project folder (needs the ignored `.env`; do not commit it).
- Legacy homepage photo files and storage cost: see "Photos stored in PostgreSQL" in `database/aws-handoff/README.md`.

## 5. Limitations, dependencies, owners

- Real email delivery: provider/domain setup (Cameron, Lex). Outbox rows are not proof of delivery.
- Production database connection, proxy/HTTPS, shared sessions: Lex. Sessions and rate limits are per server in memory, so sticky sessions remain required on Beanstalk.
- Photos in the database grow backups; revisit S3 if volume reaches many gigabytes (Lex/Nolan).
- Offline queue was verified in the desktop browser preview only. Not yet checked on a real phone or at phone width (keyboard, first-load size, real network drops).
- Conflict resolution and byte-level resumable upload remain future work.
