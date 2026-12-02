# Combined local review candidate

## Purpose and evidence boundary

This is a disposable local composition of four reviewed PR snapshots. It is not a merged branch, a new Git commit, a deployed build, or production evidence. No team branch was merged or rebased, no other checkout was changed, and no application code from this combined directory was pushed. The existing PR10 branch carries only this report and its sanitized route-smoke output for reviewers.

Candidate directory: `C:\Users\camer\Documents\INTEX\overnight-work\combined-review-candidate`.

The candidate has no `.git` directory by design. Its source manifest is the base plus the exact immutable PR heads below; the report's `runnerCommit` is unavailable and `testedTargetCommit` remains unknown/unverified. Do not interpret any individual PR SHA as the SHA of this combined tree.

## Source manifest and path ownership

The baseline export is `main` at `5377db805a47ac341f8d5ba6b606b840c3e8d483`. Each PR was checked against the PR's changed-file list, exported separately, and overlaid only at paths changed from that same baseline. The actual diff contained additions and modifications only; no deletes, rename conflicts, or unexpected paths were found.

| Reviewed snapshot | Exact head | Paths overlaid | Boundary |
|---|---|---:|---|
| PR10 demo readiness | `d0546613a5d34fba588e6194ebce2e19288a5c02` | 6 | `scripts/demo-readiness.mjs`, `test/demo-readiness.test.mjs`, and `docs/demo-readiness/**` |
| PR11 staff verification | `79ddf4e75a09d22487a3c36982f4072fc379a473` | 21 | Staff package, source, tests, verification docs, and local evidence under `frontend/staff/**` and `docs/staff-field-runtime/**` |
| PR12 public accessibility | `b82ada2d0ac658e8b23319acbddf6d0adee360fa` | 27 | Public-site package, source, browser tooling, docs, and local screenshots under `frontend/public-site/**` and `docs/public-accessibility/**` |
| PR13 staff guide | `e130787032c35957d66699d67f1f6f5071e0320d` | 6 | `docs/staff-guide/**` only |

The composite does not alter root `server.js`, root `index.html`, root package manifests, backend, authentication, schema, or deployment files. It does exercise the existing root Express server with the built public and staff app outputs.

**PR11 snapshot and test-delta history:** the initial composite application snapshot is intentionally pinned to the requested `79ddf4e` commit. The later reviewed PR11 head `7a10aa3ea7fa40ad1d04ab49a5a4abe831a192bf` changes only four files: `frontend/staff/test/mock-staff-server.js`, `frontend/staff/test/production-flows.test.jsx`, `frontend/staff/OVERNIGHT_VERIFICATION.md`, and `docs/staff-field-runtime/HANDOFF.md`. Those four files were exported from the verified head and overlaid in this same disposable candidate; no staff application source, package, or build configuration changed. The new tests were rerun below against the unchanged application code from `79ddf4e`. PR11 is still a draft; if its head moves again, that newer delta is outside this check. PR13's candidate-only Preview retest remains the historical check recorded at `b43404cc455252ff3e5c8e1b240df49a4fef1ee6`; this report does not revise that observation.

## Installs and production build

Locked dependency installation succeeded in the candidate:

```powershell
# From the candidate root
npm ci --no-audit --no-fund

# From frontend/public-site/
npm ci --no-audit --no-fund

# From frontend/staff/
npm ci --no-audit --no-fund
```

The first restricted parallel install attempt ended with npm's `Exit handler never called` error. Sequential installs with network access permitted succeeded: root 91 packages, public 68, staff 90. The install used the three existing lockfiles; package manifests and lockfiles were not edited during verification.

For the production build, inherited `VITE_*` variables were removed without printing their values, then `VITE_PUBLIC_SAMPLE_MODE=false` and `VITE_DEMO_MODE=false` were set. Inquiry and impact-feed endpoints were unset.

```powershell
# From the candidate root, after clearing inherited VITE_* variables
$env:VITE_PUBLIC_SAMPLE_MODE = 'false'
$env:VITE_DEMO_MODE = 'false'
npm run build
```

**Result:** exit 0. Both public and staff Vite production builds passed. The public browser runner also confirmed that the sample-disabled bundle contains neither the lead illustration asset nor the fictional result IDs. Its separate explicitly enabled sample/impact fixture builds are local-only test artifacts, not the production bundle.

The field-shell harness expects separate output folder names, so the following additional builds were made inside the disposable candidate after clearing inherited Vite variables. Production demo mode was explicitly false; the second build loaded the repository's fictional `demo` mode config.

```powershell
# From frontend/staff/
$env:VITE_DEMO_MODE = 'false'
npm run build -- --outDir dist-fontfix-production
Remove-Item Env:VITE_DEMO_MODE
npm run build -- --mode demo --outDir dist-fontfix-demo
```

Both builds passed. Demo output was used only by the field-shell fixture and was not served by the production-mode Express run.

## Tests and route smoke

Commands below were run in the candidate with the indicated working directory. Local browser/fixture commands were run with loopback access enabled after restricted execution could not connect fixture processes.

| Command | Result |
|---|---|
| `npm test --prefix frontend/public-site` (candidate root) | 18 passed |
| `node --test test/demo-readiness.test.mjs` (candidate root) | 7 passed with loopback access: sanitization, target/runner provenance, GET-only fixture, invalid arguments, unreachable origin, and failed checks. The restricted first run failed 2 fixture-dependent cases because its temporary HTTP server could not be reached; the permitted loopback rerun passed all 7. |
| Initial pinned PR11 pass: `npm run test:production` (`frontend/staff/`) | 9 passed against a fictional local HTTP fixture at application snapshot `79ddf4e` |
| Initial pinned PR11 pass: `npm run test:demo` (`frontend/staff/`) | 2 passed using fake IndexedDB |
| `npm run test:field-shell` (`frontend/staff/`) | Passed. Chrome confirmed worker scope/cache behavior and offline shell navigation, plus demo viewport checks at 1440×900, 390×844, and 360×780 with no horizontal overflow. Evidence was generated only in the candidate. |
| `npm run test:e2e` (`frontend/public-site/`) | 12 passed in Chrome. Covers keyboard navigation and visible focus, mobile menu operation/focus, support prefills, staff sign-in route without login, inquiry validation and isolated fictional success/failure, production impact empty state, and fixture filtering/error states. |
| `node scripts/demo-readiness.mjs --base-url http://127.0.0.1:3086 --timeout-ms 5000 --out docs/demo-readiness/reports/combined-candidate-smoke.md` (candidate root) | Exit 0; all 16 anonymous GET route checks passed against the candidate's production-mode Express app. |

For the route smoke, the candidate Express server ran with `NODE_ENV=production`, `HOST=127.0.0.1`, and `PORT=3086`; that port was confirmed free before startup. It served the candidate's built public/staff production assets. The first sandboxed server attempt was unreachable; restarting only the candidate server with loopback permission allowed the probe to pass. The server was stopped after the probe. No login, credentials, POST/PATCH to application routes, external inquiry delivery, database connection/write, shared service, or deployed origin was used. Public/staff browser test writes target only test-owned local fixtures; the inquiry mock consumes and discards its fictional request body.

The sanitized CLI output is [combined candidate smoke](reports/combined-candidate-smoke.md). It correctly reports `runnerCommit: unavailable` and `testedTargetCommit: unknown / unverified` because this source composition has no single commit. The route checks establish local route and shell delivery only. They do not establish identity, permissions, service integration, persistence/read-back, publication, production behavior, or deployment readiness.

## Follow-up: reviewed PR11 test-only delta

The PR11 owner advanced the draft from `79ddf4e75a09d22487a3c36982f4072fc379a473` to `7a10aa3ea7fa40ad1d04ab49a5a4abe831a192bf`. The diff was inspected before export and contained exactly the four test/documentation paths listed above, with no application source, package, or Vite config changes. Only those four files were copied over the existing disposable candidate; the original four-PR manifest and all previously recorded build, public browser, field-shell, and route-smoke evidence remain as recorded.

Reran only these staff suites from `frontend/staff/` after applying that test-only delta:

```powershell
npm run test:production
npm run test:demo
```

**Result:** production tests **13 passed** against the fictional local HTTP fixture; demo tests **2 passed** using fake IndexedDB. This later test execution exercises the `7a10aa3` acknowledgment regressions with the same staff application source/config/package snapshot (`79ddf4e`) used in the original combined build and field checks. It does not claim that the current PR11 application branch or a later branch head was rebuilt or deployed. No test fixture changed the shared database or real consent state.

## Reviewer handoff checklist

- **Integration reviewer:** review each PR's current head and owner-approved scope before integration. PR11 has advanced beyond the tested pin; obtain its latest accepted head and rerun the affected staff checks. Resolve any actual integration conflict with the file owner; this report performs no conflict resolution or merge.
- **Nolan:** confirm real inquiry, field, content, and approved-results service contracts; verify a fictional record's committed write and read-back, staff queue/review, and approved-only public result in the agreed non-production service. Confirm this separately from local mocks and fixtures.
- **Lex:** verify deployed HTTPS sign-in, session/capabilities and server-side authorization, then collect the assigned AWS configuration, VPC/subnet, RDS/Aurora, health, HTTPS, multi-AZ, secret ownership, and cost evidence. No credentials or AWS resources were accessed for this candidate.
- **After approved integration:** rerun the builds and focused tests against the actual merged checkout. Run the anonymous smoke with its runner version recorded separately and, only when the exact target revision is verified, provide that target SHA as the target. Repeat smoke against a deployed origin only after Lex confirms the origin; retain all production, database, permission, and infrastructure claims as pending until their owners supply evidence.

## Exact limits

This local review demonstrates compatibility across the four pinned application snapshots and the specifically reviewed four-file PR11 test/documentation delta in one disposable directory. It is not a complete browser/assistive-technology audit, real-user acceptance, database integration, production authorization test, deployment smoke, AWS evidence, or confirmation that the four PRs have merged. Any later PR11 or other PR head movement is outside this manifest.
