# SR&C staff and field frontend

This module contains the staff admin workspace and the portrait field app. It is intentionally isolated from the repository's original staff sign-in preview and from the public homepage module.

## Local run

From this directory, run:

    npm install
    npm run dev:demo

Open http://127.0.0.1:4174/staff/admin for the staff workspace and http://127.0.0.1:4174/staff/field/ for the portrait field app. The app is marked Fictional local demo throughout. Browser IndexedDB is the demo database. Its records are not uploaded to a service.

Build with `npm run build`. Production mode requires a valid staff session and shows unavailable feeds for endpoints or read permissions that have not been connected. It does not load demo records as a fallback.

## Screens and flows

- Admin overview: review, verified and public-result counts; six-month program activity; community summary.
- Field submissions: pending/approved/rejected filters, consent checks, private evidence, approval and rejection reason.
- Public results: derived only from approved records with sharing consent; personal references and evidence are omitted.
- Inquiries: ownership and age indicators, status filters, local responded state, fictional CSV export gated to the simulated Admin role.
- Website content: private draft editing/preview, consent-gated demo publish/withdraw, read-only field-derived summaries.
- Field app: school-fee or water/wash visit entry, private notes, participant/guardian/public consent, local photo compression and private evidence, IndexedDB save, offline state, sync queue, failure and conflict demonstrations.

The role selector and all seed records are demo fixtures. Hiding controls in the UI is not authorization. Express must authorize every read and mutation.

## Backend adapter and permissions

`src/api.js` is the frontend's one integration boundary. Configure these Vite variables without putting secrets in the frontend:

| Variable | Purpose |
|---|---|
| `VITE_STAFF_API_BASE_URL` | Optional same-origin prefix applied to configured data endpoint paths, such as `/api`. |
| `VITE_STAFF_SESSION_ENDPOINT` | Authenticated session bootstrap. Defaults to the verified root route `GET /auth/me`, outside the optional data prefix. |
| `VITE_STAFF_FIELD_ENTRIES_ENDPOINT` | Field collection used for GET and POST. An entry is updated with PATCH at the collection path plus its URL-encoded ID. |
| `VITE_STAFF_FIELD_SYNC_ENDPOINT` | Optional POST endpoint for queued field sync. This requires explicit server acknowledgment and is separate from field collection saves. |
| `VITE_STAFF_INQUIRIES_ENDPOINT` | Inquiry collection used for GET and POST. An inquiry is updated with PATCH at the collection path plus its URL-encoded ID. |
| `VITE_STAFF_CONTENT_ENDPOINT` | Content collection used for GET and POST. Content is updated with PATCH at the collection path plus its URL-encoded ID. |
| `VITE_STAFF_PUBLIC_RESULTS_ENDPOINT` | Approved-only public results feed used by the staff summary. It is fetched only with `results.read`. |

Collection reads accept JSON arrays or `{ "items": [...] }`. Session JSON can use Lex's existing `{ "email", "name" }` shape or return `{ "user": { "id", "email", "name" }, "capabilities": { ... } }`. Until Lex supplies explicit capabilities, production users are read-only. Read capabilities are `field.read`, `inquiry.read`, `content.read`, and `results.read`. Mutation capabilities are `field.submit`, `field.sync`, `field.review`, `field.evidence.read`, `inquiry.update`, `inquiry.export`, `content.edit`, and `content.publish`. Demo-mode preview roles remain isolated from production authorization.

Expected adapter payloads for Nolan's route design are as follows. Field collection GET returns a minimized list and must omit `privateEvidence` blobs and other fields the caller cannot read. Field POST accepts a field entry with a stable `clientId` and returns `{ "item": { ...savedEntry } }` or the saved entry with an `id`. Field PATCH receives either `{ "status": "approved", "approvedAt": "...", "approvedPublicly": true, "review": { "action": "approved", "reason": null, "clientReviewedAt": "..." } }` or the corresponding rejection decision with a required reason. The server records the authoritative reviewer and timestamp itself and rechecks consent. Inquiry PATCH receives `{ "status": "responded", "respondedAt": "..." }`. Content PATCH receives the full edited content record from the editor. The approved public-results GET must filter to records with valid consent and omit private identifiers and evidence. These request shapes are an explicit frontend handoff contract proposal, not a description of deployed endpoints.

`/auth/me` currently returns identity without capabilities. Lex needs to add the explicit capabilities object before production navigation can expose any staff data. Sign-out calls Lex's `POST /auth/logout` route. Field and inquiry collection POST/PATCH, content PATCH, and approved-results GET still require Nolan's confirmation and implementation.

All requests use the same-origin session cookie, reject redirects, and accept JSON responses (or 204 after an accepted update). The frontend requires a saved record response for a new field submission and does not report a save after an HTML error page. Every endpoint must be a same-origin path. Endpoint values are config seams for Nolan and Lex to wire, not claims that those APIs already exist.

The Express service must authorize every request independently of UI controls, validate and audit decisions, enforce consent before publication, and filter each response to the signed-in user's capability. Field collection responses should contain only the list data the user may view. Keep private evidence out of list results and provide it only through a future detail/media contract after `field.evidence.read` is authorized. Production field submission currently rejects attached photo blobs until Lex supplies a secure upload endpoint and resumable/private media rules. The online field submission adapter is in place, but production offline queuing and background media retry need a server and device-storage contract before being represented as complete.

Lex's merged authentication change currently lives on the `Website` branch, while the frontend integration is on `main`. Its verified UI routes are `GET /auth/me`, `POST /auth/logout`, and login callbacks to `/auth/password`, `/auth/google`, and `/auth/facebook`. Port Lex’s auth changes to `main` in a separate PR, preserving the shared Express routes. Nolan still needs to provide the production database collection contracts, inquiry routing/notification behavior, and consent-gated public results feed.

public/field/sw.js is scoped to /staff/field/; review cache invalidation and private-data handling before production use. The demo stores local attachments in IndexedDB and never performs network upload. No database schema, Express source, auth policy, or production service was changed here.

## Current local PostgreSQL integration (December 2, 2026)

The historical integration proposals above describe the original handoff. In the current local checkout, password sessions return explicit Admin/Editor/Viewer capabilities; inquiries, supported text content, fictional media review and local field review are backed by Express and PostgreSQL. The existing Public results view now reads `/api/staff/public-results` when `VITE_LOCAL_FIELD_TEST=true`, with server-side review/consent filtering and minimized fields. No demo-store fallback is used for failed database feeds.

Run `npm run test:local` from the repository root for repeatable local API/database verification. See `local-setup/LOCAL_INTEGRATION_REPORT.md` for coverage, browser certificate limitations and remaining scope boundaries. Keep all development local; do not follow historical remote-integration suggestions without new authorization.

## Local contract alignment

The current local API accepts the shared full content-record PATCH shape, and returns the documented public results/pillar feed at `/api/public-content`. Admin, Editor and Viewer capabilities are enforced per operation. The old fictional `Staff` database role is a compatibility alias for Editor; its existing rights are preserved. New content creation and draft title/type changes remain unavailable under the existing schema.

See `local-setup/CONTRACT_ALIGNMENT_REPORT.md` for source decisions, the file review order, test results and pre-push checks. This local candidate has not been pushed or remotely integrated.
