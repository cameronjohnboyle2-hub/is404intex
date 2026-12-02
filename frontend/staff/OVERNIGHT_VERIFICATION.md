# Staff verification handoff

## Scope and revision

- Checkout: `C:/Users/camer/Documents/INTEX/overnight-work/staff-verification`
- Branch: `feat/overnight-staff-verification`
- Base: `main` at `5377db805a47ac341f8d5ba6b606b840c3e8d483`
- Verification and implementation commit: `d39d336dbfe87b2042af5469d0ba328b8494e938`
- Draft PR: [#11](https://github.com/cameronjohnboyle2-hub/is404intex/pull/11), targeting `main`; references issue #1 and manager handoff PR #9.
- Owners remain unchanged: Lex owns auth/capabilities, production field sync/media and deployment; Nolan owns database writes, review/inquiries/content and the approved public feed.

## Changed paths

- `frontend/staff/src/admin.jsx`: sidebar pending counts render an em dash when their source collection is unavailable; actual zero is shown only after an available feed reports zero.
- `frontend/staff/src/api.js` and `frontend/staff/src/context.jsx`: a 401 from an API request, including a review mutation, broadcasts session expiry and clears the current snapshot/session before the expiry screen is shown.
- `frontend/staff/vite.config.js`, `frontend/staff/package.json`, and `frontend/staff/package-lock.json`: Vitest/jsdom setup and reproducible test scripts/dependencies.
- `frontend/staff/test/**`: fictional local HTTP contract fixtures, production UI permission/review tests, and the demo IndexedDB offline retry regression.
- `frontend/staff/OVERNIGHT_VERIFICATION.md`: this handoff. This documentation commit follows the code commit above; the final branch HEAD is the last commit listed in the linked PR.

## Checks run

Run from `frontend/staff`:

- `npm run test:production` — passed, 8 tests. The test process creates a temporary HTTP server on loopback with fictional records and injected 401/403 responses.
- `npm run test:demo` — passed, 1 test using fake IndexedDB.
- With `VITE_DEMO_MODE` explicitly unset: `npm run build` — passed.
- `git diff --check` — passed before committing.

Coverage includes identity-only sessions (no protected collection reads and no inferred rights), authorized field reads versus denied/unavailable reads, shared field-feed metric/queue counts, review disabled without permission, consent gating and reason-required rejection, approval refresh, 403 non-success, 401 data clearing, inquiry export permissions, child-consent publication blocking, and no protected mutation request when denied. Offline demo coverage saves a fictional school-fee entry, checks participant/guardian/public-sharing consent, reloads from IndexedDB with the same client ID, retains a failed local record, serializes a duplicate retry, and then displays sync completion.

## Browser review

Visually reviewed the explicitly labeled local demo in the browser at 1440×900 for `/staff/admin` and 390×844 for `/staff/field/`. The admin overview and phone home were legible and fit without horizontal overflow at those viewport widths. The field preview visibly labels local-only saved work and demo sync. The browser returned screenshots inline for inspection; no screenshot files were saved, so there are no screenshot paths to link.

## What this verifies

- Production-mode build output was generated with `VITE_DEMO_MODE` unset. This confirms the frontend bundles in its fail-closed configuration.
- Production UI tests exercised the frontend adapter against an isolated, temporary fictional HTTP server using same-origin `VITE_STAFF_*` endpoint paths. They verify frontend behavior for supplied session capabilities, collection payloads, decisions, and HTTP failures. They are mocked proof only: they do not contact Express, PostgreSQL, or real staff accounts and do not validate server-side authorization or write semantics.
- The offline regression uses the frontend's local demo IndexedDB and simulated sync. It verifies the local demo store/UI only; it does not prove production delivery, server deduplication, media upload, or device-level Android offline behavior.
- Browser viewport checks used fictional demo records, not production staff data.

## Open production dependencies

- **Lex:** confirm the live `GET /auth/me` session shape and capability names; production field sync contract, retry/idempotency behavior and queue visibility; secure private media upload/authorization; field service worker/cache behavior on inexpensive Android devices. The current identity-only `{email,name}` response grants no UI rights, intentionally.
- **Nolan:** confirm the actual field collection/read and review write contract, including response shape, audit-history fields and public-sharing decision; inquiry read/update/export routes; content read/edit/publish/withdraw routes; and the approved-only public results feed. UI endpoint seams are configurable but are not asserted to be agreed live routes.
- After those owners publish/confirm contracts, add an integration run against their non-production service and replace mocked contract examples as needed. Do not infer production counts, decisions or sync success from these local fixtures.

No server, schema, shared auth/session policy, public frontend, deployment, shared database, or other owner's checkout was changed. No course submission or live data mutation was performed.

## Follow-up: content preview and field runtime (Dec 2)

- Fixed the draft-preview blank screen: `ContentEditor` now reads `isDemo` from the existing provider context. Before the fix, the focused preview test reproduced `ReferenceError: isDemo is not defined`; afterward the production fixture and demo IndexedDB preview regressions pass. Open/close/reopen, draft text visibility, private evidence/person-reference absence, and missing-guardian-consent publish blocking are covered.
- Updated checks: `npm run test:production` — 9 passed; `npm run test:demo` — 2 passed; `npm run test:field-shell` — passed; production-default `npm run build` and explicit demo build passed. See [staff field runtime handoff](../../docs/staff-field-runtime/HANDOFF.md) for exact boundaries and measurement semantics.
- Saved browser evidence: `docs/staff-field-runtime/evidence/admin-demo-1440x900.png`, `field-demo-390x844.png`, `field-demo-360x780.png`, `field-offline-shell-390x844.png`, and `runtime-evidence.json`. The unified first-screen bundle is measured honestly as admin plus field; blocked external Google Fonts are not included in total network payload.
- Programmatic local-browser checks verified field worker scope/cache isolation, old-cache removal, offline shell navigation, online auth/API bypass and offline failure. This is shell behavior only; it does not establish authenticated offline data or production sync. Public root was a placeholder fixture, not the separate public website.

## Follow-up: remove external staff fonts (Dec 2)

- Removed the Google Fonts import from `frontend/staff/src/styles.css`; shared admin/field typography now uses system font stacks. No third-party font files added. Changed paths for this follow-up: `frontend/staff/src/styles.css`, `frontend/staff/test/field-shell.browser.mjs`, refreshed `docs/staff-field-runtime/evidence/*`, and `docs/staff-field-runtime/HANDOFF.md`.
- Runtime harness now records context request events and asserts zero off-origin requests without routing/intercepting them. On a fresh field visit, the captured count was 0.
- Rebuilt to separate, untracked output dirs to preserve prior build dirs: production `dist-fontfix-production` (284,399-byte JS, 26,824-byte CSS, 652-byte HTML), demo `dist-fontfix-demo` (288,610-byte JS with same CSS/HTML). Unified bundle includes admin and field.
- Fresh production first-load page timing at 390×844: 311,984 decoded body bytes and 313,184 transfer bytes (page-visible resources only; transfer includes headers when available). First-visit local server log, including duplicate SW cache-warm asset responses: 627,236 decoded body bytes, headers excluded; a separately triggered manifest check added 418 bytes. Worker internal transfer/header bytes are not known. The fixture sends uncompressed local assets; no real mobile overhead inferred.
- `npm run test:production` — 13 passed after content publication coverage; `npm run test:demo` — 2 passed; `npm run test:field-shell` — passed; production-default and explicitly enabled demo builds passed. Fresh evidence replaces earlier screenshots in `docs/staff-field-runtime/evidence/`.

## Follow-up: content publication acknowledgment coverage (Dec 2)

- Added a fictional test-only consent-eligible content fixture with explicit story, person, and guardian consent plus `content.read`, `content.edit`, and `content.publish` capabilities. The seeded manual guide/demo item was not modified.
- The local HTTP fixture can delay PATCH acknowledgment. The production adapter test confirms Save draft, Publish, and Withdraw keep the prior service-backed state and no success confirmation while pending, then refresh exactly once after success. Preview omits private test evidence and person references.
- Negative cases: 403 publish stays Draft; 403 withdraw stays Published; 401 publish clears protected content and does not claim success. These are local fixture responses, not evidence of real consent acceptance, deployed API permissions, database writes, or public website changes.
- Updated outcomes: `npm run test:production` — 13 passed; `npm run test:demo` — 2 passed. No frontend source/config changed in this follow-up, so no build rerun was needed.
- Files changed for this follow-up: `frontend/staff/test/mock-staff-server.js`, `frontend/staff/test/production-flows.test.jsx`, `frontend/staff/OVERNIGHT_VERIFICATION.md`, and `docs/staff-field-runtime/HANDOFF.md`.
