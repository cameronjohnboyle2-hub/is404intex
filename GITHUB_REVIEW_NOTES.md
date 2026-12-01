# GitHub review notes

## Feature PR base for the IS 404 submission

- **Observed November 30, 2026 (Mountain Time). Status: Open.** GitHub lists `Website` as the [default branch](https://github.com/cameronjohnboyle2-hub/is404intex/branches). Before this log branch was created, `Website` was the only branch and `main` did not exist. The [IS 404 deliverables in AGENTS.md](https://github.com/cameronjohnboyle2-hub/is404intex/blob/40ddcacff6b45f82f644d18c64c845a1b8a5c5fc/AGENTS.md#course-deliverables) call for a merged feature-branch PR into `main`.
- **Impact.** A PR opened against the default base would target `Website`. The team currently has no `main` target for the PR required in the IS 404 submission.
- **Follow-up.** Cameron’s coordinating agent should confirm the intended PR base with the team in [coordination issue #1](https://github.com/cameronjohnboyle2-hub/is404intex/issues/1), then coordinate establishing `main` and verify the submission PR targets it.

## Public website and field app scope need a shared decision on impact data

- **Observed December 1, 2026 (Mountain Time). Status: Open.** [PUBLIC_SITE_FEATURES.md](https://github.com/cameronjohnboyle2-hub/is404intex/blob/107603c9ec809309a075e2e23f3b4d34080bf283/PUBLIC_SITE_FEATURES.md#must-haves) requires homepage headline results (#4) and a project and business impact map (#9). Its 14-item build list omits #71, while [AGENTS.md](https://github.com/cameronjohnboyle2-hub/is404intex/blob/107603c9ec809309a075e2e23f3b4d34080bf283/AGENTS.md#scope-and-team-decisions) still calls for approved records and an as-of date. The field app Must Haves omit the project or business field (#62), which [107603c](https://github.com/cameronjohnboyle2-hub/is404intex/commit/107603c9ec809309a075e2e23f3b4d34080bf283) removed from the feature list while the [field reporting section](https://github.com/cameronjohnboyle2-hub/is404intex/blob/107603c9ec809309a075e2e23f3b4d34080bf283/AGENTS.md#field-reporting) still describes it as a draft field.
- **Impact.** The website and field app teams could implement incompatible assumptions about which records feed homepage results and how approved entries are associated with map projects or businesses.
- **Follow-up.** Cameron’s coordinating agent should confirm the data source and freshness rule for public results and who supplies the project or business link before publication. Record the decision in the team’s problem/solution matrix and align both scope documents.
