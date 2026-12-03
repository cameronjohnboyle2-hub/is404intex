# Nolan to Lex database AWS configuration handoff

Read this entire file before provisioning or importing. This is a fresh-installation package for the current SRCA Express/React application. It is not a full Supabase backup, an AWS deployment, or proof that production application integration already works.

## Instructions to Lex's AI

Act as Lex's AWS/database setup assistant. Inspect the checked-out code and this folder first. Preserve existing databases and secrets. Execute the stages below in order; stop on any failed command. Never bypass a failure by disabling TLS, RLS, authentication or server permissions. If you lack AWS access, give Lex the exact console steps and commands for the current stage, then verify his result. Do not report success until the application workflow checks pass on the actual AWS URL.

Keep a record of engine/version, region, database name, endpoint, migration filenames/checksums, application commit, verification output and unresolved blockers. Never put passwords, full connection strings, password hashes or beneficiary records in that record, GitHub, screenshots, shell arguments, chat or logs. Report completed stages separately from untested stages.

## What is included

| File | Purpose |
|---|---|
| `01-schema.sql` | Complete 31-table application schema, keys, constraints, indexes and sequences; RLS enabled on every table |
| `../migrations/20261203_business_map_visibility.sql` | Additive upgrade for existing databases: generalized business map location and explicit public visibility; new installs already receive these fields from `01-schema.sql` |
| `../migrations/20261203_photo_image_bytes.sql` | Additive upgrade for existing databases: `photo_image` and `evidence_image` tables that hold the actual image bytes (BYTEA) plus MIME type, size and SHA-256. New installs already receive them from `01-schema.sql`. Run once as the schema owner, then re-run `03-aws-permissions.sql` equivalents (SELECT, INSERT only on both tables; INSERT on `evidence`) and `04-verify.sql` |
| `02-seed.sql` | Three pillars, one unpublished intake project, one legacy text page and six unpublished text slots |
| `03-aws-permissions.sql` | Dedicated `srca_app` login, explicit table/sequence grants, backend-only RLS policies |
| `04-verify.sql` | Checks actual runtime privileges/RLS and exercises rollback-only staff, credential, audit and field writes |
| `bootstrap-admin.js` | Creates a new Admin with the application's scrypt password format; refuses to overwrite existing accounts |
| `manifest.json` | Required tables, permissions, sequences, project ID and source baseline |
| `test-local.js` | Builds a disposable local database and tests real Express workflows using the limited login |
| `test-supabase.js` | Locally running Express against the shared Supabase test database; unique fictional fixtures and targeted cleanup |
| `VALIDATION.md` | Actual test evidence and limitations |

All commands below run from the Git repository root. Set `HANDOFF=database/aws-handoff` in your shell. Files 01–03 are ordered **new-installation** scripts, not repeatable repair scripts. They deliberately stop when the schema/role already exists. Do not run the old base/reset scripts or reapply the older migrations after installing this consolidated schema. Future changes need individual additive migrations.

For an existing database created from an earlier handoff, first take the agreed backup and compare its schema. Then apply `database/migrations/20261203_business_map_visibility.sql` once as the schema owner. The change adds four columns and two validation checks to `srca_demo.business`; existing businesses default to `map_visible=false` and remain unpublished on the public map. `04-verify.sql` checks the fields. Do not set visibility until SR&C approves a generalized label and location and published public details exist.

No existing Supabase data is copied. Existing private evidence/files and Supabase Auth/Storage are not migrated. The current app uses Express password sessions and PostgreSQL; copying the database does not create Supabase services in AWS. All 29 tables are retained for current compatibility; unused historical features are not populated. Do not drop tables without checking the code and course deliverables.

## Upgrading an existing database (field details, consent and audit changes, Dec 3 2026)

A **fresh** AWS install needs nothing extra: `01-schema.sql` already contains these changes. Only a database that was created from the earlier scripts (or the shared Supabase test database) needs the migrations. Run them as the schema owner, in this order, after taking a backup (`pg_dump --schema=srca_demo`):

1. `database/migrations/20261203_field_entry_detail.sql` — renames `local_field_test_detail` to `field_entry_detail` (no data copied; keeps rows, retry keys `client_id`/`request_hash`, row-level security and grants). It stops with a clear message if a different table already uses the new name. It leaves a temporary view with the old name so servers still running old code keep working during the rollout.
2. `database/migrations/20261203_consent_model.sql` — extends `consent` for reports and evidence (purpose, origin, supersede, withdrawal) and records old yes/no checkboxes as labeled `legacy_checkbox` rows. Nothing is invented: no subject, guardian reference or date. **Public totals drop to only reports with a recorded permission to share.**
3. `database/migrations/20261203_field_consent_views.sql` — the single eligibility rule (`report_consent_state`, `field_entry_consent_status`, `public_field_activity`) and `SELECT` grants to `srca_app` (if that login exists).
4. `database/migrations/20261203_audit_activity_index.sql` — indexes for the Admin Activity log.
5. Deploy the new application code to every server.
6. Later: `20261203_field_entry_detail_drop_compat.sql` removes the temporary old-name view once no server runs old code.

Rollback (only before relying on new-only data): `..._field_consent_views_rollback.sql`, then `..._consent_model_rollback.sql` (removes the report/evidence consent rows; legacy ones can be regenerated), then `..._field_entry_detail_rollback.sql`. All migrations are safe to run twice.

Verify with `04-verify.sql` as `srca_app` (it now also checks the consent view and that `audit_log` stays insert/select only). `node scripts/test-migration-upgrade.js` proves the upgrade, rollback and fresh-install match on disposable local databases.

## Permanent deletion (Admin feature, Dec 3 2026)

A **fresh** install already has everything (`01-schema.sql`, `03-aws-permissions.sql`, `04-verify.sql`). An **existing** database needs one more migration, run as the schema owner after a backup, **before** the new application code is deployed:

1. `database/migrations/20261203_permanent_deletion.sql` — adds two small tables (`deleted_field_report`, `deletion_confirmation`) and grants `srca_app` (and Supabase `service_role`, if present) only the extra `SELECT`/`DELETE` rights the feature needs on the tables listed in `manifest.json`. `audit_log` stays `SELECT`/`INSERT` only. Safe to run twice.
2. Run `04-verify.sql` as `srca_app`. It now expects `DELETE` on exactly those tables and still refuses `UPDATE`/`DELETE` on `audit_log`.
3. Deploy the new code to every server.

Rollback: `database/migrations/20261203_permanent_deletion_rollback.sql` drops the two tables and removes the `DELETE` rights. It **cannot restore records that were already deleted**; only a database backup can. Proof: `node scripts/test-deletion-upgrade.js` (old schema -> migrate twice -> new `04-verify.sql` passes as `srca_app` -> rollback -> old `04-verify.sql` passes again).

What the feature does and does not erase is in `docs/PERMANENT_DELETION_REPORT_2026-12-03.md`.

## Upgrading Lex's existing RDS database (assessment of Dec 3 2026)

Lex's schema export (27 tables, no data, no grants) was compared with this folder's fresh install. The complete, ordered, rehearsed upgrade chain is in `docs/LEX_AWS_UPGRADE_ASSESSMENT_2026-12-03.md`. Short version, as the schema owner, after a backup, **before** the new application code is deployed:

1. `20261203_business_map_visibility.sql`
2. `20261203_photo_image_bytes.sql`
3. `20261203_field_entry_detail.sql`
4. `20261203_consent_model.sql`
5. `20261203_field_consent_views.sql`
6. `20261203_audit_activity_index.sql`
7. `20261203_permanent_deletion.sql`
8. `20261203_runtime_grants_upgrade.sql` (rights the earlier handoff did not give `srca_app`)
9. `04-verify.sql` as `srca_app`; deploy the matching application; later `20261203_field_entry_detail_drop_compat.sql`.

Never run `01-schema.sql`, `02-seed.sql` or `03-aws-permissions.sql` on that database. Proof: `node scripts/test-lex-upgrade.js` (disposable databases only).

## Stage 1 — Provision AWS PostgreSQL

1. Choose **RDS for PostgreSQL** or **Aurora PostgreSQL-Compatible** (not MySQL). Select a supported major version compatible with the source PostgreSQL 17 schema; this package's executed local test uses PostgreSQL 18.6. Lex must verify the selected AWS version with 01–04; do not claim AWS-version certification from the local test.
2. Use the agreed AWS region/VPC. The repository's `cloudformation/vpc-foundation.yaml` covers foundational networking only. It does not create the database or Beanstalk app. The VPC must not overlap `10.10.0.0/16`.
3. Place the database in private subnets, with public access off. Allow TCP 5432 inbound from the Beanstalk **instance security group**, not the internet. Use a private management host/SSM tunnel for setup; CloudShell must have connectivity into that VPC to reach a private endpoint.
4. Enable storage encryption and automated backups with a documented retention period. Save the master/admin credentials securely. Use the cluster writer endpoint for Aurora.
5. Create a dedicated application database named `srca` using the provisioning administrator. Do not run 03 against a shared multi-application database: it revokes PUBLIC CONNECT/TEMP on the current database and PUBLIC CREATE on the public schema.
6. Install a PostgreSQL client compatible with the target version. Download the official RDS CA bundle for the region and validate the certificate/hostname. Do not use `rejectUnauthorized:false`, `sslmode=disable` or `no-verify`.

Official references: [RDS PostgreSQL TLS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html), [RDS CA bundles](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html).

## Stage 2 — Import schema and initial configuration

Set non-secret connection parameters for the management connection. Replace the examples with the actual endpoint, admin username and local CA file path:

```sh
export PGHOST='YOUR_DATABASE_WRITER_ENDPOINT'
export PGPORT='5432'
export PGDATABASE='srca'
export PGUSER='YOUR_PROVISIONING_ADMIN'
export PGSSLMODE='verify-full'
export PGSSLROOTCERT='/absolute/path/to/rds-ca-bundle.pem'
HANDOFF=database/aws-handoff
psql -X -W -v ON_ERROR_STOP=1 -c 'SELECT current_database(), current_user, version();'
psql -X -W -v ON_ERROR_STOP=1 -f "$HANDOFF/01-schema.sql"
psql -X -W -v ON_ERROR_STOP=1 -f "$HANDOFF/02-seed.sql"
psql -X -W -v ON_ERROR_STOP=1 -f "$HANDOFF/03-aws-permissions.sql"
```

`-W` prompts for a password; do not embed it in a command. Use an approved secret source for noninteractive execution. Table ownership stays with the provisioning administrator, not `srca_app`. The schema export omits Supabase owners/grants and contains no Supabase role references.

Set a unique strong password for the runtime login interactively as the provisioning administrator:

```sh
psql -X -W
```

Inside psql:

```text
\password srca_app
\q
```

The runtime login has no password until this step. It must not receive administrator role memberships, table ownership, BYPASSRLS or schema CREATE privileges. Do not grant all privileges to make a route pass.

The RLS policies allow the trusted Express backend to access the rows its workflows require. They do **not** implement per-staff permissions: Express must authenticate and authorize each request. Never expose `srca_app` credentials to browsers, users, mobile bundles or a public SQL API. No default grants are installed for future tables; new migrations must add reviewed grants/policies explicitly.

## Stage 3 — Verify as the real application login

```sh
export PGUSER='srca_app'
psql -X -W -v ON_ERROR_STOP=1 -f "$HANDOFF/04-verify.sql"
```

This must finish with PASS. It inserts fixtures only inside a rolled-back transaction. Sequence gaps after verification are normal; never reset sequences to remove them. This check requires `srca_app` itself, not the administrator or an owner connection.

The initial project is `AWS-FIELD-001`. It is hidden/unpublished and is only an intake configuration, not a claim of real impact. Set `FIELD_PROJECT_ID=AWS-FIELD-001` initially. Review actual program/project assignments before real field use. Current public maps/results may be empty until approved, consented records exist; do not publish fictional examples just to fill the page.

## Stage 4 — Supply the database secret and bootstrap staff

Create a Secrets Manager secret containing the **plain PostgreSQL connection URI as its entire secret value**, unless the deployment implements explicit JSON-key extraction. URI-encode the username/password components. The URI must use `srca_app`, the writer endpoint, port 5432 and database `srca`. Do not use the master account.

Configure Beanstalk's `AWS_DATABASE_URL` environment variable with Secrets Manager as the source and that secret ARN as its value. Use a platform version supporting this integration. Grant the EC2 instance-profile role `secretsmanager:GetSecretValue` for this secret only, plus the required KMS decrypt permission if a customer-managed key protects it. A raw ARN in a plain-text environment variable will not become a connection string automatically. Refresh/redeploy environments after rotation and verify new connections.

Include the public AWS CA bundle in the deployed artifact at a known path and set `DATABASE_CA_FILE` to its absolute runtime path. This file is a public certificate bundle, not a private key. Preserve certificate verification in `database/connection.js`.

From a trusted Node-capable management environment with the repository dependencies installed (`npm ci`), supply the AWS URI through a secret environment injection and set:

```text
DATABASE_TARGET=aws
AWS_DATABASE_URL=<injected secret; do not paste into chat or shell history>
DATABASE_CA_FILE=<absolute path to AWS CA bundle>
BOOTSTRAP_ADMIN_EMAIL=<approved staff email>
BOOTSTRAP_ADMIN_NAME=<approved staff name>
BOOTSTRAP_ADMIN_PASSWORD=<unique secret of at least 16 characters>
```

Run `node database/aws-handoff/bootstrap-admin.js`. Remove the `BOOTSTRAP_*` variables immediately afterward; they are not Beanstalk runtime settings. Run it twice with separate credentials if two Admins are needed for the independent-review demonstration. The script creates accounts only and never resets an existing account. No default password is shipped.

References: [Beanstalk secret environment variables](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/AWSHowTo.secrets.env-vars.html), [instance-profile secret permissions](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/AWSHowTo.secrets.IAM-permissions.html).

## Stage 5 — Application integration and deployment configuration

**Do not declare the website live until the deployed commit and acceptance checks are confirmed.** The current backend has an explicit production AWS database path, database-backed staff sign-in, health checks, Duo Universal Prompt, and HTTPS proxy handling. This database package alone does not prove a deployed environment works; inspect the exact commit and configure provider credentials and URLs in Beanstalk.

1. Keep the Supabase testing path restricted to non-production `127.0.0.1`. Never route AWS through `localOnly:true`, and never set production to development to evade configuration checks.
2. The legacy `ENABLE_LOCAL_STAFF_AUTH=true` and `ENABLE_LOCAL_INQUIRIES=true` flags currently mount PostgreSQL-backed staff and inquiry routes in AWS. Confirm the deployed code does not enable laptop-test credential prefill in production.
3. Set `TRUST_PROXY_HOPS` to match the actual Beanstalk proxy chain, restrict instance ingress to the load balancer, and verify external HTTPS origin checks, CSRF, and Secure/HttpOnly cookies.
4. Sessions, Duo pending challenges, lockouts and inquiry rate limits are process-local. Sticky sessions support a time-limited demo path but do not survive replacement/restarts and do not provide distributed throttling. Use shared storage before relying on durable multi-instance authentication.
5. Build/package both frontends and verify the artifact contains their built assets or a build hook. `npm start` alone does not build them. Keep Beanstalk's `PORT` binding and HTTPS termination configuration correct.
6. Homepage uploads saved under `.local-uploads/simple-site` are not migrated by SQL and will not persist across disposable instances. The database photo/evidence flow has separate schema and grants; verify those are installed before enabling it. Real email delivery and production offline sync remain separate capabilities.
7. Configure `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `STAFF_EMAILS`, `DUO_REQUIRED=true`, `DUO_CLIENT_ID`, `DUO_API_HOST`, and the HTTPS `DUO_REDIRECT_URI` in Beanstalk. Put `FACEBOOK_APP_SECRET` and `DUO_CLIENT_SECRET` in Secrets Manager. Use production provider applications and a production Duo Web SDK application/group; local provider configuration and “SR&C Staff Portal – Local” access do not carry over.
8. Account request review requires `database/migrations/20261203_staff_access_requests.sql` followed by `database/aws-handoff/05-staff-access-requests.sql` as the schema owner. Bootstrap at least one Admin before accepting requests; only Admin routes can approve or reject.

Intended backend environment after the AWS integration fix:

```text
NODE_ENV=production
DATABASE_TARGET=aws
AWS_DATABASE_URL=<Secrets Manager-injected URI>
DATABASE_CA_FILE=<absolute runtime CA path>
FIELD_PROJECT_ID=AWS-FIELD-001
HOST=0.0.0.0
ENABLE_LOCAL_STAFF_AUTH=true   # current legacy mount flag; inspect if refactored
ENABLE_LOCAL_INQUIRIES=true   # current legacy mount flag; inspect if refactored
ENABLE_SUPABASE_LOCAL_TESTING=false
DUO_REQUIRED=true
GOOGLE_CLIENT_ID=<production OAuth client ID>
FACEBOOK_APP_ID=<production Facebook app ID>
FACEBOOK_APP_SECRET=<Secrets Manager-injected secret>
STAFF_EMAILS=<comma-separated approved provider email allowlist>
DUO_CLIENT_ID=<production Duo Web SDK client ID>
DUO_CLIENT_SECRET=<Secrets Manager-injected secret>
DUO_API_HOST=<production Duo API host>
DUO_REDIRECT_URI=https://<custom-domain>/auth/duo/callback
```

Never include `LOCAL_DATABASE_URL`, `SUPABASE_DATABASE_URL`, development password hashes or bootstrap credentials in the production ZIP. Configure the public inquiry and staff Vite endpoint variables from the existing frontend `.env.example` files; use same-origin `/api/...` endpoints and disable `VITE_DEMO_MODE` and public sample mode before building. Vite values are baked in at build time; backend environment changes alone cannot fix a previously built frontend.

## Stage 6 — Required acceptance on the AWS URL

- Anonymous access to staff APIs returns 401; private staff data is absent from unsigned-in pages.
- Admin sign-in works, refresh retains its session, and sign-out revokes it.
- Submit one uniquely identified fictional public inquiry; confirm it appears in staff inbox and in PostgreSQL. Assign it, mark responded and export as allowed by the current role policy.
- Submit school-fee and wash-station entries; confirm the configured project, submitter and pending status persist. Retry the same client ID and confirm only one row exists.
- Only an Admin can approve. An Admin may approve their own submission; an Editor cannot approve anything (403). Reviewer and timestamp persist. Pending/private/unconsented entries never appear in public results, and private notes/references never leak.
- Edit a draft; confirm it stays private until publication. Verify withdrawal removes the public record.
- Test across instances/restarts if shared sessions are claimed. Confirm all database connections verify TLS and use `srca_app` rather than the master login.
- Record the exact application commit and database scripts used. Save sanitized results and tell Nolan which checks passed or failed. Do not send a real notification email as a test without recipient authorization.

## Failure handling and future updates

Each numbered SQL file is transactional and should be run with `ON_ERROR_STOP=1`. If 01 fails, inspect whether `srca_demo` already existed; do not drop it. If 02/03 fails after earlier stages committed, inspect that stage and prepare a scoped fix; do not rerun the entire bundle. A pre-existing cluster-wide `srca_app` role requires manual ownership/grant review; do not delete or reuse it blindly.

`permission denied`/RLS failures: confirm exact login, table operation, schema USAGE, sequence USAGE and matching policy; never disable RLS or give the app superuser rights. TLS failures: inspect endpoint/CA and certificate chain; never bypass verification. Field FK failures: confirm FIELD_PROJECT_ID exists. Missing relation: confirm database, schema and script order. Production startup refusal: address Stage 5, not the schema.

The application role is intentionally allowed to delete staff only; protected-delete logic and other roles remain enforced in Express. It cannot delete audit/inquiry/field records. Test cleanup uses a separate administrator connection. For existing production databases, use reviewed incremental migrations, take a backup, test restore, apply in a controlled window and rerun role verification. Avoid copying test rows or replaying this new-installation seed against real data.


## Photos stored in PostgreSQL (December 3, 2026)

Photos are stored as bytes inside the database, so they survive restarts and work the same on every Elastic Beanstalk instance (no local disk, no S3 needed).

- **Tables:** `photo_image` (public-page photos, linked to `photo`) and `evidence_image` (private receipts and site photos, linked to `evidence`). Each row keeps the bytes, `image/webp`, byte size and SHA-256. Alt text, consent and publication status stay on the existing `photo`, `consent` and `content` rows.
- **Limits:** uploads up to 6 MB; decoded images up to 40 million pixels; stored copy resized to at most 1600 px on its longest side, re-encoded as WebP (strips EXIF/GPS) and at most 2 MB. Up to 5 private photos per field entry.
- **Size and cost:** a typical stored photo is 50–250 KB. 1,000 photos is roughly 100–250 MB of database storage and is included in every database backup and snapshot. Because images live in the database, list queries never select the bytes; images load only from dedicated endpoints. Budget RDS storage and backup size for photos; revisit S3 if volume grows into many gigabytes.
- **Backup and restore:** `node scripts/test-backup-restore.js` dumps and restores a disposable database and proves the image bytes match byte for byte.
- **Privacy:** evidence images are visible only to the uploader and Admins; downloads are Admin-only and audited. Public photos are served only while publication, permission and project gates all pass, with `Cache-Control: private, no-store` so withdrawal takes effect immediately.
- **Legacy homepage photos:** a homepage photo saved before this change is a private file under `.local-uploads/simple-site/` on the server that took the upload. It is still served (and never deleted) until an Admin uploads a replacement, which goes into the database. On Elastic Beanstalk these files will not exist (nothing is copied from laptops), so upload the homepage photo again after deploying.
- **Runtime role:** `srca_app` gets SELECT and INSERT only on the two image tables, INSERT on `evidence`, and UPDATE on `project` and `business` (map administration). It cannot update or delete image bytes.
- **Verified:** `node database/aws-handoff/test-local.js` creates a disposable database, installs 01–03, runs `04-verify.sql` as the real `srca_app` login, and then drives Express as that role through evidence upload, retry, Admin download, project-photo upload, publish, public image and withdrawal.


## Optional fictional demo content (Dec 3 2026)

For a demo-only database, after the upgrade, the owner may run (in order, each safe twice) `../migrations/20261203_public_impact_map_locations.sql`, `..._public_home_hero_default.sql`, `..._public_demo_field_results.sql`. They add fictional map pins, the default homepage headline and 13 fictional approved results. Never run them on a database with real records.
