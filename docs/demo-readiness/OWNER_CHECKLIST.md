# Demo acceptance checklist for Nolan and Lex

**Follow [What Lex and Nolan still need to do](../LEX_NOLAN_DEADLINE_HANDOFF.md) for Thursday.** The local inquiry, field, role, and public-feed steps below now exist on `main` and were exercised in local and Supabase laptop tests. The live AWS run of those steps is still open. Use fictional values only. The read-only smoke CLI never submits or changes records.

## Nolan — inquiry and field data path

1. **Confirm the environment and exact contracts.** Identify the isolated database and API deployment to use. Record the actual inquiry and field-record routes, methods, authentication requirements, request/response schemas, and a safe cleanup approach in the implementation handoff. Do not infer routes from `VITE_*` names or examples in `frontend/public-site/INQUIRY_API.md` and `frontend/staff/README.md`.
2. **Submit one fictional inquiry or agreed fictional field entry.** Use the agreed UI and test environment. Do not use a real person's name, contact details, beneficiary details, receipt, or photo. Capture the redacted request outcome and server/database commit evidence.
3. **Confirm commit before acknowledgement.** Demonstrate that the write committed before the client receives a success response. Capture the application response status and sanitized response shape. Preserve the returned record ID only in the approved team evidence location.
4. **Read the record back.** Query through the agreed application read path and confirm it returns the same record ID and expected safe fields. For a field entry, confirm client ID deduplication on a retry and omit private evidence from list data.
5. **Verify staff pending state.** Sign in through Lex's verified HTTPS deployment. Show the fictional record in the appropriate pending queue and show that the count is derived from the same committed data source. UI fixture counts or an HTML app shell do not satisfy this step.
6. **Review and approve.** Have an authorized reviewer approve the fictional field record, then verify server-authoritative reviewer/time, audit event, consent recheck, and the refreshed pending count. For inquiries, verify assignment/status actions only if their actual server contract has shipped.
7. **Verify approved-only public output.** Confirm only approved, consented, minimized fields appear in the public result/feed. Demonstrate that a pending, rejected, unconsented, or withdrawn record is absent. Do not publish a private name, exact beneficiary location, contact, receipt, evidence, or consent record.
8. **Record evidence and limitations.** Nolan records the actual database read/write/commit evidence, route contract, test record ID in the approved team-only location, and remaining work. No database evidence is included in the public frontend or this report.

**Required evidence to close:** confirmed route/schema contract; successful commit and read-back for the same ID; same-source staff queue/count; authorized review and audit; approved-only public result; sanitized screenshots/log extracts; explicit known gaps. If any step is unavailable, mark it pending and name the owner; do not substitute local demo fixtures.

## Lex — identity, permissions, and deployment evidence

1. Verify the deployed origin and TLS/HTTPS redirect in a browser. Run the read-only probe against that explicitly confirmed origin and save its sanitized Markdown report.
2. Demonstrate sign-in, session refresh across direct nested staff routes, sign-out, and server-side authorization on the deployed environment. `GET /auth/me` returning identity `{email,name}` does not prove capabilities. Confirm the server supplies explicit capabilities and that each API enforces them independently of hidden UI controls.
3. Show public routes, `/staff/sign-in`, staff nested refreshes, and field service worker scope `/staff/field/`. Verify that the worker does not control public pages or staff admin. The probe's 200 HTML staff shells establish delivery only.
4. Save the **full Elastic Beanstalk saved configuration** as required for the course handoff, plus the prescribed **CloudShell VPC and subnet command outputs**. Include the **RDS/Aurora console screenshot** and **merged feature-branch-to-main PR URL**. A Supabase `srca_demo` test database is not graded AWS RDS/Aurora evidence.
5. Record evidence for custom domain and HTTPS health, load-balanced multi-Availability-Zone setup, VPC/subnet layout and non-overlapping CIDR, RDS/Aurora availability, secret ownership through AWS Secrets Manager, backup/restore and health-check state, and monthly cost range with assumptions. Include source/time for each artifact.
6. Identify the account/domain owner at SR&C and the operational owners for secrets, database, backups, and incident response. Never paste secret values into reports or screenshots.

**Required evidence to close:** deployed HTTPS origin and probe report; sign-in/session/authorization evidence; full saved configuration; prescribed VPC/subnet output; RDS/Aurora screenshot; merged PR; health, multi-AZ, secret ownership and cost evidence. Do not change AWS access, infrastructure, secrets, or the database as part of this checklist.

## Shared acceptance record

| Step | Owner | Evidence location | Status |
|---|---|---|---|
| API and data contract confirmed | Nolan | `main` after [PR #15](https://github.com/cameronjohnboyle2-hub/is404intex/pull/15) | Done locally |
| Fictional write committed and read back | Nolan | Local and Supabase laptop tests | Done on the laptop. Repeat on AWS. |
| Staff pending metric comes from committed records | Nolan + Lex | Live AWS walkthrough | Still to do on AWS |
| Review/audit and approved-only public result verified | Nolan + Lex | Live AWS walkthrough | Done locally. Repeat on AWS. |
| Deployed HTTPS/auth and AWS evidence complete | Lex | Course handoff artifacts | Still to do. [PR #15](https://github.com/cameronjohnboyle2-hub/is404intex/pull/15) covers the merged-PR link only. |
