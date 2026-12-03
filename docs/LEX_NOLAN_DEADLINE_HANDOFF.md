# What Lex and Nolan still need to do

**Use this page.** It replaces the older “still to do” lists in the overnight handoff, the demo-readiness handoff, and the staff-guide handoff.

Checked against `main` at `2e46e89728d045d8b71a647c20d56ab7b404f5c5` on Wednesday, December 2, 2026 (evening). That commit is the merge of [PR #15](https://github.com/cameronjohnboyle2-hub/is404intex/pull/15). [PR #14](https://github.com/cameronjohnboyle2-hub/is404intex/pull/14) is already in that history. [PR #16](https://github.com/cameronjohnboyle2-hub/is404intex/pull/16) copied this same `main` onto `Website`.

**Deadline:** Thursday, December 3, 2026, 11:59 p.m. Mountain Time. Presentations are Friday, December 4.

The app already runs the main workflows on a laptop, including against the shared Supabase test database. Cameron verified that Supabase laptop test on his machine Wednesday afternoon. Nothing in the repo deploys that app to AWS, and production mode currently refuses the database. That refusal is the blocker that has to be lifted before the live site can save an inquiry, sign staff in against the database, or show live content.

Use fictional names and contact details in every test. Keep passwords, database URLs, and secret keys out of GitHub, screenshots, and the PDF.

## Already done

Leave this work alone unless a live test shows it is broken.

- Public site, staff sign-in, staff admin, and field pages are served by one Express app.
- With local staff login turned on, `GET /auth/me` returns the person’s email, name, staff id, role, and a capability list. Admin, Editor, and Viewer are enforced on the server for each protected action. Hiding a button is not the permission check.
- Inquiry save, assignment, response, CSV export, and editor removal requests work locally.
- A field record can be submitted by staff and is approved only by an Admin. An Admin may approve their own submission (policy decision, December 2, 2026); every other role needs an Admin's approval. The public feed includes a field result only when it is approved, the participant consented, public sharing is allowed, and a child record also has guardian consent. Pending, rejected, and unconsented records stay off the public page.
- Staff accounts can be created, edited, deactivated, and deleted locally. Passwords are stored as salted hashes in `srca_demo.staff_login_credentials`.
- The shared Supabase project can be used from a laptop at `127.0.0.1` when `DATABASE_TARGET=supabase`, `ENABLE_SUPABASE_LOCAL_TESTING=true`, and the app is not in production mode. See [local Supabase testing](../database/LOCAL_SUPABASE_TESTING.md).
- The earlier workflow-support migration (`database/migrations/20261202_add_workflow_support.sql`) was applied to Supabase on December 2. Supabase then had 25 application tables. Do not run that migration runner again on Supabase.
- [PR #15](https://github.com/cameronjohnboyle2-hub/is404intex/pull/15) is a feature branch already merged into `main`. That link satisfies the “show one merged feature-branch pull request” item in the IS 404 packet. Put this URL in the PDF: `https://github.com/cameronjohnboyle2-hub/is404intex/pull/15`

## Top blocker: production mode turns the database off

This is the first thing to fix before Elastic Beanstalk can use AWS RDS or Aurora.

`database/connection.js` refuses the database when `NODE_ENV=production`. The Supabase laptop switch also refuses production mode, and it refuses any bind address except `127.0.0.1`. `server.js` mounts the inquiry form, live public content, field review, and staff database login only when `ENABLE_LOCAL_STAFF_AUTH=true` (inquiries also need `ENABLE_LOCAL_INQUIRIES=true`). Turning those switches on in production makes the process exit at startup, because the connection helper throws `Local-only routes cannot run in production` or `Supabase development testing requires non-production mode and HOST=127.0.0.1`.

What that means on Beanstalk:

- A normal production process can boot and serve the static pages.
- The inquiry form, live public stories/results, and staff database login stay off.
- Pointing the app at Supabase or RDS by setting `NODE_ENV` to something other than `production` is the wrong fix. The live site has to stay in production mode and still open RDS.

**Nolan:** add a production database path that uses `DATABASE_TARGET=aws` and `AWS_DATABASE_URL`. Keep the laptop-only Supabase switch unable to run on Beanstalk. Keep row-level security on. The Beanstalk database user should be a limited application user, with rights only on `srca_demo` for the queries the app runs.

**Lex:** load `AWS_DATABASE_URL` from AWS Secrets Manager into the Beanstalk environment. Deploy only after Nolan’s production path is in the same build. Leave `ENABLE_SUPABASE_LOCAL_TESTING` unset on Beanstalk.

Ship that change with HTTPS, staff login, and the existing server-side role checks still on. Another INTEX team published an admin page today before it was locked, and someone got in. Open `/staff/admin` in a private window on the live site and confirm you cannot see inquiries, field records, or staff accounts until you sign in.

## Nolan — still to do

1. **Lift the production database lock with Lex**, as described above. The laptop Supabase test is done. AWS still cannot use that path.
2. **Apply the two newer migrations to Supabase, then all three migrations to RDS.**
   - `database/migrations/20261202_staff_management.sql` — the file and the README still say this has not been applied to Supabase. Before running it, look in the Supabase table list for `srca_demo.staff_login_credentials`. Apply it only if that table is missing.
   - `database/migrations/20261202_inquiry_removal_requests.sql` — same situation. Look for `srca_demo.inquiry_removal_request` first. Editor “ask an admin to remove me from this inquiry” fails until this table exists.
   - On RDS, apply those two plus `database/migrations/20261202_add_workflow_support.sql`. RDS does not have the Supabase copy.
   - The staff migration grants `service_role` only when that Supabase role exists. RDS will not have it. After each apply, sign in as the application user the server will use and confirm it can read and write the new tables. Leave row-level security enabled.
3. **Confirm the IS 402 packet is actually submitted.** This repo does not contain it.
   - Excel normalization workbook: one tab for 1NF, one for 2NF, one for 3NF, plus a separate tab that adds surrogate keys.
   - A full ERD that shows every field and type, and each relationship’s cardinality and optionality. The README diagram is an overview for people. It does not replace that ERD. The FigJam link in the README is the same kind of overview.
   - A PostgreSQL script that creates the full database and loads fictional seed data. The files in `database/migrations/` only add later tables. They are not that create-and-seed script.
   - The app side of IS 402 is in place locally: the server reads and writes PostgreSQL. The live proof is the AWS walkthrough below.
4. **Walk the live site with Lex** using the steps at the bottom. Nolan owns the data result: the inquiry row exists, the field decision is stored, and the public page shows only approved, consented items.

Real email sending, a full offline sync service, and general private photo upload are still unbuilt. Say that plainly in the presentation. They are not excuses to skip the live inquiry and field-approval walkthrough.

## Lex — still to do

The repo has no Elastic Beanstalk or AWS deploy setup. Confirmed missing on this `main`:

- No `Procfile`
- No `.ebextensions/`
- No `.platform/`
- `npm start` runs `node server.js` and does not build the React apps
- Built pages live in `dist/`, and `dist/` is gitignored, so GitHub does not contain them
- No load-balancer HTTPS handling (`trust proxy` is unset)
- No health-check URL

Do these before calling the site live:

1. **Build the frontends on the server before the app listens.** Add a Beanstalk hook or a start step that runs `npm run build` after install. Copy the frontend `.env.example` values into the build environment first, so the public inquiry form posts to `/api/inquiries` and the staff app calls `/auth/me` and `/api/staff/...`. Leave `VITE_DEMO_MODE` off. A demo build would show fictional records and is the wrong artifact for the public URL.
2. **Make sign-in and form posts work behind the load balancer.** Beanstalk terminates HTTPS at the load balancer and talks to the app over HTTP. The app currently treats that connection as plain HTTP, then rejects the browser’s `https://` origin. Until the app trusts the load balancer’s forwarded protocol, staff login, inquiry submit, and staff saves will fail on the live URL even after the database lock is lifted. Mark the session cookie Secure on that HTTPS site. Redirect HTTP to HTTPS at the load balancer.
3. **Keep more than one server from forgetting logins.** Sessions, sign-in lockouts, and inquiry rate limits are stored in memory on one process. The course site is load balanced across more than one Availability Zone. Turn on sticky sessions, or a person who signs in on one instance will look signed out on the next. Mention this limit if the demo uses a single instance.
4. **Add a health check that returns 200.** There is no `/health` route. `/` returns the public page after a successful build, and it returns 503 when the build is missing. Point the Beanstalk health check at a URL that stays 200 when the app is up.
5. **Deploy the locked-down app**, with the production database path from Nolan, Secrets Manager for the database URL, HTTPS, staff password login, and server-side role checks. The password login is the one that loads the staff row and the role. Google and Facebook sign-in still only check an email allow-list and do not attach that database role. Use the password accounts for the live demo.
6. **Collect Prof. Madsen’s IS 404 evidence** (next section) and put the live URL through the walkthrough with Nolan.

MFA is not built. Private media upload and production offline sync are not built. State those gaps in the presentation. Do not turn login off to make the first deploy easier.

## IS 404 evidence for Prof. Madsen

Due Thursday, December 3, 2026, at 11:59 p.m. Mountain Time, with the rest of the project. Lex owns this packet. Supabase is the shared test database. It does not count as the graded AWS database.

- [ ] Custom site URL
- [ ] Proof that HTTP redirects to HTTPS (browser address bar on `https://`, and a request to `http://` that lands on `https://`)
- [ ] Full Elastic Beanstalk saved configuration
- [ ] VPC and subnet command output. Run the commands from the IS 404 instructions in AWS CloudShell. If CloudShell will not open, use Session Manager on an instance in that VPC and run the same commands. Save the full output. The VPC address range must stay off the lab range `10.10.0.0/16`.
- [ ] RDS or Aurora console screenshot showing the database is up
- [ ] Database URL supplied from AWS Secrets Manager, with the value itself left out of the PDF
- [ ] Short note on database roles and grants: which user Beanstalk uses, what it can do in `srca_demo`, and that extra admin rights stay off the application user
- [ ] Diagram of Availability Zones, subnets, load balancer, EC2, database, and the path a request takes
- [ ] Health check, what you do when the environment goes red, and why this region and instance setup were chosen
- [ ] Monthly AWS cost range, with the assumptions (instance sizes, single-AZ vs multi-AZ database, hours left running, data transfer)
- [ ] Two to four sentences on why SR&C can trust the setup, then the security, reliability, and scale features
- [ ] This merged pull request link: https://github.com/cameronjohnboyle2-hub/is404intex/pull/15

Optional extra credit is a CloudFormation template for the base VPC pieces. It is optional. The items above are the required packet.

## Live site walkthrough (Lex and Nolan together)

Do this on the AWS URL after the database lock is lifted and HTTPS is on. Use fictional data only.

1. Visit the public site over HTTPS. Confirm the lock icon, and confirm `http://` sends you to `https://`.
2. In a private window, open `/staff/admin` and `/staff/field/` before signing in. You should get the sign-in page or “Staff services aren’t connected yet.” You should not see inquiry text, field notes, or staff accounts.
3. On the public site, submit one fictional inquiry (made-up name, made-up email, a clear test message).
4. Sign in as Admin A with the staff password form. The new inquiry should be in the staff queue. Assign it if you want to show ownership.
5. Sign in as Admin B, or stay as a second admin account, and submit one fictional field record (school-fee support or a wash station). Set the consent answers to match the story you want to show. A child example needs guardian consent before it can be public.
6. Approve that field record as an Admin. An Admin may approve their own record. An Editor who entered a record cannot approve it; the server returns “Only an Admin can review this submission.”
7. On the public site, confirm the approved, consented item can show up, and confirm a still-pending or unconsented record does not.
8. Sign in as an Editor or Viewer and try an Admin-only action (staff management, or approving a field record). The server should refuse it even if you call the API directly.
9. Sign out. Reload `/staff/admin` and confirm the session is gone.

If any step fails, say so in the submission notes and name who is fixing it. A laptop demo is not a substitute for this live pass.

## Where the older notes went stale

| Older note | What the code shows now |
| --- | --- |
| Nolan still has to build the inquiry, field, and public-feed APIs | Those routes exist and pass local tests. They still have to run on AWS. |
| `/auth/me` returns only email and name | With local staff login on, it also returns `staffId`, `role`, and `capabilities`. |
| Feature-branch merge into `main` is still missing | [PR #15](https://github.com/cameronjohnboyle2-hub/is404intex/pull/15) is merged. |
| Supabase laptop testing is not set up | It is set up, and Cameron verified it on his laptop. Production mode still blocks it, on purpose, until the AWS path exists. |
