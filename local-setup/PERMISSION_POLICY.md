# Approved staff permission policy

Implemented locally on `feat/staff-management-local`. No push, Supabase migration or remote database change was made for this policy. The local app continues to select local PostgreSQL.

## How enforcement works

1. Express verifies the session, reloads the active staff record, and derives capabilities from `local-permissions.js`. Unknown roles have no access.
2. Every protected endpoint checks its required capability. Record-sensitive queries also check ownership; React button state is never the authorization boundary.
3. Inquiry changes lock the inquiry row while checking ownership and saving the change. Admin reassignment/removal and Editor removal requests cannot race past these checks. PostgreSQL prevents duplicate pending requests.
4. Data is filtered before leaving Express: Editors receive only assigned inquiry details; Viewers receive inquiry counts with an empty record collection. Editors see their own field details plus approved non-sensitive summaries. Viewers receive approved summaries only, without private notes, participant references, amounts, consent or evidence.
5. React uses server-supplied capabilities and record ownership to show the corresponding controls. Direct requests remain subject to the same backend checks.
6. Staff account edits invalidate sessions; active access and roles are rechecked on protected requests. Password values never appear in staff API responses or audits.

## Rules on existing workflows

| Record | Admin | Editor | Viewer |
| --- | --- | --- | --- |
| Staff accounts | Create/edit/assign roles/reset passwords/deactivate; delete only unreferenced accounts; no self-removal or final-Admin removal | No management access | No management access |
| Inquiry details | All | Assigned inquiries only | Counts only, no messages or contact details |
| Inquiry follow-up and CSV | All; assign/reassign/remove owners | Mark own inquiries responded, view their previews and export own records; request removal only | No changes or export |
| Field submissions | All details; approve/reject only a different staff member's submission | Submit; view own details and approved summaries; cannot approve/reject | Approved summaries only |
| Page text slots | Draft/edit/preview/publish/withdraw | Draft/edit/preview/publish/withdraw | Read-only text/previews |
| Existing media examples | Verify consent, publish only with valid consent/review, withdraw | Cannot verify consent; can publish already verified eligible examples or withdraw | Approved public examples only, no review fingerprints/private review metadata |
| Public results | Read approved summaries; no direct override of calculated counts | Same | Same |

Existing media remains limited to the two fictional prototype examples. There is no general private-media upload or evidence-delivery endpoint. The policy does not certify a complete real-world consent system.

## Editor assignment-removal workflow

An assigned Editor can submit an optional reason (up to 1000 characters). A pending request does not change ownership, remove responsibility, or remove access. Editors cannot invoke assignment/removal or decision endpoints. An Admin sees a `Removal requested` marker in the inquiry list and pending reasons in the inquiry's assignment panel.

The Admin may remove the owner, reassign to another active Admin/Editor, or decline the request. Owner removal/reassignment resolves pending requests; a decline preserves the assignment. After removal/reassignment, the previous Editor receives no further inquiry details, previews or export rows for that inquiry. Audit history is retained.

Local migration: `database/migrations/20261202_inquiry_removal_requests.sql` adds the private RLS-enabled request table and a unique pending-request index. Apply it separately to any future environment before enabling this code there.

New endpoints:

- `POST /api/staff/inquiries/:id/removal-request`: assigned Editor only.
- `GET /api/staff/inquiries/:id/removal-requests`: Admin only.
- `POST /api/staff/inquiries/:id/removal-requests/:requestId/decline`: Admin only.
- Existing Admin assignment endpoint now accepts `staffId: null` to remove an owner.

## Policy for future, currently unavailable actions

The approved rules also cover future inquiry correction/notes/reopening/archiving, field corrections, general story/media/consent creation, business profiles and manually entered public results. Those workflows are not created by this permission change. Their unavailable routes remain denied/404; new capabilities are denied unless explicitly defined.

When those features are implemented: Editors may maintain assigned inquiry details and archive their own inquiries; only Admins permanently delete confirmed spam/test inquiries. Field corrections require recorded review rather than silently changing approved results. Only Admins verify consent, and no role bypasses missing consent. Editors can prepare/publicize eligible stories and business drafts while private contacts/evidence remain limited to the responsible staff. Viewers see public stories and non-sensitive summaries. Manually entered result figures require an Admin-approved source; calculated figures change only through reviewed source corrections. Referenced accounts/records and consent/publication history are preserved using deactivation, withdrawal, correction or archiving instead of blanket deletion.

## Verification

Local HTTP/database tests cover assigned-only inquiry payloads and exports, Viewer count-only responses, concurrent duplicate removal requests, unchanged ownership while pending, Admin decline/removal, denied Editor reassignment, loss of access after removal, private field redaction, Admin-only independent review and denied Editor consent verification. Staff UI tests cover the request form, Admin removal controls, Viewer summary screen and disabled self-review. Test-created records are cleaned and temporary servers stopped. This does not claim new hosted/browser end-to-end verification.
