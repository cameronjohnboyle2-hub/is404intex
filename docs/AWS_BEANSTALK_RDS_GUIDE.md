# Elastic Beanstalk + RDS click-by-click guide

Written for Nolan (December 2, 2026). Do the steps in order. Nothing here has been run against real AWS yet, so treat "it worked" as unproven until the checks at the end pass.

**Rule:** never paste a password or connection string into GitHub, chat, a screenshot, or a file in this repo.

## 0. What you have

- The zip: `srca-beanstalk-<commit>.zip`. Built from branch `feat/aws-production-readiness` (main's code plus the AWS fixes). Rebuild it any time with `sh scripts/package-beanstalk.sh feat/aws-production-readiness` (commit first).
- The zip already contains the Beanstalk settings (`.ebextensions/01_srca.config`), the RDS certificate download hook, and a `/health` check. It contains **no** passwords.
- The database scripts are in `database/aws-handoff/` (not in the zip; you run them from CloudShell or your laptop).

## 1. Network (one time)

1. AWS Console → top right → pick one **Region** (use the same one for everything; example: US East (N. Virginia)).
2. VPC → Create VPC → "VPC and more". Choose **2 Availability Zones**, **2 public + 2 private subnets**, **1 NAT gateway** (or none if you accept no outbound internet from private subnets; the RDS certificate download needs internet, so keep the NAT or put the app instances in public subnets).
3. IPv4 CIDR must **not** overlap `10.10.0.0/16`. Use `10.20.0.0/16`.
4. Alternative: deploy `cloudformation/vpc-foundation.yaml` (extra credit item; see its README).

## 2. Create the RDS database

1. RDS → Create database → **Standard create** → **PostgreSQL** (not MySQL). Newest 17.x or 18.x.
2. Template: **Free tier / Dev-Test** is fine for the demo (use **Multi-AZ** only if cost allows).
3. DB instance identifier: `srca-db`. Master username: `srca_admin`. Let AWS **manage the master password in Secrets Manager** (or set one and store it in a password manager).
4. Instance class: `db.t4g.micro` or `db.t3.micro`. Storage: 20 GB, **encryption on**.
5. Connectivity: pick the VPC from step 1; **Public access: No**; create a new security group named `srca-db-sg` (we edit it in step 4).
6. Additional configuration → **Initial database name: `srca`**. Backups: 7 days.
7. Create. Wait until the status is **Available**; copy the **Endpoint** (a long `...rds.amazonaws.com` name).

## 3. Create the Beanstalk environment

1. Elastic Beanstalk → Create application: name `srca`.
2. Create environment → **Web server environment**. Name `srca-prod`.
3. Platform: **Node.js** (newest 22 or 20, Amazon Linux 2023). Application code: **Upload your code** → pick the zip.
4. Presets: **Custom configuration** (do not use "single instance").
5. Service role: create new / use `aws-elasticbeanstalk-service-role`. EC2 instance profile: create `aws-elasticbeanstalk-ec2-role` (you add a permission in step 5).
6. Networking: your VPC; **Public IP address: off** if instances are in private subnets; select **both private subnets** for instances and **both public subnets** for the load balancer.
7. Capacity: **Load balanced**, min **2**, max **4** instances, placement across both Availability Zones.
8. Load balancer: **Application Load Balancer**, **Public**. Listeners: add **HTTPS 443** after step 6 (needs a certificate).
9. Health: **Enhanced**. Process → health check path `/health` (already in the config file, confirm it shows).
10. Do **not** add environment properties yet. Create the environment. First deploy will fail health checks until step 4 and 5 are done; that is expected.

## 4. Let Beanstalk reach RDS

1. EC2 → Security groups → open `srca-db-sg` → **Inbound rules** → add: Type PostgreSQL, port 5432, **Source = the Beanstalk instance security group** (named like `awseb-...-AWSEBSecurityGroup...`). Not `0.0.0.0/0`.

## 5. Database secret and instance permission

1. First create the app login (section 7 below) so you know the password, then:
2. Secrets Manager → Store a new secret → **Other type of secret** → **Plaintext**. The whole value is one URL:
   `postgres://srca_app:URL-ENCODED-PASSWORD@YOUR-RDS-ENDPOINT:5432/srca`
   Name it `srca/app-database-url`. (Special characters in the password must be URL-encoded.)
3. IAM → Roles → `aws-elasticbeanstalk-ec2-role` → Add permissions → Create inline policy → allow `secretsmanager:GetSecretValue` on **only** that secret's ARN.
4. Beanstalk → `srca-prod` → Configuration → **Updates, monitoring, and logging → Environment properties** → add `AWS_DATABASE_URL`, source **Secrets Manager**, value = the secret ARN. Apply.
   (Needs a recent platform version; if the console doesn't offer the Secrets Manager source, update the platform version.)

## 6. HTTPS and your domain

1. Certificate Manager → Request public certificate for your domain → DNS validation → add the CNAME it shows at your DNS provider.
2. Beanstalk → Configuration → Load balancer → add listener **443 / HTTPS** with that certificate.
3. Edit the **port 80** listener: action **Redirect to HTTPS 443** (EC2 → Load Balancers → Listeners). The app also redirects as a backup (`FORCE_HTTPS`).
4. DNS: add a CNAME (or Route 53 alias) from your custom domain to the environment URL.

## 7. Create the tables, account-request workflow and app login (run once, in order)

Run from a place that can reach the private database (CloudShell attached to the VPC, or a small EC2 with SSM). From the repo root of this branch, follow `database/aws-handoff/README.md` Stages 2 to 4. The account-request review queue is an additive migration with a separate restricted grant script:

1. Download the RDS CA bundle: `curl -o rds-ca.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`
2. As `srca_admin` (prompts for password): run `01-schema.sql`, `02-seed.sql`, `03-aws-permissions.sql` using `psql` with `PGSSLMODE=verify-full` and `PGSSLROOTCERT=rds-ca.pem`.
3. Set the app password: in `psql` as admin: `\password srca_app`.
4. Verify as `srca_app`: run `04-verify.sql`. It must end with PASS.
5. Create the first Admin: `node database/aws-handoff/bootstrap-admin.js` with `DATABASE_TARGET=aws`, `AWS_DATABASE_URL`, `DATABASE_CA_FILE`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_PASSWORD` (16+ characters) set in your shell only. Then unset them.
6. As the schema owner, apply `database/migrations/20261203_staff_access_requests.sql`, then `database/aws-handoff/05-staff-access-requests.sql`. This creates the pending-review queue and grants the app role the required RLS policies. Confirm requests appear for Admins and only Admins can approve or reject them.
7. Redeploy or restart the environment so the app reconnects.

The scripts refuse to run twice (fresh install only). Never run the old reset scripts.

## 8. Production sign-in configuration

After the custom HTTPS domain is live, set these Elastic Beanstalk environment properties. Use provider applications configured for the deployed domain:

- `GOOGLE_CLIENT_ID` (the sign-in page receives this from the server setting)
- `FACEBOOK_APP_ID` and `STAFF_EMAILS` (comma-separated email allowlist for provider verification)
- `DUO_REQUIRED=true`, `DUO_CLIENT_ID`, `DUO_API_HOST`, and `DUO_REDIRECT_URI=https://YOUR-DOMAIN/auth/duo/callback`
- `FACEBOOK_APP_SECRET` and `DUO_CLIENT_SECRET` sourced from AWS Secrets Manager, not plaintext config or this repository

Use a separate Duo Web SDK application for production, register the exact callback URL, and grant the approved staff group access. Every staff member must be enrolled and allowed by that app. The existing “SR&C Staff Portal – Local” access grant is only for local testing. Duo pending challenges and app sessions are currently held in process memory; sticky sessions support the current multi-instance demo path, but restarts invalidate active sign-ins and do not provide durable shared sessions.

## 9. Checks on the real URL

- `https://YOUR-DOMAIN/health` shows `{"status":"ok"}`; `/health/db` shows ok (means RDS works).
- `http://YOUR-DOMAIN` jumps to HTTPS.
- Public page loads; provider/password sign-in completes Duo for the bootstrapped Admin; submit a fictional account request and review it as an Admin; submit and approve a fictional field entry.
- Anonymous `https://YOUR-DOMAIN/api/staff/inquiries` returns 401.
- Environment health is **Ok**, 2 instances in 2 Availability Zones.

## 10. Evidence for the IS 404 PDF

Custom URL, Beanstalk **saved configuration** (Configuration → Save), CloudShell VPC/subnet output, RDS console screenshot, merged PR URL, health checks, monthly cost range, region justification.

## Known limits (be candid in the presentation)

- Sessions, lockouts and rate limits live in each server's memory. Sticky sessions are on, but a restart signs people out and limits are per server.
- Duo is implemented, but production provider/Duo configuration and enrollment are deployment tasks. Sessions and Duo pending challenges are process-local; sticky sessions do not survive restarts or instance replacement.
- No real email sending or offline sync. Homepage uploads saved on local disk do not transfer to AWS; database image flows need their schema and app-role grants installed before use.
- Real RDS connection is not proven until the deployment works; only fake-AWS production-mode tests passed.
- This branch is based on main. If the feature branch with the field-form and Admin self-approval changes is merged, rebuild the zip from main afterwards. `database/aws-handoff/test-local.js` expects that newer behavior, so it will not fully pass on main-only code.
