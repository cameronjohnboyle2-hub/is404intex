# AWS deployment and database requirements for Lex

This is the entry point for deploying the Website branch, including adaptive field forms. The application uses React, Node/Express, and PostgreSQL. AWS has not been verified against this revision; coordinate the production rollout and retain the current application version and a tested database backup. Do not put credentials, personal records, or database connection strings in GitHub.

## Architecture and configuration

- Public and staff browsers call same-origin Express API routes; the server connects to PostgreSQL. Never place database or service-role credentials in browser code.
- Use private RDS for PostgreSQL or Aurora PostgreSQL-compatible in the agreed VPC. Allow database access from the application security group, encrypt storage, enable automated backups and test restoration. TLS must validate the RDS CA and database hostname.
- Use an owner/administrator connection for migrations and a restricted `srca_app` login for the running service. Store credentials in AWS Secrets Manager and provide `AWS_DATABASE_URL` through the approved Beanstalk secret mechanism. Do not log it.
- Confirm `NODE_ENV=production`, `DATABASE_TARGET=aws`, `DATABASE_CA_FILE`, and the documented proxy/HTTPS settings; inspect `.ebextensions/01_srca.config` and `database/aws-handoff/README.md`. The existing PostgreSQL staff authentication path uses `ENABLE_LOCAL_STAFF_AUTH=true`; `ENABLE_LOCAL_INQUIRIES=true` enables the corresponding server route. These names do not imply that AWS uses a local database.
- Vite `VITE_*` variables are public build-time configuration, not secrets. Verify the public inquiry and staff feed endpoints are same-origin paths and rebuild the frontend with the intended settings before packaging. A running database alone does not connect the frontend or authorize the app.

## Existing AWS database

Confirm the actual Beanstalk environment, current application version, writer database, schema and grants before changing anything. Owner and runtime connections must point to the same intended database. Back up and verify recovery first. Do not run fresh-install schema, seeds or reset scripts on an existing database.

The source-of-truth assessment and ordered legacy upgrade chain are in [Lex's AWS upgrade assessment](docs/LEX_AWS_UPGRADE_ASSESSMENT_2026-12-03.md) and [the AWS database handoff](database/aws-handoff/README.md). Inspect the actual schema first; the assessment reflects a prior export, not proof of the current RDS state. Apply only the missing compatible migrations as owner, in documented order; run `database/aws-handoff/04-verify.sql` as `srca_app` at the documented stage. Resolve discrepancies rather than dropping tables or broadening permissions.

For a **new empty** database only, follow the separate fresh-install procedure in `database/aws-handoff/README.md` for schema, seed, permissions, verification, and admin bootstrap. The base schema does not itself install the adaptive capture migration below.

## Adaptive field form creation

The complete migration, prerequisites, runtime verification SQL, rollout and rollback instructions are in [adaptive capture AWS enablement](docs/adaptive-field-capture/ENABLE_ON_AWS.md). The additive, seed-free migration is `database/migrations/20261202_adaptive_field_capture.sql`. It introduces `srca_demo.capture_template`, `capture_template_version`, `capture_record`, and `capture_metric`.

1. Keep `ENABLE_ADAPTIVE_CAPTURE` unset or `false`. Confirm the base Website schema, `srca_app`, staff authentication, and audit prerequisites described in the enablement guide.
2. Apply the capture migration as schema owner on staging first; the guide provides the `psql` command. Test a second application on staging and stop on errors. Do not apply a fresh schema or demo seeds to an existing RDS database.
3. As `srca_app`, run the runtime-role checks in the enablement guide. Confirm all four tables have RLS, the expected SELECT/INSERT/UPDATE grants and corresponding policies, no DELETE/TRUNCATE, and no public or anonymous access. Confirm the documented base table types and audit contract.
4. Deploy the matching app revision with capture off and test `/health`, `/health/db`, public pages, staff sign-in, inquiry and legacy field flows. Confirm capture endpoints return 404 when disabled.
5. After migration and verification pass, set `ENABLE_ADAPTIVE_CAPTURE=true` in the intended Beanstalk environment and confirm healthy instances. Keep `CAPTURE_VOICE_MODE=off` unless separately approved and configured.
6. Using fictional private test data, verify Admin create/edit/draft/publish, field catalog and offline sync without duplicates, review by a different Admin, metrics, and denied access for anonymous and Viewer users. Verify existing workflows and that private records cannot appear on the public site.

Rollback: turn capture off and confirm capture endpoints return 404; roll back the app version if needed. Preserve the additive tables and records. Follow the full guide for offline-device limitations and avoid destructive database rollback after new data is in use.

## Release checks and limitations

- Verify the actual deployed commit and artifact, RDS target, migrations/checksums, role permissions, health, and test results; report failures and untested workflows without secrets.
- Test inquiry save, staff access, staff roles, review and consent, public results, uploads, and notifications end to end. Email delivery, MFA, production storage, offline sync and live AWS readiness must not be claimed unless verified on the actual release.
- The prior local and shared Supabase tests used fictional data; they do not prove RDS migration or live AWS functionality. Shared Supabase is a separate test environment and should not be reset or treated as AWS production.
- Confirm that public-facing demo data and draft privacy language are suitable for the intended audience before release. Keep SR&C ownership, least privilege and project handoff requirements in view.
