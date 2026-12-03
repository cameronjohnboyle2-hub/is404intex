# Local logical backup and restore proof

This bounded check uses the current 27-table `database/aws-handoff` schema. It does not back up, restore, reseed or change application records in the database configured by `LOCAL_DATABASE_URL`. That connection is used solely to administer two newly created, uniquely named local databases.

Run from the repository root:

```sh
node scripts/test-backup-restore.js
```

Use an ignored local environment file for `LOCAL_DATABASE_URL`. Its host must be loopback, and its administrator must be able to create/drop databases. Never put a database password in command arguments or paste it into logs. The script supplies tool credentials through child-process environment variables and suppresses raw tool diagnostics.

Set `PG_BIN` to an absolute directory containing compatible `pg_dump` and `pg_restore` executables if necessary. Without it, the script prefers `/Applications/Postgres.app/Contents/Versions/latest/bin`, then PATH. Tools must support the running server version; a tool-version failure needs matching tools, not weaker database protections.

## What the script proves

1. Create separate source and target databases with random `srca_restore_source_*` and `srca_restore_target_*` names using `template0`; neither name may equal the configured database.
2. Install `01-schema.sql` and `02-seed.sql` only in the new source. Add fictional staff, inquiry and pending school-fee records. No passwords or credentials are seeded; no global `srca_app` role is created or modified.
3. Create a custom-format logical archive with `pg_dump --schema=srca_demo --no-owner --no-acl` and restore only to the new target with `pg_restore --exit-on-error --no-owner --no-acl`.
4. Compare all 27 tables, column metadata, constraints, indexes, RLS flags, sequence definitions and sequence values. Compare row counts and SHA-256 fingerprints of canonically ordered JSON rows for every table. Read back the inquiry/field fixtures and compare the next generated value for every sequence on both disposable databases.
5. Close connections, remove both databases and delete the temporary archive in `finally`, including after failure. The temporary directory is mode 0700 and the archive is mode 0600. Cleanup failure causes a failed exit status; it must be investigated rather than treated as success.

Only PASS output establishes successful restore evidence. Counts and comparison outcomes are printed; row contents, password hashes and connection strings are not.

## Execution record — December 2, 2026

The final `node scripts/test-backup-restore.js` run completed with exit status 0 against local PostgreSQL. JavaScript syntax checking also passed.

```text
PASS: 27 tables; columns, constraints, indexes, RLS flags, sequence definitions/state, all-row fingerprints and core sample reads match.
PASS: 10 restored sequences continue identically. Configured application database was neither dumped nor restored.
Cleanup complete: disposable source/target databases and private temporary archive removed.
```

Earlier attempts failed under sandbox network restrictions or during archive tooling; each database-creating attempt reported successful cleanup. The final script dumps only `srca_demo` and clears inherited libpq `PG*` configuration before supplying its explicit local connection settings. In particular, an empty `PGSERVICE` is not passed: libpq can interpret it as a request for an unnamed service. No failure was bypassed by changing the configured application database, turning off RLS or modifying any shared data.

## Limits and operations handoff

This is a local logical-archive restore test, not an AWS RDS/Aurora snapshot restore or a production disaster-recovery test. It does not configure scheduled backups, retention, encryption at rest, offsite storage, recovery objectives or production ownership. Test those separately on an isolated restore target before claiming production readiness.

`--no-owner --no-acl` deliberately excludes ownership and grant restoration. Cluster-wide roles are outside a normal per-database dump. This test installs no runtime-role policies from `03-aws-permissions.sql`; it compares the source's actual schema/RLS state, not production role authorization. After a real recovery, review and reapply the correct role/grant/policy configuration and verify with `04-verify.sql` using the limited application login.

A logical SQL archive does not include `.local-uploads`, object storage, Supabase Storage/Auth, secrets, DNS, application builds or session state. Back up persistent files and infrastructure configuration through their own approved procedures. The test's data is fictional, most retained tables are empty, and same-host/same-server success does not certify cross-version AWS compatibility. Database sequences may advance during the disposable verification; the configured application's sequences are untouched.
