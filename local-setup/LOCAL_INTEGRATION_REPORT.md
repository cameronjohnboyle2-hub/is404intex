# Local integration report — December 2, 2026

## Scope and preservation

Worked on the current Website checkout using only local JavaScript/React, Node/Express and PostgreSQL. Read the supplied Downloads handoff, AGENTS.md and README files. The user's narrower instructions supersede document proposals to inspect GitHub, use Supabase, expand field sync/media features, or change schema. No remote services, Git fetch/push/merge/PRs, schema DDL, dependency downloads, or credential-file changes were performed. Existing uncommitted work was preserved. Subagents owned inquiry, content/media and QA files; the lead owned shared server/results integration.

## Completed existing slices

- Connected the existing staff Public results page/dashboard to GET /api/staff/public-results. Both established local roles receive results.read. The frontend adapter defaults to this route only in the already-enabled local field test mode.
- Results query reads actual approved, released, shareable local PostgreSQL entries and checks participant/guardian flags. It omits private notes, participant references, evidence and specific community/site details. Results remain explicitly fictional test records, not verified beneficiary counts.
- Field review readback now includes approval timestamp/publication state. Submission/review/retry tests verify database writes, audit records and private-vs-shareable filtering without adding field features.
- Public inquiry POST now verifies exact same-origin protocol/host and limits submissions to 10/address/15 minutes with bounded in-memory tracking. Existing contact, consent, support-interest and local-preview writes remain transactional.
- Existing Admin assignment/respond/CSV operations verified end-to-end through HTTPS and PostgreSQL; assignment lists/validation now restrict recipients to active established Admin/Staff roles. Staff reads work; Admin-only mutations/export remain denied to Staff.
- Local authentication mode blocks remote identity-provider API calls and applies a same-origin browser content policy, including remote SDK/font blocking. Password login, database-backed identities/capabilities, secure cookies and session logout were verified. Logout and protected mutations require the exact same origin.
- Invalid content publish timestamps return validation errors instead of server failures. Unsupported media route keys (including inherited JavaScript object names) return 404. Existing draft/publish/withdraw and consent gates were verified; no general CMS/media features added.

## Repeatable checks and results

Run from the repository root with the existing ignored local .env and local PostgreSQL running:

    npm --prefix frontend/public-site test
    npm run test:local
    npm run build

Final results: 18/18 existing frontend tests; 8/8 Node integration tests (including the full HTTPS server suite); content/media integration scenario passed; both React production builds passed. The intentional notification failure logged by inquiry tests is expected and proves rollback.

Coverage includes inquiry persistence/multiple interests/consent, invalid input, same-origin denial, rate limiting, outbox-failure rollback, role denials, assignment/respond/audits, CSV formula escaping, logout, result privacy/filtering, retry/conflict behavior, draft privacy, stale publish conflicts, linked withdrawal, unreviewed/withdrawn consent and raw image denial.

Router tests use an outer PostgreSQL transaction and savepoints, then roll back all writes. The full-server test starts its own loopback HTTPS process with random process-only credentials for the existing fictional roles and cleans only its uniquely identified inquiry/audit/outbox/interests. No existing data is deleted or reseeded. API tests accept only the loopback server's self-signed certificate within that test request; they do not alter browser or OS trust settings.

## Browser verification limitation

Attempted a separate local browser session on port 3448. Available in-app browser refused the local certificate with net::ERR_CERT_AUTHORITY_INVALID; a Chrome browser connector was unavailable. No security warning was bypassed. Therefore these checks prove HTTP/API/database integration and frontend builds/contracts, not completed browser click-through coverage. A user must resolve/trust the local certificate or manually accept the browser warning before browser-based form/button verification can continue. The temporary browser-test server was stopped; the pre-existing port-3000 user process was left untouched.

The existing port-3000 server must be restarted by its owner to load changed Node modules. Frontend build artifacts have been rebuilt. Test-only passwords were not written to .env or source.

## Outstanding items within the constraints

- Browser click-through tests remain blocked by certificate trust. API coverage does not substitute for visual/UI verification.
- Supported text slots and the two fixed fictional media records are the extent of the existing local CMS backend. General story/photo creation, upload/private storage, richer consent records, offline sync and arbitrary project selection require broader work and are outside this request.
- Email remains a local preview outbox; no delivery is attempted. Google/Facebook sign-in and remote fonts are blocked in local database mode; browser system-font fallbacks apply.
- Authentication uses the existing two-role policy and in-memory sessions/rate limits. Restart invalidates sessions. Production MFA/provisioning/recovery/multi-instance sessions remain outside local integration.
- Public impact map currently serves eligible project records; a business feed is not implemented. No new business feature was introduced.
- The existing approximately 2.7 MB illustration remains; no design or asset changes were made.
- No schema or remote decisions were made. Any future schema change, remote integration or broadened feature work needs the user's explicit authorization.

## Follow-up browser verification

The certificate blocker documented above was resolved with explicit loopback-only development HTTP mode; HTTPS remains the default. Browser tests and PostgreSQL reconciliation are now complete for the connected local slices. See [BROWSER_E2E_CHECKLIST.md](BROWSER_E2E_CHECKLIST.md) for per-workflow results, the fixed private-results metric, exact data restoration and deliberately unavailable services. The earlier browser limitation and “server needs restart” notes are historical and superseded by that checklist.
