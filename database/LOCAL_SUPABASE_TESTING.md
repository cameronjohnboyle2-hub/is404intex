# Local application using Supabase

The ignored backend `.env` now selects `DATABASE_TARGET=supabase`, `ENABLE_SUPABASE_LOCAL_TESTING=true`, `HOST=127.0.0.1` and `FIELD_PROJECT_ID=P1`. Existing password login credentials remain local; the active staff record and permissions come from Supabase on every protected request. This is development testing, not production authentication. The configured PostgreSQL connection uses verified TLS with the supplied CA. React never receives database credentials.

Start the app from the checkout with `npm start` (HTTPS), or `npm run start:local-http` for loopback-only HTTP development. Stop it with Ctrl+C. Restart an already running server to load the saved configuration. The opt-in requires exactly `127.0.0.1` and rejects production mode. Default configuration remains local PostgreSQL when no Supabase opt-in is present; AWS cannot use this development path.

The user approved copying exactly six existing homepage text slots as unpublished drafts. `scripts/prepare-supabase-home-drafts.js` added the associated homepage row and the six drafts without overwriting existing shared records. Nothing was automatically published. No staff, inquiry, photo, story or consent records were copied. Existing shared content remains intact. Fictional local story/photo examples are absent from Supabase, so that example collection is empty; arbitrary shared media management remains outside the implemented prototype.

Field submissions use the existing shared project `P1`; the staff list displays its actual database name. Local PostgreSQL defaults retain `LOCAL-MAP-DEMO-001`. Draft text can be reviewed and published using the existing staff editor.

## Verification

- `DATABASE_TARGET=local npm run test:local`: 29 automated checks passed, plus the rollback-only content/media scenario. Includes development opt-in rejection for production/public binding and verified TLS checks.
- `node scripts/test-supabase-local.js`: local Express against Supabase verified staff login, anonymous denial, logout, public/staff pages, database-backed feeds, draft save persistence, inquiry creation/assignment/response/CSV, and field submission/approval persistence. Its randomly generated password exists only in the test process, never in `.env`.
- The shared integration test uses a separate port (3468), restores the exact original draft values and removes only its uniquely identified fictional inquiry/field records and dependent rows. Content-save audit history remains. Field identity sequences may have gaps after test cleanup; they are never reset.
- The integration check was rerun after correcting test response expectations and PostgreSQL microsecond timestamp handling. Interrupted test fixtures were removed before the successful rerun.
- All test servers started by the agent were stopped afterward, including the older port-3001 server. No new GitHub push or main merge was performed for this switch.

The Supabase integration check writes fictional test records briefly to the shared test database and cleans them afterward. It is intentionally separate from the default local test suite. It validates the configured connection role; it is not proof of a production least-privilege deployment or browser-based end-to-end coverage. Hosted deployment, arbitrary uploads, complete consent management, provider login and real email delivery still require their existing integration work.


## Photo tables (December 3, 2026)

With Nolan's permission the additive migration `database/migrations/20261203_photo_image_bytes.sql` was applied to the shared test database, adding `photo_image` and `evidence_image` (29 tables). Both are empty after testing: the photo/map tests create and remove only their own fictional rows. Nothing was reset or reseeded.
