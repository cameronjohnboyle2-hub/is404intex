# Local contract alignment — December 2, 2026

## Subsequent GitHub and Supabase preparation

This update supersedes the earlier local-only status below. The user subsequently authorized contributing the changes to GitHub and connecting to the shared Supabase test project. The feature branch incorporates `origin/main` at `0226685`, including the now-merged team PRs #10–#13. Merge resolutions retain the team's generic content editor while using the restricted editor only for records explicitly marked `editor: 'local-text'` by the local API. No remote main merge or shared database changes are authorized by this preparation.

Verification after reconciliation: staff production tests 13/13, staff demo tests 2/2, local integration tests 28/28 and the separate rollback-only content/media scenario all pass. Public tests 18/18, readiness tests 7/7 and both frontend builds passed during this reconciliation. These automated suites do not constitute new hosted browser end-to-end testing.

The ignored Supabase URI is configured and parses without a placeholder. The read-only live comparison is blocked by `SELF_SIGNED_CERT_IN_CHAIN`, before password authentication can be verified. The project CA certificate is required; certificate verification remains enabled. No shared schema or application rows were changed. See `database/MIGRATION_REVIEW.md` for the support-table and permission review; exact migration approval remains required. Personal handoff/workspace files and credentials are excluded from the contribution.

## Result and boundaries

The local application is aligned with the documented route patterns and content request/response contracts. Work is on `feat/local-api-contract-alignment`, created from the existing checkout without discarding its changes. Nothing was fetched/pulled into Git, committed, pushed, remotely merged, deployed or posted to issue #1. Database schema and existing staff records were not changed. All execution/testing used this computer and its local PostgreSQL database.

This is a reviewable local integration candidate, not a production-ready deployment or confirmation that the team has accepted the new contracts. GitHub was read for authoritative guidance and selected source fixes; those reads made no remote changes.

## Source decisions

- [Issue #1](https://github.com/cameronjohnboyle2-hub/is404intex/issues/1): feature PRs target main; Nolan owns database/review/inquiry/content/public-feed integration; Lex owns production identity/sync/deployment. No new messages were posted under the local-only/no-push instruction.
- [Staff API contract](https://github.com/cameronjohnboyle2-hub/is404intex/blob/main/frontend/staff/README.md): configurable collection GET/POST, record PATCH, JSON/204 acknowledgments, explicit capabilities and private evidence exclusion.
- [Public content contract](https://github.com/cameronjohnboyle2-hub/is404intex/blob/main/frontend/public-site/CONTENT_INTEGRATION.md): approved public results/pillar collections; explicit approval/visibility and sanitized presentation fields.
- [Website login reconciliation](https://github.com/cameronjohnboyle2-hub/is404intex/blob/Website/server.js): sign-in is served from login.html. Preserved the existing local visual design and admin navigation; ported the upstream regular Facebook callback fix. Root index.html was retired as in upstream; its pre-alignment copy is preserved in ignored .local-backups/ and its visual design remains in login.html.
- [Draft PR #11](https://github.com/cameronjohnboyle2-hub/is404intex/pull/11): reconciled request/session-expiry handling, context clearing, unavailable sidebar counts, generic preview context fix and system fonts. No dependency/tooling packages were installed or entire remote branch merged.
- [Draft PR #12](https://github.com/cameronjohnboyle2-hub/is404intex/pull/12): reconciled inquiry error associations, sample asset isolation, readable grid CSS and Vite sample aliases while preserving local API integrations. Remote PRs remain drafts; local reconciliation does not imply their approval or merge.

## Changes to review

Read these files in order:

1. `local-permissions.js` — explicit Admin/Editor/Viewer permissions. Old fictional DB role Staff is normalized to Editor without changing its records or prior permissions. Unknown roles grant no access. Inquiry assignment/respond/export remain Admin-only. Viewer reads only; Editor can submit/review field entries and edit/publish supported content. This is a documented local matrix for team review, not a new production identity policy.
2. `server.js` — application configuration, database guard, sessions, permission middleware and named workflow router mounts. One local pool is shared with the public inquiry router. Default HTTPS and guarded loopback HTTP remain separate, including separate cookie names. Local sign-in renders no external provider SDK scripts.
3. `local-staff-inquiries.js` / `local-inquiries.js` — readable workflow handlers, parameterized SQL, exact-origin checks, bounded rate limiting, transactionally saved inquiry interests/previews/audits, and Admin-only CSV escaping.
4. `local-content.js` — collection read plus full-record PATCH. Unchanged publishedAt means save a private draft; a new publication timestamp signals publishing in the shared editor contract. The local editor sends the full record plus an explicit action to make intent unambiguous. Supplied draft tokens prevent stale writes; legacy action requests remain compatible. The database owns reviewer/publisher identities and times. Title/type edits are explicitly rejected rather than leaking draft titles into published content.
5. `local-field.js` / `local-media.js` — readable validation and multiline SQL, separate read/submit/review/publish middleware, stable retry IDs, consent/public release filtering and linked withdrawal. Invalid calendar dates now fail validation before querying PostgreSQL. No uploads, new field features or schema changes were added.
6. `local-public-content.js` — GET /api/public-content returns the documented results/pillars collections. An optional sanitized homepage media collection preserves the existing two-fixture display without inventing pillar relationships. All result counts remain labeled fictional; no beneficiary counts are claimed. Existing /api/public/home-content remains a small extension for the six named copy slots.
7. `frontend/staff/src/admin.jsx` — the existing text editor submits full objects; Viewer controls are disabled; new local editing/media code uses expanded, readable JSX. Existing generic editor and demo retain their behavior and the upstream preview fix.
8. `frontend/public-site/src/main.jsx`, `content.js`, `vite.config.js` — public results/pillar UI consumes the shared feed; old duplicate local count/media fetches were removed. API-managed text starts empty until loaded, preventing withdrawn copy from flashing from a static fallback. Default builds omit unused sample artwork/results.

## Local validation

- `npm --prefix frontend/public-site test`: 18/18 passed.
- `npm run test:local`: 23/23 checks passed, plus the separate rollback-only content/media scenario.
- Both React production builds passed. Public output no longer includes the roughly 2.7 MB sample illustration.
- Isolated explicit demo build passed; browser preview opened, closed and reopened without the former generic-editor crash; missing guardian consent still disabled publication.
- Browser real local services: legacy Staff signed in as Editor; full-record save survived reload, draft stayed private, publish appeared publicly, withdrawal removed the text; an Editor-created/approved school-fee row appeared in the shared homepage and Education feed; Viewer read the same source but edit/save/publish/media controls were disabled; logout worked.
- PostgreSQL confirmed the new field review and authoritative reviewer before cleanup. The exact pre-test mission row was restored, and only this run's field/Viewer fixtures were removed. Audit history for content operations remains. API tests rolled back or cleaned their own unique fixtures; no existing records were deleted.
- `git diff --check` and JavaScript/login-script syntax checks passed.

## Before any push or integration

1. Review and explicitly select files to stage. All changes are still uncommitted, including work that predated this alignment. Include the new runtime modules, login.html and sample helper files; omitting them would break startup/build. Do not stage .env, credentials, .localhost-tls, node_modules, dist or .local-backups.
2. Confirm with the team how this candidate should compose with unmerged PRs #11/#12 and Lex's login work. Source fixes were reconciled locally, but commit ancestry was not merged/rebased. The branch includes the checkout's existing Website branding ancestry; review the eventual PR diff against main.
3. Record agreed endpoint and permission decisions in issue #1 when remote communication is authorized. In particular confirm the canonical role matrix, full-record content updates, optional homepage media extension and existing inquiry assignment/export paths.
4. Keep the local prototype boundary explicit. Existing supplemental test tables, six-slot CMS and two fictional media fixtures are not a production results/consent model. Production database/session configuration remains Lex/Nolan integration work; current local routes intentionally refuse production or remote database connections.
5. General content creation/image upload, draft title/type editing, offline sync, real email, MFA and deployed AWS evidence remain outside this request. Draft title support would require an approved schema/model decision; no schema change was made here.
6. Unrelated .env.example, database/ and scripts/check-database-schema.js changes appeared concurrently and were preserved untouched by this alignment. Review their ownership/content separately before staging.

No unresolved failure was found in the connected local slices. The remaining items above are integration/ownership/deployment decisions, not evidence that the local changes can be pushed or merged without review.
