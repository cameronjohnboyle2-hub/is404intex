# Staff guide handoff

## Change summary

- Checkout: `C:\Users\camer\Documents\INTEX\overnight-work\staff-guide`
- Branch: `docs/overnight-staff-guide`
- Base: refreshed `main` at `5377db805a47ac341f8d5ba6b606b840c3e8d483`
- Draft PR: [#13](https://github.com/cameronjohnboyle2-hub/is404intex/pull/13), targets `main`; links [coordination issue #1](https://github.com/cameronjohnboyle2-hub/is404intex/issues/1) and [manager handoff PR #9](https://github.com/cameronjohnboyle2-hub/is404intex/pull/9).
- Initial published guide commit: `162a9b0a1249105fdfc1e7a611727ae29497d8ae`. The current PR head SHA is shown in PR #13 metadata; the following handoff-only commit adds this PR reference.
- Owned paths: `docs/staff-guide/**` only.
- Documents: [Quick start](START_HERE.md), [Workflow guide](WORKFLOWS.md), [Manual validation](VALIDATION.md), and [Operations handover checklist](OPERATIONS_HANDOFF.md).
- No React, server, authentication, API, schema, package, deployment, shared database, or other worker checkout files were changed.

## Source findings

- Current routes: server serves the legacy staff sign-in at `/staff/sign-in` and the React workspace under `/staff/admin` and `/staff/field/`. `/auth/me` returns identity as `{email,name}`; the staff adapter defaults to `/auth/me` and turns absent capabilities into an empty object. The staff interface therefore grants no production actions based on identity alone.
- The app's sign-out calls `POST /auth/logout`, then returns to `/staff/sign-in`. This guide did not enter real credentials or test a real session.
- `frontend/staff/README.md` documents the demo command `npm run dev:demo`, local IndexedDB, fictional seeded content, fail-closed production feeds, and the proposed-but-unconfirmed adapter contracts. The README's endpoint names and payload descriptions remain implementer contracts, not deployed routes.
- The simulated Admin/Editor/Viewer selector only applies when `VITE_DEMO_MODE=true`. Production authorization must be enforced by the server, independently of hidden UI controls.
- The current inquiry UI shows an owner but has no assignment control; it says assignment/notifications are not connected. Marking responded changes tracking status only and sends no message.
- The current content interface includes Save draft, Preview draft, Publish, and Withdraw controls. Publish is consent-gated. Positive publish could not be validated because the available seeded draft is ineligible. A manual Preview draft click blanked the browser twice until reload; see [validation](VALIDATION.md). The staff frontend owner should retest this visible defect.
- The separate PR11 verification handoff reports frontend tests/build and simulated/offline coverage. It does not establish backend writes, production permissions, deployment, sync, or real-user acceptance. Full evidence boundaries are in that handoff at `C:\Users\camer\Documents\INTEX\overnight-work\staff-verification\frontend\staff\OVERNIGHT_VERIFICATION.md`.

## Production dependencies and next actions

- **Lex:** confirm supported deployed sign-in and logout; provide explicit server-issued capabilities; confirm which actions require MFA and the approved recovery method; own secure private media and production field sync details.
- **Nolan:** confirm/deploy the field read and review write contracts and audit fields; inquiry read/update/export plus owner assignment and notifications; content read/edit/publish/withdraw; and the approved-only public results feed. Confirm successful write/read-back and service confirmations before staff rely on them.
- **SR&C account/data owners (names pending):** assign production account/domain owners, approve login/MFA recovery and revocation procedures, identify data backup/restore owner, and provide client staff acceptance.
- **Staff frontend owner:** reproduce the Preview draft blank-screen behavior and confirm whether any demo record can exercise eligible positive publication without altering/fabricating consent. This guide did not change application code.
- **Cameron/project facilitator:** schedule SR&C user walkthrough after the production dependencies and preview defect are resolved. Record actual acceptance and remaining defects.

## Checks in this documentation checkout

- Manually inspected the listed source routes and labels against repository `main` and read the PR11 handoff.
- Ran the explicitly fictional demo at `http://127.0.0.1:4188/staff/admin` with browser-local IndexedDB and documented exact observations in [VALIDATION.md](VALIDATION.md).
- `npm ci --prefix frontend/staff` installed the existing lockfile dependencies into ignored `node_modules` so the local demo could run; no tracked package files changed.
- Did not run the other worker's checks again. No production origin, database, credentials, external inquiry recipient, AWS account, or real staff account was used.
