# Database migration review and applied update

**Update, December 3, 2026:** For public impact-map feature #9, `database/migrations/20261203_business_map_visibility.sql` adds four generalized business-location/public-visibility columns and two checks. The schema was tested on local PostgreSQL, dry-run and applied on the shared Supabase test database, and verified against the fresh-install AWS handoff schema. Existing businesses default to hidden. Test fixtures used transactions and were rolled back. This does not add photo storage or AWS application integration.

**Update, December 2, 2026:** The user subsequently authorized the additive migration. The live comparison confirmed the three missing support tables, and `migrations/20261202_add_workflow_support.sql` was applied after a successful rollback dry run. All 25 hosted tables retain RLS. The original tables and privileges were preserved; no data was copied. The proposal below remains the historical design review; its statements about missing live access and pending approval describe the earlier review. See `SUPABASE_READINESS.md` for current status.

Reviewed December 2, 2026. This is a proposal and evidence record, not an executable migration. No schema, permissions or data were changed by this review. No remote database was accessed.

## Evidence and limits

The comparison used read-only PostgreSQL catalog queries against the local `srca_database_test.srca_demo` schema and parsed the saved source file `../Database script/SRCA_Supabase_schema_only.sql`. That file defines 22 tables and explicitly says it was not tested against Supabase. **It is a saved baseline, not an inspection of live Supabase.** The live project might already contain different columns, tables, policies, indexes, privileges or records.

Column definitions were compared for names, PostgreSQL types and numeric precision, nullability, defaults, and identity generation. Primary keys, foreign keys, unique constraints and checks were compared after normalizing PostgreSQL formatting/casts. Local indexes were inspected. This was not a comparison of live remote rows, effective role membership, Supabase Auth, storage, provider configuration or extension/custom-type definitions. PostgreSQL 18 separately catalogs NOT NULL constraints; that representation alone does not imply an application schema change.

## Structural comparison

All 22 baseline tables exist locally. No column/type/nullability/default/identity or primary-key/foreign-key/unique/check differences were found within those 22 tables. Their observed indexes are the indexes supporting the baseline primary keys and unique constraints; no extra standalone indexes were found. The local identity sequences correspond to the same nine baseline identity columns.

The local schema has three additional tables, detailed below. All belong to `srca_demo`. Unless stated otherwise, columns have no default and constraints use PostgreSQL's default NO ACTION foreign-key behavior. None of these tables has an identity column, generated column or sequence.

### `local_field_test_detail`

| Columns | Type | Nullability and constraints |
| --- | --- | --- |
| `field_entry_id` | `bigint` | NOT NULL, primary key, FK to `field_entry(field_entry_id)` |
| `client_id` | `text` | NOT NULL, UNIQUE |
| `request_hash`, `title`, `community`, `site` | `text` each | NOT NULL |
| `participant_reference`, `notes` | `text` each | Nullable |
| `amount` | `numeric(14,2)` | Nullable |
| `participant_consent`, `involves_child`, `guardian_consent`, `public_share`, `people_in_media` | `boolean` each | NOT NULL |

Indexes: `local_field_test_detail_pkey` on `field_entry_id`; `local_field_test_detail_client_id_key` on `client_id`, both unique B-tree indexes. There are no CHECK constraints on amount or consent consistency; the current API supplies those validations. Existing field records without a detail row are deliberately excluded from this fictional workflow and its result counts.

### `local_media_review`

| Column | Type | Nullability and constraints |
| --- | --- | --- |
| `media_kind` | `text` | NOT NULL, CHECK value in `story`, `photo` |
| `media_id` | `text` | NOT NULL |
| `reviewed_by_staff_id` | `text` | NOT NULL, FK to `staff(staff_id)` |
| `reviewed_at` | `timestamptz` | NOT NULL, DEFAULT `now()` |
| `consent_fingerprint` | `text` | Nullable |

Composite primary key and unique B-tree index `local_media_review_pkey` on `(media_kind, media_id)`. `media_id` has no FK to either media table; the API currently restricts IDs to two known fixtures. A fingerprint is a record-change check, not proof of informed or complete consent.

### `local_notification_outbox`

| Column | Type | Nullability and constraints |
| --- | --- | --- |
| `notification_id` | `text` | NOT NULL, primary key |
| `inquiry_id` | `text` | NOT NULL, FK to `inquiry(inquiry_id)` |
| `kind` | `text` | NOT NULL, CHECK value in `acknowledgment`, `assignment` |
| `recipient`, `subject`, `body` | `text` each | NOT NULL |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT `now()` |
| `delivery_status` | `text` | NOT NULL, DEFAULT `'local_preview'`, CHECK equals `'local_preview'` |

Index: `local_notification_outbox_pkey`, unique B-tree on `notification_id`. This table explicitly permits only previews. It has no sent/delivered state, retry schedule or delivery idempotency constraint; copying it does not establish email delivery.

## Security differences

| Area | Saved 22-table baseline | Observed local database |
| --- | --- | --- |
| RLS | Enables RLS on all tables in `srca_demo` | Disabled on all 25 tables |
| FORCE RLS | Not enabled | Disabled on all 25 tables |
| RLS policies | None created | Zero policies |
| Schema ACL | Revokes PUBLIC/anon/authenticated; grants USAGE to `service_role` | NULL ACL (built-in defaults) |
| Table ACLs | Revokes PUBLIC/anon/authenticated; grants ALL to `service_role` | NULL ACL on all 25 tables |
| Sequence ACLs | Revokes PUBLIC/anon/authenticated; grants ALL to `service_role` | NULL ACL on all nine sequences |
| Supabase role names | Assumes `anon`, `authenticated`, `service_role` exist | None of those roles exists locally |
| Schema-specific default ACL entries | No default-privilege statements | Zero entries |

NULL ACL means PostgreSQL's default object privileges, not an explicit public grant and not evidence that every role can connect. Owner, superuser and role memberships affect effective access. The local owner connection therefore does not test a hosted application's privileges. The saved baseline's one-time grants also do not automatically cover tables created later.

Do not copy the local RLS-disabled state or broaden browser-role access to make a deployment work. A future approved hosted migration should retain existing RLS and browser revocations, enable RLS on any added support tables, and grant only the intended backend role's required privileges. Policy requirements depend on that role's ownership/BYPASSRLS status and authentication design; RLS enabled without policies will deny a normal non-owner role. Test with the actual backend role. A Supabase API service-role key is not a PostgreSQL connection password and must never be bundled into React.

## Data and code dependencies beyond three tables

Adding only these tables is enough to reproduce the observed **structural table additions** relative to the saved baseline. It is **not enough** to make the current application work against an empty baseline or to prove a hosted environment is ready. The baseline contains no example data. Nothing here establishes whether live remote fixtures exist; absence cannot be inferred from a saved schema file.

| Existing code dependency | Required records or configuration |
| --- | --- |
| `local-field.js` POST | Hardcodes project ID `LOCAL-MAP-DEMO-001`; its FK must exist. The submitting and reviewing staff IDs must exist. Writes the new detail table and `audit_log`. |
| `local-content.js` | Only selects text content joined to a page with `page_key = 'local-home'`; excludes business/project-linked content and permits media links only to `LOCAL-STORY-001` / `LOCAL-PHOTO-001`. |
| Local editable text fixtures | Existing local page ID `LOCAL-HOME-PAGE`; content IDs `LOCAL-MISSION`, `LOCAL-VISION`, `LOCAL-EDUCATION`, `LOCAL-BASIC-NEEDS`, `LOCAL-LIVELIHOODS`, `LOCAL-HOME-TEXT`. These IDs identify current fixtures; the text routes generally select by page key/eligibility rather than hardcoding every ID. No general content creation endpoint exists. |
| `local-media.js` | Handles only story `LOCAL-STORY-001` and photo `LOCAL-PHOTO-001`; parent publication/withdrawal gates explicitly query `LOCAL-HOME-TEXT`. Requires complete matching consent rows, valid staff references and a fresh review fingerprint. Photo delivery serves an existing local illustration asset. |
| Authentication and permissions | An active unique staff email, recognized role and configured backend authentication are required. Local password hashes and ignored environment values are separate from the schema; never transfer them as shared seed data. |
| Inquiry submit/assignment | Inserts preview outbox rows in the same transaction, so a missing table or missing write privilege fails the whole save. Assignment additionally requires an active permitted staff target. |
| Public feeds | Projects require publication/map visibility and coordinates. Field results require approved/shareable detail rows. Text/media require published and non-withdrawn records; table existence alone legitimately returns empty feeds. |

Do not copy all local rows to fill these gaps. Inquiries, staff identities, consent references, private notes, notification recipients and test review states require separate review. If a shared fictional demonstration is explicitly approved, prepare a small named seed proposal with exact IDs, dependencies, collision handling and unpublished defaults. Keep it separate from schema migration approval. Otherwise, replace fixture coupling through an agreed application contract before hosted use.

## Proposed additive scope for a later concrete approval

1. Obtain an authorized read-only live catalog comparison using the intended project URI. Review any drift in the original tables and privileges before preparing SQL; never rerun a reset or the whole baseline over existing data.
2. Decide whether the three fictional support workflows should be supported on the shared test project at all. If yes and absent, propose creating only the three support tables above with the listed columns/constraints/indexes, explicit RLS enabled and reviewed backend grants/policies. If present, compare definitions and propose only individually reviewed missing additions. No drops, renames, truncation, reseeding or changes to the original 22 tables are proposed here.
3. Enumerate minimum grants per existing route: SELECT/INSERT on inquiry/support interests/outbox/audit; SELECT/UPDATE on assigned inquiry state; SELECT/INSERT/UPDATE on field entries and media reviews as needed; SELECT/INSERT on field details; SELECT/UPDATE on editable content/story/photo; SELECT on staff/project/page/consent/pillar. Grant sequence USAGE only for identity-backed INSERT operations. Do not grant blanket DELETE, DDL or browser access. Final privileges must be checked against the finalized runtime rather than copied blindly from this outline.
4. Keep any fictional seed data and authentication transition in separate, explicit proposals. Current local-only guards intentionally reject hosted use; schema parity alone does not authorize removing those guards or enabling local test authentication remotely.
5. Present exact migration SQL, affected objects, privilege changes and verification plan for explicit schema approval. Apply only after approval, then run catalog comparison and role-specific permission tests. Shared data tests require their own agreed fixtures and cleanup/rollback plan.

This review provides no production-consent claim: fictional participant/guardian booleans, two hardcoded media records and fingerprints do not model every person pictured, real permission evidence, secure arbitrary uploads, private storage or complete withdrawal propagation. In-memory sessions and preview notifications likewise remain separate deployment limitations.
