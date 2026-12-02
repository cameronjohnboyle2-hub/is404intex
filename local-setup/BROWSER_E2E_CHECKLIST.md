# Local browser end-to-end checklist — December 2, 2026

## Server restart and development certificate solution — PASS

Restarted the existing local HTTPS application with the current backend. HTTPS remains the default at https://127.0.0.1:3000/. Browser testing used the same Express application and local PostgreSQL through explicit `--local-http` mode on http://127.0.0.1:3001/.

This opt-in mode rejects production, disabled local database authentication, and non-loopback HOST settings; it binds only to 127.0.0.1. It uses its own HttpOnly/SameSite session-cookie name to avoid interfering with HTTPS sessions. HTTPS retains Secure cookies. No certificate was installed/trusted, browser warning bypassed, OS trust changed, or global certificate validation disabled. The browser loaded the app successfully without the prior certificate error.

Both running servers now use the original ignored .env credentials. Temporary process-only browser test credentials were removed by stopping/replacing that test process. No passwords were added to source or .env.

To use this development option later, with the existing local .env and port available:

    PORT=3001 npm run start:local-http

## Public website browser checks

| Existing workflow | Result | Evidence |
| --- | --- | --- |
| Homepage, About, Our Work, Education, Basic needs, Livelihoods, Contact, Privacy navigation | PASS | Pages rendered, internal links/menu operated; direct reloads worked. Privacy remains visibly a client-review draft. |
| Donor, university, business and program inquiry prefill | PASS | Corresponding interests/program selected in the form. |
| Inquiry required fields/contact consent | PASS | Empty submit showed validation; no success state. |
| Inquiry create with multiple interests and giving range | PASS | Browser success; PostgreSQL inquiry, donation+volunteer interests, consent and 500–2499 giving range verified. |
| Impact project map, details and filter | PASS | Database-backed fictional project appeared with generalized Honiara coordinates; Businesses filter correctly showed empty state. |
| Mission/vision public copy | PASS | Staff save/publish appeared on homepage and About after reload. |
| Three program descriptions | PASS | Each was edited/published in staff UI and rendered on its corresponding public program page. |
| Draft privacy and publication | PASS | Saved/previewed draft absent publicly until published; body survived staff reload. |
| Fictional story/photo display | PASS | Reviewed published records appeared; illustration loaded with nonzero natural width and alt text. |
| Individual and linked withdrawal | PASS | Individual story withdrawal retained photo; individual photo withdrawal removed image; parent content withdrawal removed both. |
| Raw image after withdrawal | PASS | Direct browser visit to /api/public/local-photo returned Not Found. |
| Approved aggregate results | PASS | One school-fee and one wash result appeared; private/rejected entries excluded; no private reference/notes shown. |

## Staff portal browser checks

| Existing workflow | Result | Evidence |
| --- | --- | --- |
| Invalid password | PASS | Visible incorrect-credentials error. |
| Admin and Staff sign-in | PASS | Database identities/roles shown; session persisted across refresh. |
| Logout/session invalidation | PASS | Returned to sign-in; another staff tab reload refused expired session. Retested after final backend restart. |
| Dashboard readback | PASS | During fixture run: 3 approved, 2 shareable, 0 pending, correct inquiry count and communities. |
| Inquiry retrieval/details | PASS | Browser-created record visible with all submitted fields and interests. |
| Admin assignment | PASS | Assigned Mele; persisted owner ID, local staff notification preview and authoritative audit actor verified in PostgreSQL. |
| Admin mark responded | PASS | Responded filter/detail survived reload; responder/timestamp verified in PostgreSQL. |
| Admin CSV | PASS (UI + API) | Browser button reported export success; repeatable HTTPS test verified CSV body/formula escaping. Browser download-event collector failed, so file-on-disk receipt was not independently verified. |
| Staff inquiry permissions | PASS | CSV and Mark responded disabled; assignment controls absent. API regression independently returned 403 for restricted operations. |
| Visit create: school-fee and wash | PASS | Submitted via existing connected form; actual PostgreSQL rows and submitter identities verified. No field features were added. |
| Field review approval | PASS | Both Admin and Staff approval worked; reviewer/release timestamps persisted. |
| Private approval | PASS | Approved without public-share consent; absent from public feeds. |
| Field rejection | PASS | Required reason control; Staff rejection and reviewer/reason persisted after reload. |
| Guardian consent validation and cancel | PASS | Missing guardian consent blocked submission; cancel worked; PostgreSQL confirmed no invalid record was created. |
| Search/status filters | PASS | Pending, Approved, Rejected, All entries and inquiry filters worked; search isolated the private wash record. |
| Public results metric/page | PASS AFTER FIX | Fixed existing “Not shared” metric data binding; retest showed 1 while shareable fees/wash were 1 each. No layout/design change. |
| Supported text editing | PASS | Admin exercised community update; Staff exercised all five named text slots. Save, preview, publish, withdraw and reload persisted correctly. |
| Media consent re-review | PASS | Temporarily stale fingerprints disabled publication; checkbox/Record review restored eligibility for both fictional records. |
| Media publish/republish/withdraw | PASS | Both roles exercised supported local controls; publication blocked when parent withdrawn. |
| Private evidence access | PASS (denial) | Existing UI kept evidence restricted; no upload capability claimed. |

## Failed and unavailable workflows

No enabled, connected local vertical slice remained failing after the metric fix and retest.

| Unavailable or excluded workflow | Status/reason |
| --- | --- |
| Actual email delivery, Google/Facebook sign-in | NOT TESTED: remote services prohibited; local preview/password equivalents passed. |
| Arbitrary photo uploads/private storage, new story creation | NOT TESTABLE: existing local implementation supports only two fictional media fixtures; no new features added. |
| Offline synchronization, standalone notes | NOT TESTABLE: existing local UI explicitly disables these disconnected services. |
| Business map records | NOT TESTABLE: no connected business feed; empty filter behavior passed. |
| General public results/pillar content feed | NOT TESTABLE: broader optional feed is unconfigured; existing local approved aggregate and staff results slices passed. |
| Real consent/beneficiary correctness, production identity/MFA | NOT ESTABLISHED by fictional local test data; outside existing local integration scope. |
| OS-level CSV file save | NOT INDEPENDENTLY VERIFIED: browser download-event collection stalled; export UI and server payload checks passed. |

## Database verification and cleanup — PASS

Direct local PostgreSQL queries confirmed the browser actions before cleanup: inquiry owner/responder, interests/giving range; four visit rows (two shareable approvals, one private approval, one rejection), actual submitter/reviewer IDs/reason/release gates; and the six edited text records. Missing guardian consent created zero rows.

Original six content rows, two story/photo rows and two review rows were restored and compared exactly with the private pre-test snapshot. Only the one uniquely identified browser inquiry and four browser visit fixtures (including their dependent test rows/audits) were removed. Publication audit history was retained. No schema DDL/reset/reseed or existing-record deletion occurred. The restored homepage/staff content were rechecked in the browser. Temporary backup is private under /tmp/srca-browser-qa-before.json.

## Automated regression checks — PASS

- 18/18 existing public frontend tests.
- 15/15 local Node integration checks, including guarded HTTP mode and default HTTPS.
- Separate content/media transaction-rollback scenario passed.
- Both React production builds passed; git diff --check passed.

All implementation, browser activity, database work and regression testing stayed on this computer. No GitHub/Supabase/cloud/email/deployment interaction occurred.
