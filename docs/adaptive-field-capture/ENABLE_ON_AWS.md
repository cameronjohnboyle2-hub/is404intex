# Adaptive capture AWS enablement

This is the Lex deployment handoff for the Node/Express server and PostgreSQL runtime. Capture remains disabled unless its server property is exactly `true`; public routes and Website staff permissions do not enable it.

## Release dependency

The pinned Website `database/connection.js` supports local and the approved loopback Supabase test path. It does not yet accept `DATABASE_TARGET=aws`, and the pinned migration runner accepts only `local` or `supabase`. Lex must land or confirm the approved AWS staff/database/auth path before enabling capture. Keep `NODE_ENV=production`, `DATABASE_TARGET=aws`, the Secrets Manager injected application connection, and verified TLS. Do not route AWS through the local target or copy Lex deployment changes into this feature branch.

## Migration and verification

On an authorized RDS connected host, after the Website schema, `srca_app`, and application authentication path exist, configure libpq services through the approved secret mechanism. `srca-rds-owner` must target the intended RDS database with `sslmode=verify-full` and the RDS CA. `srca-rds-app` must use the limited application role for verification and smoke checks. Keep secret values out of shell history, command output, console evidence, and Git.

From the integrated repository root, Lex applies the migration as the owner:

```sh
psql -X -v ON_ERROR_STOP=1 --dbname='service=srca-rds-owner' --file=database/migrations/20261202_adaptive_field_capture.sql
```

Reapply the same command once in staging to verify idempotency. The migration uses one transaction, a five second lock timeout, a feature advisory transaction lock before catalog checks/DDL, schema-qualified `IF NOT EXISTS`, and pre-existing object checks. It creates no staff, template, or capture data. Incompatible columns, named constraints, indexes, RLS, policies, or effective grants abort instead of rebuilding objects. It changes only the four `srca_demo.capture_*` tables; it does not modify Website's checksummed AWS handoff files or existing grants and policies.

Verify as the runtime role with `psql -X --dbname='service=srca-rds-app' -v ON_ERROR_STOP=1`:

```sql
BEGIN READ ONLY;
SELECT current_database(), current_user,
       to_regclass('srca_demo.staff') AS staff,
       to_regclass('srca_demo.project') AS project,
       to_regclass('srca_demo.audit_log') AS audit;

WITH expected(name) AS (
  VALUES ('capture_template'), ('capture_template_version'),
         ('capture_record'), ('capture_metric')
)
SELECT e.name, c.oid IS NOT NULL AS present, c.relrowsecurity AS rls,
       has_table_privilege(current_user, c.oid, 'SELECT') AS can_select,
       has_table_privilege(current_user, c.oid, 'INSERT') AS can_insert,
       has_table_privilege(current_user, c.oid, 'UPDATE') AS can_update,
       has_table_privilege(current_user, c.oid, 'DELETE') AS can_delete,
       has_table_privilege(current_user, c.oid, 'TRUNCATE') AS can_truncate
FROM expected e
LEFT JOIN pg_namespace n ON n.nspname = 'srca_demo'
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = e.name
ORDER BY e.name;

SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'srca_demo'
  AND tablename IN ('capture_template', 'capture_template_version',
                    'capture_record', 'capture_metric')
ORDER BY tablename, cmd, policyname;
COMMIT;
```

All four tables must be present with RLS, and `srca_app` must have SELECT, INSERT, and UPDATE only. Confirm the matching action policy on every table and no `anon`, `authenticated`, `service_role`, or PUBLIC table access. Also verify `srca_demo.staff.staff_id` is text, `srca_demo.project.project_id` remains text, and `srca_demo.audit_log` matches the application's existing text `audit_id`, text `actor_staff_id`, timestamptz `occurred_at`, and text `details` contract. Capture uses no project foreign key and does not join the legacy field metrics.

## Enable and disable

After staging has passed disabled, enabled-before-migration, migrated, role-denial, exactly-once retry, private review, and Website smoke checks, set this exact Elastic Beanstalk backend environment property on every environment:

```dotenv
ENABLE_ADAPTIVE_CAPTURE=true
```

Roll out the setting, confirm all instances are healthy, and verify allowed and denied capture routes on each instance. Unset or any value other than the exact string `true` disables capture. To disable, set `ENABLE_ADAPTIVE_CAPTURE=false` or remove the property and roll out again. Capture tables and private records remain in place; the application returns capture 404s while Website routes continue to serve normally.

Keep optional voice off on AWS unless Lex has separately approved the provider, consent, and Content Security Policy path. Manual entry remains available. A warmed authorized field screen may continue to save privately while offline, but it cannot learn a server flag or permission change until reconnecting; uploads are rechecked by the server before sync. A cold offline reload requires online sign-in because the browser cannot safely discover whether the server feature flag is enabled.
