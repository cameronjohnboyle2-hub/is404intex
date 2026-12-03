# Database handoff validation — December 2, 2026

## Source and scope

- Latest fetched main: `d4c8933` (VPC foundation documentation); merged locally into the existing website integration branch at `559aa04`.
- Application baseline includes the existing local website editing commit `df11fd1`. The handoff supports that code and the older main workflows; those website features are not implied to be present on remote main.
- Schema exported **without rows, owners, grants or credentials** from configured local PostgreSQL, reconciled against current Supabase catalogs and current route queries. All 27 tables are retained for compatibility. Supabase-specific ACLs are replaced with explicit AWS runtime grants/policies.
- Numbered SQL scripts form a consolidated **fresh installation**, not an upgrade/reset for an existing database. SHA-256 checksums accompany this folder.

## Fresh local PostgreSQL — PASS

Command: `node database/aws-handoff/test-local.js` from repository root, with an ignored local database configuration.

Executed on PostgreSQL 18.6 / Postgres.app. The test created a uniquely named disposable database, installed 01–03, then connected as the actual `srca_app` non-owner login and ran 04. It exercised the real Express application using that role. The configured existing local database was not reset or reseeded.

Verified:

- Schema, constraints, indexes, sequences and minimal seed install from scratch.
- Every table has RLS enabled; runtime login has no elevated attributes, memberships, table ownership, schema CREATE, database CREATE/TEMP or unlisted table permissions.
- Runtime SELECT/INSERT/UPDATE policies and sequence USAGE work; SQL verification writes roll back.
- Secure Admin bootstrap creates two separate staff identities with hashed credentials.
- Password login, anonymous access denial, public/staff pages and current content/project/inquiry/staff collections.
- Inquiry save, assignment, response and CSV; content draft persistence.
- Both school-fee and wash-station submissions; identical client retry returns the same saved record.
- Self-approval denied; approval by the other Admin persists; public result summaries omit private notes.
- Logout invalidates the session.
- Test server, disposable database and test-created cluster role removed afterward.

The first test attempt used an incorrect test URL `/api/staff/staff`; corrected to the actual `/api/staff/users`. The full corrected run passed. There was no application fix hidden in that correction.

## Shared Supabase compatibility — PASS

Before testing, preflight confirmed two missing tables: `staff_login_credentials` and `inquiry_removal_request`. The corresponding existing migrations were first tested inside a rolled-back shared transaction, then committed as additive changes. Staff sequence/default and unique-email index were installed as specified by the staff migration. Browser roles remain denied. The removal-request table received backend-only SELECT/INSERT/UPDATE grants. No existing application records or passwords were copied/updated.

Fresh read-only catalog comparison after the change:

```json
{"localTables":27,"supabaseTables":27,"structuralDifferences":[]}
```

Compared tables, columns/defaults/nullability, keys/checks/FKs, indexes, sequence definitions, views, functions and non-internal triggers. Ignored PostgreSQL 18's separately cataloged NOT NULL constraints and expected local-vs-hosted RLS/ACL differences. Every shared application table retains RLS. This does not compare all row contents, effective role memberships, global defaults, storage providers or production identities.

Command: `node database/aws-handoff/test-supabase.js` with the local server bound to `127.0.0.1`, development opt-in and verified TLS to the approved shared project.

Verified local Express authentication/anonymous denial, pages/feeds, isolated private draft read-back, inquiries/assignment/response/CSV, both field types, retry deduplication, Admin self-approval (Editors denied), public-sharing/guardian consent gates and logout. The server stopped and the run-owned fictional records were removed. Existing content drafts were not modified. Sequence gaps are expected; no sequence reset was performed.

This shared check uses the configured backend database connection, not a new AWS srca_app login; the actual restricted AWS-role behavior was exercised in the fresh local database above.

## Final review and limitations

Independent read-only agent review found no material schema/grant/instruction blocker. JavaScript syntax and whitespace checks passed. No AWS environment was accessed, database deployed, secrets created or GitHub push performed.

**Still required on AWS:** run 01–04 against the chosen engine/version, bootstrap authorized accounts, complete README Stage 5 production backend/proxy/session/build/storage integration, then execute acceptance checks on the AWS URL. No claim of AWS readiness, MFA, real notification delivery, production offline sync, durable shared sessions or arbitrary persistent private uploads is made by these database tests. Existing local media-fixture workflows are intentionally not seeded with fake consent.

## Update — December 3, 2026 — public map business fields

- Added four business map fields and location/visibility constraints to `01-schema.sql`. `04-verify.sql` now requires all four. Existing database upgrades use `../migrations/20261203_business_map_visibility.sql`; existing business rows remain hidden by default.
- Fresh-install test: `node database/aws-handoff/test-local.js` passed using a disposable local database and actual non-owner `srca_app` role; database and role were removed.
- Supabase migration: rollback-only preflight passed, then the additive migration applied to the shared test schema. The focused map integration test passed and rolled back all fictional project/business/content fixtures. The full handoff Supabase workflow also passed and cleaned up its run-owned fixtures.
- Local map route test confirms published projects and businesses with published text appear, while unpublished project/business text remains hidden. Public frontend unit, browser, and build checks also passed.
- Limitation: this does not add business profile editing in the staff UI, persistent media storage, map-photo delivery, or a production AWS endpoint. Do not claim those are complete.
