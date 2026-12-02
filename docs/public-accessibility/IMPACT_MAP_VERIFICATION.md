# Public impact map browser verification

## Scope and contract checked

Reviewed `frontend/public-site/IMPACT_MAP_INTEGRATION.md`, `src/ImpactMap.jsx`, and `src/impact-map-data.js`. The map has no default feed URL and renders an explicit connection-pending state when `VITE_PUBLIC_IMPACT_FEED_URL` is unset. Configured feeds are restricted to same-origin paths. Only unique, explicitly approved public project/business items with generalized in-range coordinates reach the map and list. Optional images require meaningful alt text; optional details links use the normalizer's safe URL rules.

No production source change was needed: the exercised empty, filtering, selection, error, malformed JSON, optional image and details-link behavior matched the documented contract. No deployed API or production origin was contacted.

## Reproduction

From the repository root, with public-site dependencies installed:

```powershell
npm test --prefix frontend/public-site
npm run build --prefix frontend/public-site
npm run test:e2e --prefix frontend/public-site
```

The browser command builds the normal production app with the impact endpoint unset, then builds an isolated fixture app with `VITE_PUBLIC_IMPACT_FEED_URL=/__fixture/impact`. That fixture is served only on loopback port 4187 by a temporary Vite middleware. It responds only to local GET requests with fictional QA records. The fixture includes one project, one business with a fictional SVG illustration, and private, unapproved, out-of-range, unknown-type and duplicate records that must be omitted. Separate fixture outcomes return an empty array, HTTP 503 or malformed JSON. No API writes, real records, shared database or off-origin service are used by these impact checks.

## Results

- Existing public-site Node tests: **18 passed**.
- Public production build: passed.
- Playwright suite: **12 passed** total, including 3 impact-map checks.
- Unconfigured `/impact` at 1440×1000 and 390×844 showed the explicit pending state without markers, location rows or test/sample content. The route had no horizontal overflow; skip-link focus worked at both widths and the compact mobile menu opened with an announced expanded state.
- Fixture map contained only the two valid approved records in both map and list. Private, unapproved, out-of-range, unknown-type and duplicate records were absent. Keyboard Space selection updated the detail card and selected marker. Category filters kept the selected detail and map/list counts aligned; reload returned to the initial selection.
- Optional local image alt text and the documented `/work/education` details link rendered for the matching selected record.
- Empty feed showed the approved-location empty state. HTTP 503 and malformed JSON showed the unavailable state. Both had no marker/list/demo fallback.
- No map feed, auth, database, sync, publishing permission or deployed behavior has been proven. Local fixture content is visibly labeled `LOCAL QA ONLY` and is not source content or production evidence.

## Screenshots

- [Fixture map, desktop 1440 px](screenshots/impact-fixture-desktop-1440.png)
- [Fixture map, mobile 390 px](screenshots/impact-fixture-mobile-390.png)

Both screenshots show the isolated fictional local QA fixture. The mobile proof shows both filtered categories; desktop proof shows the business selection and local illustration.

## Related public-results feed inspection

Read `src/main.jsx` and `src/content.js` as a bounded follow-up. The results/content feed endpoint is also opt-in and same-origin; production starts with empty approved results and a failed configured request clears results rather than retaining fixture rows. Its normalizer exposes only approved public fields and drops private evidence/contact/consent fields. The existing Node tests cover the no-sample production content and approved-public filtering. This was a source/test inspection, not a separate browser request to a results endpoint; no defect requiring a source change was demonstrated.

## Owner handoff

Nolan must supply the confirmed origin-relative public impact feed path and implement the agreed JSON contract, including public approval, generalized coordinates and optional media/link publication fields. The app currently has no configured endpoint. After the real contract exists, the team must test it in an approved isolated environment with content cleared for public release. Do not use private field notes, exact beneficiary locations or receipts in the feed. The content owner must approve any public image and alt text. No new feed endpoint or policy was invented by this work.
