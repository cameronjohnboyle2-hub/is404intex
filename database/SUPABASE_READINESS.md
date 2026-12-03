# Current handoff update — December 2, 2026

The missing staff-login credentials and inquiry-removal-request migrations were applied after successful fresh local PostgreSQL testing and a rollback dry run against Supabase. The shared schema now has 27 application tables, all with RLS enabled. Existing records were preserved. The new removal-request table grants SELECT/INSERT/UPDATE to the backend service_role and denies browser roles; the credentials migration supplies its existing backend grants. No existing staff passwords were copied or changed.

The handoff’s local Express/Supabase integration check passed login/anonymous denial, pages/feeds, private draft persistence, inquiries/assignment/response/CSV, both field types, retry deduplication, independent review, consent filtering and logout. Run-owned fictional fixtures were cleaned up. See [AWS handoff](aws-handoff/README.md) and [test evidence](aws-handoff/VALIDATION.md). Earlier 25-table/pending-migration statements below are historical. Production AWS application integration remains a separate, documented gate.

## Applied update — December 3, 2026

The #9 public impact-map work added a generalized location and explicit visibility flag to `srca_demo.business`. The additive migration passed a rollback-only Supabase dry run, was applied to the shared test schema, and passed a focused project/business feed check with all fictional rows rolled back. Local PostgreSQL and Supabase business-map column definitions and constraints match. Existing business rows remain hidden by default. No photos were exposed; Lex's persistent media storage and an approved public image route remain prerequisites. AWS is not connected or verified by this update.

# Database readiness and integration handoff

**Current local runtime:** The user subsequently authorized using Supabase from the loopback development server. See `LOCAL_SUPABASE_TESTING.md` for the active configuration and verified workflows. The earlier statements below about local-only runtime rejection describe the previous state; the new explicit development opt-in permits only this approved project, non-production mode and HOST=127.0.0.1. Production/public hosting remains blocked by this prototype path.

## Applied update — December 2, 2026

The user explicitly authorized updating the shared Supabase test schema. Migration `database/migrations/20261202_add_workflow_support.sql` added the three missing support tables in one verified transaction. Supabase now has 25 application tables. Existing columns, constraints, indexes, sequences, views, functions and triggers match the local schema (ignoring PostgreSQL 18's separate NOT NULL catalog entries). RLS remains enabled on all 25 hosted tables. Existing tables, policies and grants were preserved; no existing application rows were modified or local rows imported.

The new tables deny PUBLIC, anon and authenticated access. The existing backend `service_role` receives SELECT/INSERT on field details and notification previews, and SELECT/INSERT/UPDATE on media reviews. This is preparation for the existing workflows, not a new direct-browser API or email delivery system.

Verified TLS uses the supplied CA through the ignored `DATABASE_CA_FILE` setting; the certificate is stored in the ignored `.localhost-tls` directory. Passwords remain in the ignored backend `.env`. The local server's database target and local-only authentication guards were not changed.

Run `node scripts/migrate-supabase-support.js` only against the original 22-table baseline for a rollback dry run; `--apply` commits after validation. The migration intentionally refuses reruns or unexpected schema drift. Do not rerun it on the already updated database. Before applying, the runner saves catalog-only evidence in ignored `.local-backups`; this is not a backup of application data.

## Verification of the applied migration

- Rollback dry run passed before applying; schema and effective role checks passed again before commit.
- A fresh connection confirmed 25 tables and matching columns, non-NOT-NULL constraints, indexes, sequences, views, functions and triggers.
- RLS is enabled on every hosted application table. Existing policies and grants were unchanged. anon/authenticated SELECT checks were denied on all three new tables; service_role SELECT checks passed.
- An isolated service_role media INSERT/UPDATE/read test passed. Its transaction was rolled back and the test row's absence was confirmed. All three new tables remained empty.
- Database connection unit tests: 5/5 passed. This does not establish hosted frontend end-to-end readiness; authentication, backend deployment and fixture coupling remain as described below.

## Compare the live databases

1. In the intended Supabase project (`lverszixphezoppnqipl`), open Connect and copy the **session pooler** PostgreSQL URI into `SUPABASE_DATABASE_URL` in the ignored backend `.env`. Use the actual supplied hostname, username, and an encoded database password. The connection helper accepts the direct host `db.lverszixphezoppnqipl.supabase.co`, or a `*.pooler.supabase.com` host with username `postgres.lverszixphezoppnqipl`. Other projects and URI query parameters overriding the host, user or port are rejected. The project web URL and anon API key are not PostgreSQL credentials.
2. If required by the provider certificate chain, download the database CA certificate and set `DATABASE_CA_FILE` to its local path. Verification is always enabled for hosted connections.
3. From `srca-local`, run `node scripts/check-database-schema.js`. This reads catalogs only. Exit 0 means compared structures match, 1 means differences, and 2 means the comparison could not finish. It compares tables, RLS flags, columns/types/defaults/nullability, constraints, indexes, policies, sequence definitions, views, functions/procedures, non-internal triggers, and relation/column/schema/function/schema-specific default grants. It does not compare application rows, sequence current values, role memberships, global default grants, custom type definitions, extensions, or storage/auth configuration. Catalog visibility depends on the connected role; matching output is not proof that all effective privileges or deployment settings match. Owner/grantor role names and PostgreSQL-version formatting can cause expected differences.
4. Review differences with the team and prepare additive migrations. Do not drop the three local tables: the prototype routes use them. Either approve equivalent hosted support tables with RLS and server-role permissions or replace those workflows before removing them. Run the comparison again after approved migrations.

## Connection switch for the integration agent

`database/connection.js` exports `createPool()` and `connectionOptions()`. Set `DATABASE_TARGET=local`, `supabase`, or `aws`; the selected URI comes from `LOCAL_DATABASE_URL`, `SUPABASE_DATABASE_URL`, or `AWS_DATABASE_URL`. Hosted connections use verified TLS. Keep these values on the backend only. Queries continue to use qualified `srca_demo` names.

At this review, `server.js` creates the staff pool through this helper with `{ localOnly: true }`, and `local-inquiries.js` uses the helper for its local safety check and pool creation. Recheck these call sites before switching targets; defining this helper alone does not enable hosted application workflows. Their local-only authentication and development safety boundaries intentionally remain enforced. Merely setting `DATABASE_TARGET=supabase` will fail clearly for these prototype routes. The integration agent must wire finalized hosted routes to `createPool()` without `localOnly`, using real authentication/authorization and an appropriate backend database role. Do not enable local staff testing as the hosted authentication system. RLS must stay enabled; test permissions using the deployed server role, not only the database owner.

## Hosting before AWS

GitHub Pages serves the React static frontend; it cannot run Express or hold PostgreSQL credentials. Deploy the Express backend to a Node-capable service and point it to Supabase PostgreSQL. The frontend must use that backend's HTTPS URL. The current same-origin checks and cookie sessions require a deliberate cross-origin/session configuration or a same-origin proxy; simply pointing Pages at this backend is insufficient. Local upload storage, in-memory sessions, notification previews and prototype consent handling also need deployment decisions. Keep private uploads private.

Later, a finalized backend using `createPool()` can select `DATABASE_TARGET=aws` and an AWS RDS/Aurora PostgreSQL URI supplied through Secrets Manager. The additive support-table migration above was approved and applied. Further shared schema changes still require authorization. Existing local-only routes still reject hosted operation; do not remove those boundaries as a database configuration shortcut.

## Local verification

Run `node --test tests/database-connection.test.js` for socket-free checks of target validation, project selection, TLS configuration after pg parses the URI, secret-safe errors, and schema-difference reporting. A local catalog snapshot can be checked with `node -e "require('./scripts/check-database-schema').snapshot('local').then(s => console.log(Object.fromEntries(Object.entries(s.schema).map(([name, rows]) => [name, rows.length])))).catch(() => { console.error('Local snapshot failed'); process.exitCode = 1; })"`. This uses a read-only transaction and never connects to Supabase.
