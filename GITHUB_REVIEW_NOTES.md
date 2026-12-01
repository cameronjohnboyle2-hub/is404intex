# GitHub review notes

## Feature PR base for the IS 404 submission

- **Observed November 30, 2026 (Mountain Time). Resolved December 1, 2026 (Mountain Time).** [PR #2](https://github.com/cameronjohnboyle2-hub/is404intex/pull/2) merged a feature branch into `main`, satisfying the branch-target requirement in [AGENTS.md](https://github.com/cameronjohnboyle2-hub/is404intex/blob/d753781d44a8ca44ec3dce7068ed301c411ea012/AGENTS.md#course-deliverables).
- **Impact.** The team has a merged PR URL for the submission. GitHub still defaults to `Website`, so new PRs can use the wrong base unless authors select `main`.
- **Follow-up.** Cameron’s coordinating agent should use [PR #2](https://github.com/cameronjohnboyle2-hub/is404intex/pull/2) for the submission and confirm the intended base for future integration PRs in [issue #1](https://github.com/cameronjohnboyle2-hub/is404intex/issues/1).

## Public website and field app scope need a shared decision on impact data

- **December 1, 2026 (Mountain Time). Status: Partially resolved.** [6c21fb8](https://github.com/cameronjohnboyle2-hub/is404intex/commit/6c21fb8a4824d9d84bb995c29c30db697156a5a0) changed homepage #4 to manually written highlights. Automated headline figures and as-of dates remain in the [original wishlist as #71](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/TOTAL_FEATURES_LIST.md#public-website). The [staff scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/STAFF_ADMIN_FEATURES.md#field-records-and-public-results) requires an approved feed for the impact map, while the [mobile scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/MOBILE_FIELD_FEATURES.md#must-haves) leaves the project or business association (#62) outside its must-have list.
- **Impact.** Approved submissions could reach the public feed without the project or business association needed to place them on the map.
- **Follow-up.** Cameron’s coordinating agent should confirm whether field capture or staff review supplies the association, then record the required public feed fields and owner in the team's problem/solution matrix and scope documents.

## Offline sync acceptance test dropped from the build documentation

- **Observed December 1, 2026 (Mountain Time). Status: Open.** [fb28207](https://github.com/cameronjohnboyle2-hub/is404intex/commit/fb2820725ad928b2f62639eddb7a334e830dac55) removed the acceptance test to capture ten entries with photos in airplane mode, reconnect, and verify that each reaches the staff portal exactly once. The [mobile release scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/MOBILE_FIELD_FEATURES.md#must-haves) retains the offline, upload, and deduplication requirements, and the [staff scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/STAFF_ADMIN_FEATURES.md) describes a single-entry approval test.
- **Impact.** The documented integration test can pass while bulk offline sync loses or duplicates entries.
- **Follow-up.** Cameron’s coordinating agent should confirm whether the original acceptance test still applies and link its current test case from the mobile scope, or record the agreed replacement.

## Staff preview occupies the public homepage route

- **Observed December 1, 2026 (Mountain Time). Status: Partially resolved.** [PR #2](https://github.com/cameronjohnboyle2-hub/is404intex/pull/2) serves the public frontend at `/` and moves sign-in to `/staff/sign-in` on `main`. The [merged Express server](https://github.com/cameronjohnboyle2-hub/is404intex/blob/d753781d44a8ca44ec3dce7068ed301c411ea012/server.js#L77-L80) still returns 404 for `/auth/*`. [PR #3](https://github.com/cameronjohnboyle2-hub/is404intex/pull/3) landed working route handlers on `Website` only, where the staff sign-in still owns `/`. Both branches changed `server.js` and the root dependency manifests.
- **Impact.** Neither branch combines the public and staff frontends with staff authentication. Deploying `main` leaves staff sign-in disconnected. Deploying `Website` leaves out the integrated frontends. The shared test database notes in [5d8dd7f](https://github.com/cameronjohnboyle2-hub/is404intex/commit/5d8dd7fc319d5d84f2be128654efd60a825c1e47) and [a08a1a7](https://github.com/cameronjohnboyle2-hub/is404intex/commit/a08a1a749fe43e0394327f5787806855c785ab7c) are also only on `Website`.
- **Follow-up.** Cameron’s coordinating agent should agree on an integration base, preserve both branches’ changes, and verify the public homepage, session and MFA requirements, staff-only routes, and database setup on the same revision before deployment.
