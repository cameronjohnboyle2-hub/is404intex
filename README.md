# SRCA INTEX Project

## Brand assets

The SR&C logo combines a teal water drop, golden rising sun, and green leaf above the stacked Solomon / Rise & Care / ASSOCIATION wordmark. The [SVG masters, transparent PNGs, and vector PDFs](frontend/public-site/public/brand/) are included in the submission code zip at `frontend/public-site/public/brand/`. Use `srnc-wordmark-color.svg` for the full lockup and `srnc-mark-color.svg` for compact placements. Both have black and white versions and come with 512 px mark and 1200 px wide lockup PNGs. The public favicon uses the same mark. See [BRAND.md](frontend/public-site/BRAND.md) for palette, usage, and export instructions.

Thursday’s remaining work for Lex and Nolan is in [What Lex and Nolan still need to do](docs/LEX_NOLAN_DEADLINE_HANDOFF.md).

## Shared test database

The team uses the Supabase project `https://lverszixphezoppnqipl.supabase.co` for testing. The 27 application tables are in **`srca_demo`**, not `public`. Select `srca_demo` in the Supabase Table Editor, or qualify names in SQL:

```sql
SELECT * FROM srca_demo.project;
```

The project contains fictional Jacob and Sarah example records. It is for testing; the graded deployment still requires PostgreSQL-compatible AWS RDS or Aurora. The Supabase project's default branch can be labeled `main / PRODUCTION` even though this project is used for testing.

Ask the project owner for individual access. Keep passwords, tokens, and secret/service-role keys in ignored local environment files or an approved secrets manager, never in GitHub or frontend/mobile code. The URL does not grant database access.

Row-level security is enabled. Browser and authenticated app access are currently blocked; the team must configure and test narrowly scoped grants and policies, and expose the custom schema if using the Data API, before connecting clients. Do not disable security controls to bypass this work. Coordinate before changing or resetting the shared schema or data; the old reset script deletes it. See [AGENTS.md](AGENTS.md#shared-supabase-test-database) for integration notes.

## Database ERD

This is a simplified, executive-friendly view of the proposed SRCA database, based on the revised database tables. The diagram summarizes key relationships; link tables and some technical tables are omitted. Required and optional relationships should be confirmed before implementation.

[Open the editable ERD in FigJam](https://www.figma.com/board/AqiaJGVZUu4yVLZi1XaLpC/SRCA-Database-%E2%80%94-Executive-ERD)

> Team note: Please keep the ERD in the README. Feel free to move this section within the file wherever it best fits.

```mermaid
erDiagram
    PILLAR ||--o{ PROJECT : guides
    BUSINESS o|--o{ PROJECT : "associated with"
    PILLAR }o--o{ INQUIRY : "selected in"
    STAFF o|--o{ INQUIRY : "assigned to"
    PROJECT ||--o{ FIELD_ENTRY : has
    STAFF o|--o{ FIELD_ENTRY : records
    FIELD_ENTRY ||--o{ FIELD_RESULT : contains
    FIELD_ENTRY }o--o{ STORY : documents
    FIELD_ENTRY }o--o{ PHOTO : documents
    PROJECT }o--o{ STORY : features
    PROJECT }o--o{ PHOTO : features
    STORY o|--o{ CONSENT : "has records"
    PHOTO o|--o{ CONSENT : "has records"
    PAGE o|--o{ WEBSITE_CONTENT : contains
    PROJECT o|--o{ WEBSITE_CONTENT : "referenced by"
    BUSINESS o|--o{ WEBSITE_CONTENT : "referenced by"
    STORY o|--o{ WEBSITE_CONTENT : "referenced by"
    PHOTO o|--o{ WEBSITE_CONTENT : "referenced by"
```

Each consent record applies to either a story or a photo. The complete design and decisions are in the SRCA Database Revised Tables workbook. This overview does not replace the detailed ERD with fields and types required for the database deliverable.

## Local API integration candidate

The public and staff React builds share the Express server. Supported local workflows use PostgreSQL schema `srca_demo`: inquiries and follow-up, field submission/review, approved-only public results, and six existing text sections with draft/publish/withdraw. The two media fixtures are fictional; general creation/upload and production offline sync remain unavailable.

For local development, copy the root and both frontend `.env.example` files to ignored `.env` / `.env.local` files. Set `LOCAL_DATABASE_URL` to your existing local database, opt in with `ENABLE_LOCAL_STAFF_AUTH=true` and `ENABLE_LOCAL_INQUIRIES=true`, and configure password hashes for active fictional staff. Never commit credentials. The frontend local-test flags are opt-in and require rebuilding when changed. Existing data/schema must be preserved; do not run local setup SQL on the shared database.

Run `npm --prefix frontend/public-site test`, `npm run test:local`, and `npm run build`. `npm start` uses local HTTPS; `PORT=3001 npm run start:local-http` explicitly enables loopback-only development HTTP without changing system certificate trust.

See [contract alignment](local-setup/CONTRACT_ALIGNMENT_REPORT.md), [browser workflow checks](local-setup/BROWSER_E2E_CHECKLIST.md), and [Supabase readiness](database/SUPABASE_READINESS.md). The project URL identifies Supabase but does not provide a PostgreSQL login. Hosted connection setup and catalog comparison are separate from approval to change shared schema or seed data. Current prototype routes remain local-only until a hosted integration is reviewed.

## Local staff management

Admin-only staff creation, editing, role assignment, password reset, deactivation, and protected deletion are implemented locally. Editors can manage and export only their assigned inquiries. See [staff management setup and verification](local-setup/STAFF_MANAGEMENT.md). The new migration has not been applied to Supabase.

## Duo staff sign-in

Staff sign-in uses Duo's Universal Prompt after the existing primary sign-in. Create a **Web SDK** application in Duo Admin, grant access to the staff Duo users, and set `DUO_CLIENT_ID`, `DUO_CLIENT_SECRET`, and `DUO_API_HOST` in the ignored root `.env`. Set `DUO_REDIRECT_URI` to the exact HTTPS callback URL registered for that Duo application; for the current local server it is `https://localhost:3000/auth/duo/callback`. The Node server needs outbound HTTPS access to Duo. Duo credentials stay server-side and must be supplied through AWS Secrets Manager for deployment.

Duo users must be active, allowed by the Web SDK application's access policy, and use a Duo username matching their staff email. The current local server uses in-memory login sessions, so this flow is for a single local server process; a multi-instance deployment needs shared session and pending-login storage before enabling Duo there. `DUO_REQUIRED` defaults to `true`; setting it to `false` temporarily restores the single-factor flow and should not be used for a deployed staff portal.

## Nolan to Lex database AWS configuration handoff

Start with [the database AWS handoff](database/aws-handoff/README.md). It contains the complete fresh-installation schema, minimal seeds, runtime-role/RLS setup, verification, secure Admin bootstrap, local/Supabase tests, and step-by-step instructions for Lex’s AI. Review its production application integration gate before deploying; a database import alone does not enable the current development-only backend on Beanstalk.
