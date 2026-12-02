# Public-site browser accessibility handoff

## Checkout and ownership

- Checkout: `C:\Users\camer\Documents\INTEX\overnight-work\public-accessibility`
- Branch: `feat/overnight-public-accessibility`, based on `main` at `5377db805a47ac341f8d5ba6b606b840c3e8d483`
- Owned paths: `frontend/public-site/src/**` (two inquiry accessibility fixes and build-time sample isolation), `frontend/public-site/e2e/**`, public-site Playwright/package files, and `docs/public-accessibility/**`.
- Staff, root server, shared package files, auth, schema, deployment, external systems, and public copy/policy have not been changed.

## Reproduce

From the repository root in PowerShell:

```powershell
npm ci
npm --prefix frontend/public-site ci
npm --prefix frontend/staff ci
npm test --prefix frontend/public-site
npm run build
npm run test:e2e --prefix frontend/public-site
```

`test:e2e` builds isolated public bundles with explicit settings that override local Vite env files. It verifies that the default bundle omits sample artwork and fictional result IDs, verifies the opt-in sample bundle, and runs Playwright in installed Google Chrome. It starts local services on ports 4185 (default preview), 4186 (fictional inquiry), 4187 (fictional impact feed), and 3088 (Express). Run the preceding production build before the suite because the Express navigation check uses that build and blocks off-origin resources. Browser builds, reports and new screenshots are written under ignored `node_modules/.cache/`. The screenshots linked below record the overnight run.

Browser used: Google Chrome `158.0.8127.89`; Node `v24.16.0`; npm `11.13.0`.

## Acceptance results

- Public-site Node tests: **18 passed**.
- `npm run build`: public and staff production builds passed with `VITE_PUBLIC_SAMPLE_MODE`, `VITE_INQUIRY_ENDPOINT`, and `VITE_DEMO_MODE` unset.
- Playwright browser checks: **12 passed** at desktop 1440×1000 and mobile 390×844. They cover skip-link focus, visible keyboard focus and nav order, wide-screen work/support/footer text widths, mobile menu expanded state and focus after close/navigation, hidden menu items, donor/university/business inquiry prefills, the real unified-server `/staff/sign-in` route (no login attempted), horizontal overflow, and the impact map's unconfigured, filtered fixture, keyboard selection, optional-media/link, empty-feed, error and malformed-feed states. See [impact map verification](IMPACT_MAP_VERIFICATION.md).
- Inquiry browser checks: required name, email, support-interest group, message and consent have visible/associated validation errors; with endpoint unset, a valid fictional form attempt produces no POST and no saved-success view; local fixture 503 failure retains fields and announces an error; local fixture 204 success demonstrates the success view.
- Default-bundle scan: no dispatch lead image file and no fictional sample result IDs in production JavaScript. Before the fix, the normal public build emitted the unused `dispatch-lead` PNG at **2,695,246 bytes** and included both fictional result IDs in its JS bundle. Build-time aliasing now keeps those sample-only pieces out of production while the explicit review-sample build retains them.
- External-request observation: no off-origin requests from the default homepage or unconfigured inquiry page. The only browser POSTs in the suite target `http://127.0.0.1:4186/__fixture/inquiry` with fictional values.

These are focused browser checks for the listed behaviors, not a complete WCAG audit or legal accessibility certification.

The 1440 px review screenshot exposed stale grid tracks after the homepage markup stopped rendering its old number/span columns. Work-area descriptions were confined to a 44 px track, support labels to a 30 px track, and footer navigation labels could shrink and wrap. The CSS now matches the current markup, and a browser assertion checks the work/support text widths and single-line footer staff link at 1440 px. Refreshed desktop and mobile full-page screenshots were visually reviewed after the fix.

## Evidence files

- [Desktop homepage, 1440 px](screenshots/desktop-home-1440.png)
- [Mobile homepage, 390 px](screenshots/mobile-home-390.png)
- [Mobile menu open, 390 px](screenshots/mobile-menu-open-390.png)
- [Unconfigured inquiry on mobile, 390 px](screenshots/mobile-inquiry-unconfigured-390.png)
- [Failed local mock inquiry on desktop, 1440 px](screenshots/desktop-inquiry-failure-1440.png)
- [Successful local mock inquiry on mobile, 390 px](screenshots/mobile-inquiry-local-success-390.png) — this is local fixture UI evidence, not a real submitted inquiry.
- [Impact map local fixture, desktop 1440 px](screenshots/impact-fixture-desktop-1440.png) — fictional browser fixture only.
- [Impact map local fixture, mobile 390 px](screenshots/impact-fixture-mobile-390.png) — fictional browser fixture only.

## Integration boundary and remaining owners

- Production `VITE_INQUIRY_ENDPOINT` remains unset until Nolan confirms and implements the same-origin inquiry contract. The local fixture is deliberately fictional, in-memory only for mode/count, consumes and discards each payload, and never touches a database or email service.
- A production success message is not demonstrated by this fixture. Nolan must verify committed write/read-back and response semantics in an agreed isolated environment; Lex owns deployed identity/access and HTTPS checks.
- `/staff/sign-in` was verified against this checkout's unified Express server. No login or credential entry was attempted.
- No deployed origin, inquiry API, database, or production email path was contacted. No service or deployment contract was changed.
- Sample results and the AI-generated lead remain in source for explicit local review and are included only when `VITE_PUBLIC_SAMPLE_MODE=true` is set at build time. Normal production builds show the honest empty-results state and captioned pending-photo placeholder.
