# GitHub review notes

## Feature PR base for the IS 404 submission

- **Observed November 30, 2026 (Mountain Time). Status: Open.** GitHub lists `Website` as the [default branch](https://github.com/cameronjohnboyle2-hub/is404intex/branches). Before this log branch was created, `Website` was the only branch and `main` did not exist. The [IS 404 deliverables in AGENTS.md](https://github.com/cameronjohnboyle2-hub/is404intex/blob/40ddcacff6b45f82f644d18c64c845a1b8a5c5fc/AGENTS.md#course-deliverables) call for a merged feature-branch PR into `main`.
- **Impact.** A PR opened against the default base would target `Website`. The team currently has no `main` target for the PR required in the IS 404 submission.
- **Follow-up.** Cameron’s coordinating agent should confirm the intended PR base with the team in [coordination issue #1](https://github.com/cameronjohnboyle2-hub/is404intex/issues/1), then coordinate establishing `main` and verify the submission PR targets it.

## Public website and field app scope need a shared decision on impact data

- **December 1, 2026 (Mountain Time). Status: Partially resolved.** [6c21fb8](https://github.com/cameronjohnboyle2-hub/is404intex/commit/6c21fb8a4824d9d84bb995c29c30db697156a5a0) changed homepage #4 to manually written highlights. Automated headline figures and as-of dates remain in the [original wishlist as #71](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/TOTAL_FEATURES_LIST.md#public-website). The [staff scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/STAFF_ADMIN_FEATURES.md#field-records-and-public-results) requires an approved feed for the impact map, while the [mobile scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/MOBILE_FIELD_FEATURES.md#must-haves) leaves the project or business association (#62) outside its must-have list.
- **Impact.** Approved submissions could reach the public feed without the project or business association needed to place them on the map.
- **Follow-up.** Cameron’s coordinating agent should confirm whether field capture or staff review supplies the association, then record the required public feed fields and owner in the team's problem/solution matrix and scope documents.

## Offline sync acceptance test dropped from the build documentation

- **Observed December 1, 2026 (Mountain Time). Status: Open.** [fb28207](https://github.com/cameronjohnboyle2-hub/is404intex/commit/fb2820725ad928b2f62639eddb7a334e830dac55) removed the acceptance test to capture ten entries with photos in airplane mode, reconnect, and verify that each reaches the staff portal exactly once. The [mobile release scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/MOBILE_FIELD_FEATURES.md#must-haves) retains the offline, upload, and deduplication requirements, and the [staff scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/STAFF_ADMIN_FEATURES.md) describes a single-entry approval test.
- **Impact.** The documented integration test can pass while bulk offline sync loses or duplicates entries.
- **Follow-up.** Cameron’s coordinating agent should confirm whether the original acceptance test still applies and link its current test case from the mobile scope, or record the agreed replacement.

## Staff preview occupies the public homepage route

- **Observed December 1, 2026 (Mountain Time). Status: Open.** [55bd3d2](https://github.com/cameronjohnboyle2-hub/is404intex/commit/55bd3d281359e7439ee6e9dd952021dc33e56ba2) puts the staff sign-in preview at the repository root. The [Node entry point](https://github.com/cameronjohnboyle2-hub/is404intex/blob/cafbb360fd0ab5f4bf983f5d745fd15ac9f282bb/server.js#L7-L19) serves that page at `/` and `/index.html`. The [public site scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/cafbb360fd0ab5f4bf983f5d745fd15ac9f282bb/PUBLIC_SITE_FEATURES.md#must-haves) calls for a public homepage, and [cafbb36](https://github.com/cameronjohnboyle2-hub/is404intex/commit/cafbb360fd0ab5f4bf983f5d745fd15ac9f282bb) adds a Google sign-in request that the current server cannot handle.
- **Impact.** Running the current entry point shows the staff preview at the public URL, and Google sign-in cannot complete. The public and staff implementations need agreed routes before they are combined.
- **Follow-up.** Cameron’s coordinating agent should agree on public and staff route ownership, keep the preview visibly separate from live authentication, and coordinate connecting the staff page to the approved server-side sign-in flow.
