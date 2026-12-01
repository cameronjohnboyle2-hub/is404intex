# SR&C staff and field frontend

This module contains the staff admin workspace and the portrait field app. It is intentionally isolated from the repository's original staff sign-in preview and from the public homepage module.

## Local run

From this directory, run:

    npm install
    npm run dev:demo

Open http://127.0.0.1:4174/staff/admin for the staff workspace and http://127.0.0.1:4174/staff/field/ for the portrait field app. The app is marked Fictional local demo throughout. Browser IndexedDB is the demo database. Its records are not uploaded to a service.

Build with npm run build. Production mode intentionally shows a service-connection panel until real contracts are wired.

## Screens and flows

- Admin overview: review, verified and public-result counts; six-month program activity; community summary.
- Field submissions: pending/approved/rejected filters, consent checks, private evidence, approval and rejection reason.
- Public results: derived only from approved records with sharing consent; personal references and evidence are omitted.
- Inquiries: ownership and age indicators, status filters, local responded state, fictional CSV export gated to the simulated Admin role.
- Website content: private draft editing/preview, consent-gated demo publish/withdraw, read-only field-derived summaries.
- Field app: school-fee or water/wash visit entry, private notes, participant/guardian/public consent, local photo compression and private evidence, IndexedDB save, offline state, sync queue, failure and conflict demonstrations.

The role selector and all seed records are demo fixtures. Hiding controls in the UI is not authorization. Express must authorize every read and mutation.

## Integration boundary

The owning Express/PostgreSQL implementation was absent from the inspected Website checkout. No session, capability, inquiry, content publication, review, field sync, or media-upload route contracts were present. src/api.js therefore keeps production calls unavailable rather than guessing routes or creating a demo session. Local workflows use src/store.js through demoPort.

Before production integration, the backend owner should supply:

1. Session bootstrap returning the authenticated staff identity and explicit capabilities.
2. Field list/detail and submit/update contract with stable client IDs, validation errors, and idempotency behavior.
3. Review decision contract that enforces consent, permissions, audit history, and approved-public feed rules server-side.
4. Private media upload and access contract, including limits, retention, and child/participant consent requirements.
5. Inquiry list/detail, assignment, status, and notification contract; clarify Nolan's inquiry-save handoff and Cameron's routing/notification owner.
6. Content draft, preview, publish, withdraw, and audit contract; distinguish ordinary page copy from protected field-derived aggregates.
7. Sync outcomes for offline records: accepted, validation failed, conflict, and retryable failure, plus an approved-only public feed contract. Clarify Lex field sync and Nolan's public-feed ownership.

public/staff/field/sw.js is scoped to /staff/field/; review cache invalidation and private-data handling before production use. The demo stores local attachments in IndexedDB and never performs network upload. No database schema, Express source, auth policy, or production service was changed here.
