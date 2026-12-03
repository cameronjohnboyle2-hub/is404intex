# AWS database handoff status — December 2, 2026

Application source: `e28f086` (`codex/aws-database-integration`). The deployed
Beanstalk application version is `srca-aws-20261202-2` in
`Sr-care-intex-staging-2` (us-east-2). The upload was assembled from this source
with both React sites built in production mode and the root runtime JSON file
included. Future releases should use `npm run package:beanstalk` from a committed
ref, review the ZIP contents, and create a new application version.

Database import used `01-schema.sql`, `02-seed.sql`, and
`03-aws-permissions.sql` in order. `04-verify.sql` passed under `srca_app`.
The private RDS security group permits port 5432 from the Beanstalk instance
security group. Temporary CloudShell database access was removed after import.
Beanstalk resolves `AWS_DATABASE_URL` from Secrets Manager; the instance role's
read permission is scoped to that one secret. The app uses the `srca_app` role
and verifies the RDS TLS certificate with the AWS RDS CA bundle.

Verified:

- Beanstalk version `srca-aws-20261202-2` reached Ready / Green / Ok.
- `TRUST_PROXY_HOPS=2` appears in Beanstalk environment properties.
- `https://www.solomonrca.org/health/db` returned HTTP 200 with
  `{ "database": "ok" }`.
- `npm run test:aws-production` passed all seven local tests.

Still to verify before claiming complete application acceptance:

- Bootstrap the first Admin with approved staff identity and a unique secret.
- Run the Stage 6 sign-in, inquiry, field, review, and public-feed walkthrough
  on the AWS URL with fictional data and role-appropriate accounts.
- Sessions, lockouts, and inquiry rate limits remain process-local; sticky
  sessions support the demo but do not survive instance replacement or provide
  distributed throttling. Photo and receipt uploads remain off until private
  persistent storage is configured. MFA, real email delivery, and production
  offline sync remain separate work.
