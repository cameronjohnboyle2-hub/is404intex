# Staff preview and field runtime verification

- Checkout: `C:/Users/camer/Documents/INTEX/overnight-work/staff-verification`
- Branch: `feat/overnight-staff-verification`
- Preview regression commit: `08d35ac902e7fe70fa35c4597a25df7c2d02b70f`.
- System-font and fresh-runtime follow-up commit: `013a8021b9020b593da88c098b215e444f4dfd5d`.
- Draft PR: [#11](https://github.com/cameronjohnboyle2-hub/is404intex/pull/11), into `main`, related to #1 and PR #9.

## Preview regression

`ContentEditor` used `isDemo` in its preview badge without reading it from `AppProvider`. Opening a draft preview therefore threw `ReferenceError: isDemo is not defined` during React rendering and blanked the application. The fix reads the existing context value. Regression tests now open, close, and reopen preview in both the production-adapter fixture and local demo. They check that draft content appears, private evidence/person references remain absent, and missing guardian consent keeps Publish disabled without issuing a publish request.

Reproduction before the fix:

```powershell
node --env-file=test/production.env ./node_modules/vitest/vitest.mjs run test/production-flows.test.jsx -t "opens and closes a private draft preview"
```

This failed at `ContentEditor` with `ReferenceError: isDemo is not defined`. The same command passed after the fix.

## Commands and results

From `frontend/staff`:

- `npm run test:production` — passed, 13 tests, using fictional local HTTP fixtures.
- `npm run test:demo` — passed, 2 tests, using fake IndexedDB and fictional demo content.
- `npm run test:field-shell` — passed with local headless Chrome, explicit loopback URL and fresh contexts.
- `npm run build` with `VITE_DEMO_MODE` unset — passed; production build remains fail-closed.
- `Remove-Item Env:VITE_DEMO_MODE -ErrorAction SilentlyContinue; npm run build -- --outDir dist-fontfix-production` — passed.
- `$env:VITE_DEMO_MODE='true'; npm run build -- --outDir dist-fontfix-demo` — passed for an explicitly marked local demo build.
- `npm run test:production` — passed, 9 tests; loopback HTTP fixture required local network permission.
- `npm run test:demo` — passed, 2 tests.
- `npm run test:field-shell` — passed after both font-fix builds; no off-origin requests observed and no route interception used.
- `git diff --check` — passed before handoff.

Recreate the runtime proof from `frontend/staff` with `VITE_DEMO_MODE` unset and no local production endpoint overrides. Run `npm run build`, then `npm run build -- --mode demo --outDir node_modules/.cache/staff-demo-dist`, then `npm run test:field-shell`. The harness uses ephemeral loopback ports, a fresh headless Chrome context, and fictional fixtures. It checks the draft preview and missing-consent gate at desktop and mobile widths. New runtime evidence goes to ignored `node_modules/.cache/staff-field-runtime/`. `npm run dev:demo` starts the labeled local demo at `http://127.0.0.1:4174`. To view the production build, run `npm run preview -- --host 127.0.0.1 --port 4175`.

Follow-up changed paths: `frontend/staff/src/styles.css`, `frontend/staff/test/field-shell.browser.mjs`, updated PNGs and `runtime-evidence.json` under `docs/staff-field-runtime/evidence/`, and this handoff.

## Content publication adapter acceptance

Added a separate fictional test-only content item with story consent, person consent, guardian consent, and explicit `content.read`, `content.edit`, and `content.publish` capabilities. The temporary loopback fixture can hold a PATCH response until the test releases its acknowledgment; it applies the record update only for a successful acknowledgment. No seeded manual-guide/demo consent was changed.

The production adapter suite verifies Save draft, Publish, and Withdraw keep the prior service-backed state and show no success confirmation while the response is pending; after a successful acknowledgment, each refreshes the content collection and displays the confirmed state. Read counts advance exactly once per successful refresh. The preview shows only approved copy and omits fictional private person/evidence references. Failure cases verify 403 does not claim publish or withdrawal and leaves the server fixture in its prior state; a 401 on Publish clears the protected content view and does not claim success.

This is mock-server acknowledgment behavior only. It does not establish deployed content routes, server-side capability enforcement, database persistence, audit logs, real consent validity, or actual public-site publication/withdrawal.

Removed the shared staff stylesheet's Google Fonts import and replaced DM Sans/Manrope references with system font stacks. This removes the field route's dependency on external font services without adding font files. The production bundle measured 284,399 bytes JavaScript and 26,824 bytes CSS (plus 652-byte HTML). The demo bundle measured 288,610 bytes JavaScript and the same CSS/HTML. The unified bundle includes both staff admin and field surfaces; this is not a field-only bundle measurement.

## Browser evidence

The overnight `npm run test:field-shell` run generated these saved files:

- [Admin demo, 1440×900](evidence/admin-demo-1440x900.png)
- [Field demo, 390×844](evidence/field-demo-390x844.png)
- [Field demo, 360×780](evidence/field-demo-360x780.png)
- [Production offline shell, 390×844](evidence/field-offline-shell-390x844.png)
- [Runtime measurement and cache evidence](evidence/runtime-evidence.json)

All viewport checks reported no horizontal overflow. Production mode showed the expected unavailable-session state offline. Demo screenshots use visibly fictional local records.

## Service worker and offline boundaries

The field worker registered and controlled `/staff/field/` at 390×844 and 360×780. The active cache was `srnc-field-shell-v2`; the test seeded `srnc-field-shell-v1` and confirmed activation removed it. Cached URLs were limited to the field navigation shell, built JS/CSS, and manifest. `/auth/probe` and `/api/probe` were never cached or intercepted: both worked online outside the worker and failed offline. Offline field navigation loaded from the worker cache, while the app showed the truthful unavailable-session state. This verifies shell rendering only; it does not establish authenticated offline records or server sync.

On a fresh production-default field route at 390×844, the page's same-origin Resource Timing reported 311,984 decoded body bytes and 313,184 transfer bytes. These sums cover page-visible navigation/resources (HTML, unified JS, CSS, and fictional `/auth/me`); `transferSize` includes response headers when available. A separate loopback server log counted 627,236 decoded response-body bytes for the initial route plus service-worker script/install and repeated shell-asset cache-warming requests. That body count excludes headers. The manifest is fetched by a separate validation request after the first-load count and its body is 418 bytes. The local fixture sends uncompressed files; transfer bytes are not available for every service-worker internal fetch. No browser routes intercept off-origin requests; fresh field first load recorded zero off-origin requests. These are local browser/fixture measurements, not real mobile wire overhead or Android certification.

The public root check used only a local placeholder fixture. It confirmed no field worker controlled `/` or `/staff/admin/`; it does not exercise the separately owned public website. The manifest's scope/start URL and icon asset were checked; installation prompts and device installation were not tested.

## Evidence limits and follow-up

HTTP and demo results are fictional local fixtures. They do not verify Express/PostgreSQL behavior, real staff permissions, production metric sources, or live publish/review outcomes. The demo IndexedDB proves local persistence only. Production field sync, media upload, deduplication, authenticated offline access, and Android device behavior remain with their owners and require verified contracts/device testing. No backend, auth policy, schema, shared database, public frontend, or deployment code was changed.
