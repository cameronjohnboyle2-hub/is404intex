# IS 402 database deliverable gap map

**Wednesday, December 2, 2026, evening:** the application now reads and writes PostgreSQL locally, including the Supabase laptop test. That closes the “application reads and writes” row for the laptop. The Excel normalization workbook, the separate surrogate-key tab, and the full field-level ERD are still absent from this repo. Nolan needs to confirm those files are in the IS 402 submission. See [What Lex and Nolan still need to do](../LEX_NOLAN_DEADLINE_HANDOFF.md).

## Evidence reviewed

- Repository `AGENTS.md` IS 402 rubric: normalization through 3NF in Excel, one step per tab; surrogate keys in a separate tab; ERD with fields/types, relationships, cardinality and optionality; PostgreSQL create **and seed** script; application reads and writes the database.
- Repository `README.md` and frontend handoff documents: executive-level data/API context only. These are not a field-level approved schema source.
- Repository file inventory searched for `.sql`, `.xlsx`, `.xls`, `.drawio`, `.erd`, `.mwb`, schema/seed/normalization/IS402-named files. No detailed schema workbook, field-level ERD, create-and-seed SQL, or authoritative field/type source was present in this checkout.
- The requested course brief URL `https://intex.schuetzler.net/projects/intex-f26` was not accessible in the read-only research tool. An additional attempt at `https://intex.schuetzler.net/projects/intex-f26/submission` also failed. No content at either path was verified here.

No schema, field types, relationships, seed values, or database behavior are inferred from the executive ERD or frontend proposal contracts. No SQL was executed and no database was read or changed.

## Rubric gap map

| Requirement | Available evidence | Status | Evidence needed / owner next action |
|---|---|---|---|
| 1NF, 2NF, 3NF normalization steps, one tab per step | No authoritative source workbook or approved relation/attribute list in checkout | Unverified / pending | Nolan supplies the actual workbook or source relation list and functional dependencies; preserve the source and complete each normalization step with rationale. |
| Separate surrogate-key worksheet | No source workbook or approved key mapping | Unverified / pending | Nolan supplies the approved natural-key and surrogate-key mapping as a separate worksheet; show referenced-key relationships without inventing IDs. |
| ERD fields and database types | Existing README contains only an executive ERD; no source field/type model found | Incomplete evidence | Nolan supplies actual database DDL or authoritative schema export plus field/type definitions. Draw every field and type from that source. |
| Relationships, cardinality and optionality | Executive ERD does not provide a verified full field-level relationship specification | Incomplete evidence | Nolan supplies FK definitions and business rules for 1:1, 1:M, M:N, nullable/required participation; reconcile against the authoritative schema. |
| PostgreSQL create script | No SQL script found in the repository inventory | Unverified / pending | Nolan supplies or creates a reviewed PostgreSQL DDL script derived from the approved schema; do not run against shared environments during documentation work. |
| PostgreSQL seed script | No approved fictional seed script or source seed dataset found | Unverified / pending | Nolan supplies approved fictional seed rows with FK order and safe values, or confirms an isolated fixture source. No Jacob/Sarah or other existing sample data copied. |
| Application reads and writes the database | Current `main` reads and writes PostgreSQL for inquiries, field review, staff accounts, and the approved public feed. Laptop and Supabase development tests recorded that behavior. | Done on the laptop. Live AWS proof still open. | Nolan and Lex repeat one fictional write, read-back, staff queue, and approved-only public result on the AWS site. |

## Exact source request to Nolan

Please provide links or paths to:

1. The authoritative submitted IS 402 workbook, including all normalization and surrogate-key tabs, if it exists.
2. The authoritative field-level ERD file and the source from which field names/types/cardinality/optionality were derived.
3. The current PostgreSQL schema/DDL (or exported definitions) including constraints, keys and nullability.
4. The approved create-and-seed SQL file, if submitted; identify which database state it targets and whether seed values are fictional.
5. A sanitized isolated acceptance record showing a fictional application write committed and read back by ID, and the corresponding staff queue behavior.
6. The current assignment rubric/brief link or downloaded copy if it differs from repository `AGENTS.md`.

Once those sources are available, compare them without overwriting originals; document conflicts and have Nolan confirm the intended authoritative version before changing any deliverable.
