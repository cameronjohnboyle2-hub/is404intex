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
- On `main` at `5377db805a47ac341f8d5ba6b606b840c3e8d483`, Preview draft blanked the browser twice during the original fictional-demo walkthrough. Source has `isDemo` referenced in the preview caption without reading it from context, which is the candidate's correction.
- The staff frontend owner's **unmerged PR11 candidate** at `b43404cc455252ff3e5c8e1b240df49a4fef1ee6` was retested in a separate candidate-only clone on December 2. Preview opened, closed, and reopened with the draft copy visible at 1440×900 and 390×844. The fictional draft's Publish button remained disabled because guardian consent was missing. No seed, consent, or publication state was changed. See [validation](VALIDATION.md).
- The candidate result is not evidence that main contains the fix or that production is accepted. PR11 remains an open draft; its owner must complete review/merge. After it reaches main, rerun the preview and consent checks on main, then verify the deployed staff workflow with Lex/Nolan's live services and obtain staff acceptance. Positive publication remains untested.
- Current `Save draft` is an explicit action and there is no draft autosave. A content item is shown as saved only after the service call returns confirmation. On HTTP 401, the staff context clears the protected snapshot and session and shows the session-expired state; edits held only in the editor are not preserved by an autosave. The guide now tells staff to avoid assuming an unconfirmed edit was saved and to ask the service owner for the approved recovery step.
- The separate PR11 verification handoff reports frontend tests/build and simulated/offline coverage. It does not establish backend writes, production permissions, deployment, sync, or real-user acceptance. Full evidence boundaries are in that handoff at `C:\Users\camer\Documents\INTEX\overnight-work\staff-verification\frontend\staff\OVERNIGHT_VERIFICATION.md`.

## Production dependencies and next actions

- **Lex:** confirm supported deployed sign-in and logout; provide explicit server-issued capabilities; confirm which actions require MFA and the approved recovery method; own secure private media and production field sync details.
- **Nolan:** confirm/deploy the field read and review write contracts and audit fields; inquiry read/update/export plus owner assignment and notifications; content read/edit/publish/withdraw; and the approved-only public results feed. Confirm successful write/read-back and service confirmations before staff rely on them.
- **SR&C account/data owners (names pending):** assign production account/domain owners, approve login/MFA recovery and revocation procedures, identify data backup/restore owner, and provide client staff acceptance.
- **Staff frontend owner / PR11 owner:** finish review of [draft PR #11](https://github.com/cameronjohnboyle2-hub/is404intex/pull/11), merge the `isDemo` preview correction through the normal review path, then verify the preview and disabled missing-guardian-consent gate on updated main. Do not change or fabricate demo consent to force a positive publish.
- **Lex and Nolan:** after the code correction reaches main, verify production sign-in/capabilities and the content service's confirmed save/publication behavior in their approved environment. Production acceptance is pending.
- **Cameron/project facilitator:** schedule the SR&C staff walkthrough after code and service readiness; capture the participant's role, fictional workflow, expected and observed results, outcome, and owner using the [client acceptance record template](CLIENT_ACCEPTANCE_RECORD.md). No client staff member has followed this guide yet.

## Checks in this documentation checkout

- Manually inspected the listed source routes and labels against repository `main` and read the PR11 handoff.
- Ran the explicitly fictional demo at `http://127.0.0.1:4188/staff/admin` with browser-local IndexedDB and documented exact observations in [VALIDATION.md](VALIDATION.md).
- Installed locked dependencies into the separate candidate clone with `npm ci --prefix frontend/staff`; ran its fictional demo with `npm run dev:demo -- --port 4189 --strictPort` and manually checked Preview open/close/reopen plus the missing-guardian Publish block in Chrome at 1440×900 and 390×844. Candidate-only; no automated candidate tests/build were rerun.
- Updated the guide so session-expired and save-error recovery does not imply unsaved draft edits persist. The client acceptance template is blank; no client acceptance is claimed.
- `npm ci --prefix frontend/staff` installed the existing lockfile dependencies into ignored `node_modules` so the local demo could run; no tracked package files changed.
- Did not run the other worker's checks again. No production origin, database, credentials, external inquiry recipient, AWS account, or real staff account was used.
