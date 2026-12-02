# GitHub review notes

## Feature PR base for the IS 404 submission

- **Observed November 30, 2026 (Mountain Time). Resolved December 1, 2026 (Mountain Time).** [PR #2](https://github.com/cameronjohnboyle2-hub/is404intex/pull/2) merged a feature branch into `main`, satisfying the branch-target requirement in [AGENTS.md](https://github.com/cameronjohnboyle2-hub/is404intex/blob/d753781d44a8ca44ec3dce7068ed301c411ea012/AGENTS.md#course-deliverables).
- **December 2 update (Mountain Time).** [PR #14](https://github.com/cameronjohnboyle2-hub/is404intex/pull/14) identifies `main` as the team's shared branch. GitHub still defaults to `Website`, and [two subsequent login commits on `main`](https://github.com/cameronjohnboyle2-hub/is404intex/compare/0da3249cc8aa6e78e6ac05fb924037ee0f0367e0...a2d020f2b3d0a63220c908c39087c8fabbade050) are absent from `Website`.
- **Impact.** The team has a merged PR URL for the submission. The mismatch between the intended shared branch and GitHub's default can send new PRs to a branch missing recent changes.
- **Follow-up.** Cameron’s coordinating agent should record `main` as the integration base in [issue #1](https://github.com/cameronjohnboyle2-hub/is404intex/issues/1) and confirm which branch the team will deploy. The team can use [PR #2](https://github.com/cameronjohnboyle2-hub/is404intex/pull/2) for the submission.

## Public website and field app scope need a shared decision on impact data

- **December 1, 2026 (Mountain Time). Status: Partially resolved.** [6c21fb8](https://github.com/cameronjohnboyle2-hub/is404intex/commit/6c21fb8a4824d9d84bb995c29c30db697156a5a0) changed homepage #4 to manually written highlights. Automated headline figures and as-of dates remain in the [original wishlist as #71](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/TOTAL_FEATURES_LIST.md#public-website). The [staff scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/STAFF_ADMIN_FEATURES.md#field-records-and-public-results) requires an approved feed for the impact map, while the [mobile scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/MOBILE_FIELD_FEATURES.md#must-haves) leaves the project or business association (#62) outside its must-have list.
- **Impact.** Approved submissions could reach the public feed without the project or business association needed to place them on the map.
- **Follow-up.** Cameron’s coordinating agent should confirm whether field capture or staff review supplies the association, then record the required public feed fields and owner in the team's problem/solution matrix and scope documents.

## Offline sync acceptance test dropped from the build documentation

- **Observed December 1, 2026 (Mountain Time). Status: Open.** [fb28207](https://github.com/cameronjohnboyle2-hub/is404intex/commit/fb2820725ad928b2f62639eddb7a334e830dac55) removed the acceptance test to capture ten entries with photos in airplane mode, reconnect, and verify that each reaches the staff portal exactly once. The [mobile release scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/MOBILE_FIELD_FEATURES.md#must-haves) retains the offline, upload, and deduplication requirements, and the [staff scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/8ab2f8501c310523c3c1076d28dbf35266ba4b49/STAFF_ADMIN_FEATURES.md) describes a single-entry approval test.
- **Impact.** The documented integration test can pass while bulk offline sync loses or duplicates entries.
- **Follow-up.** Cameron’s coordinating agent should confirm whether the original acceptance test still applies and link its current test case from the mobile scope, or record the agreed replacement.

## Staff preview occupies the public homepage route

- **Observed December 1, 2026 (Mountain Time). Route split resolved December 1.** [PR #7](https://github.com/cameronjohnboyle2-hub/is404intex/pull/7) brought the public homepage at `/`, staff page routes, and auth handlers together. Both `main` and the default branch `Website` contain the integration and shared test database documentation.
- **Remaining impact.** The [session response](https://github.com/cameronjohnboyle2-hub/is404intex/blob/ca8ed52ae171c3dc47c7e6b00659c0782888d161/server.js#L292-L300) provides email and name. The [staff API adapter](https://github.com/cameronjohnboyle2-hub/is404intex/blob/ca8ed52ae171c3dc47c7e6b00659c0782888d161/frontend/staff/src/api.js#L105-L120) requires explicit capabilities before loading field, inquiry, content, or results feeds. The checked-in server still returns 404 for application APIs. Staff can establish an identity once authentication is configured, but the default production checkout cannot load those workflows.
- **Follow-up.** Cameron’s coordinating agent should align the session capability and staff API contracts with Lex and Nolan, then verify a staff account can load its permitted workflows on the same build as the public homepage.

## Facebook sign-in follow-up stayed on the feature branch

- **Observed December 1, 2026 (Mountain Time). Branch divergence resolved December 2 (Mountain Time).** [6a8990e](https://github.com/cameronjohnboyle2-hub/is404intex/commit/6a8990ed7a7a660034cb4217a28b2fab70439a52) changed the Facebook SDK callback after [PR #3](https://github.com/cameronjohnboyle2-hub/is404intex/pull/3) merged. [PR #14](https://github.com/cameronjohnboyle2-hub/is404intex/pull/14) carried the synchronous SDK callback pattern from `Website` to [`main`](https://github.com/cameronjohnboyle2-hub/is404intex/blob/a2d020f2b3d0a63220c908c39087c8fabbade050/login.html#L291-L305).
- **Impact.** Both branches now use the synchronous callback pattern. Live sign-in and cancellation remain unverified.
- **Follow-up.** Coordinate with Lex to verify sign-in and cancellation on the configured HTTPS origin.

## Overnight handoff cites superseded readiness evidence

- **Observed December 1, 2026 (Mountain Time). Resolved December 2, 2026 (Mountain Time).** The initial handoff cited an older PR #10 revision and five CLI tests. The [morning handoff](https://github.com/cameronjohnboyle2-hub/is404intex/blob/f7633e6193edc1124d0f7ea953674f868a6c660d/docs/INTEX_Overnight_Handoff.md#current-source-and-review-inventory) now lists the current [PR #10](https://github.com/cameronjohnboyle2-hub/is404intex/pull/10) head `344ddc1`, records seven local CLI tests, and distinguishes the pinned composite inputs from later evidence updates.
- **Impact.** The handoff now points owners to the current draft and identifies the exact local evidence. Deployed target provenance and live acceptance remain unverified.
- **Follow-up.** Keep the recorded source heads aligned with any future test run and record live acceptance against the deployed revision when available.

## Staff guide exposes a gap in the draft and publication workflow

- **Observed December 2, 2026 (Mountain Time). Status: Partially resolved in local Website testing.** The guide merged in [PR #13](https://github.com/cameronjohnboyle2-hub/is404intex/pull/13) documents that Save draft preserves Published status when editing an already published item. The [merged editor](https://github.com/cameronjohnboyle2-hub/is404intex/blob/1c45a88cb4f3b25bcb5b90e9817c6992c4a1c1ea/frontend/staff/src/admin.jsx#L209-L231) sends the edited content with `status: "published"` when the user has edit permission. The separate Publish action checks publish permission and consent. The [release scope](https://github.com/cameronjohnboyle2-hub/is404intex/blob/1c45a88cb4f3b25bcb5b90e9817c6992c4a1c1ea/STAFF_ADMIN_FEATURES.md#website-content-and-consent) calls for changes to stay private until an editor or admin publishes them.
- **December 2 update.** The [Website local text editor](https://github.com/cameronjohnboyle2-hub/is404intex/blob/d0a0985f55f51463ae764f8fda0bd1d3b7ae01ab/frontend/staff/src/admin.jsx#L371-L401) sends explicit save/publish/withdraw actions, and the [local content service](https://github.com/cameronjohnboyle2-hub/is404intex/blob/d0a0985f55f51463ae764f8fda0bd1d3b7ae01ab/local-content.js) keeps draft text separate from live text. This is limited to the loopback development flow. The generic editor remains and the production contract still needs verification.
- **Impact.** The UI and guide leave the backend contract ambiguous. If the service applies that update directly to the live record, a draft save can change public content without a separate publication decision. Live behavior is unverified.
- **Follow-up.** The coordinating agent should align the guide, editor, and content API on separate draft and published versions, then verify that an edit-only user cannot change public content until an authorized publication.

## Website integration dropped the branded staff sign-in page

- **Observed December 2, 2026 (Mountain Time). Status: Partially resolved on `main`.** [Direct merge `d0a0985`](https://github.com/cameronjohnboyle2-hub/is404intex/commit/d0a0985f55f51463ae764f8fda0bd1d3b7ae01ab) incorporated the local database work but replaced the [previous `Website` login header](https://github.com/cameronjohnboyle2-hub/is404intex/blob/fe83fae03b7e36ca5c342418c5d0f4b1eb8600f1/login.html#L100-L107) and footer. The merged `login.html` keeps the Facebook callback fix and adds the staff admin link, but drops the SR&C wordmark and both Return to public site links.
- **December 2 update (Mountain Time).** [PR #14](https://github.com/cameronjohnboyle2-hub/is404intex/pull/14) carried the replacement page into `main`. [Direct push `ef3a366`](https://github.com/cameronjohnboyle2-hub/is404intex/commit/ef3a366178575286d38df017c9b8016bfd824ebb) restored a link to the public homepage on `main`. The original SR&C wordmark is still absent from both branches.
- **Impact.** Staff on `main` can return to the public homepage. The default `Website` branch still lacks that link, and the two branches use a placeholder mark on sign-in.
- **Follow-up.** The coordinating agent should confirm the final branding with Lex and verify the return link on the branch selected for deployment.
