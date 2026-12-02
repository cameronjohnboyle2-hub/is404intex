# Manual validation record

## Environment

- Checkout: `C:\Users\camer\Documents\INTEX\overnight-work\staff-guide`
- Branch: `docs/overnight-staff-guide`
- Demo command: `npm run dev:demo -- --port 4188 --strictPort` from `frontend/staff/`
- Browser: Google Chrome, local URL `http://127.0.0.1:4188/staff/admin`
- Mode banner: **Fictional local demo — No backend session or public site is connected**
- Browser data store: this origin's IndexedDB only; no service, shared database, real inquiry, or real identity was used.
- The usual `4174` and `4175` ports were already occupied, so the isolated validation instance used 4188. The demo startup script automatically selected 4176 when initially started without a strict alternate port; that process was stopped immediately.

## Observed outcomes

- **Role-denied route — observed:** choosing simulated Viewer on a field record displayed “Access unavailable. Your signed-in account does not have permission to view this section.” This is a demo-only UI state and does not prove production/server authorization.
- **Missing-consent block — observed:** a fictional draft identified missing guardian consent; Publish was disabled and the page stated that publishing was blocked. No content was published.
- **Approval and pending-count refresh — observed:** the fictional queue began with two pending entries. Approving the school-fee example changed its status to Approved, the queue badge fell to one, and the UI stated the entry stayed private because sharing consent was absent.
- **Withdrawal — observed:** withdrawing an already-published fictional page changed the visible status to Withdrawn. Reload kept that local IndexedDB state and the Withdraw control was no longer present. This did not change any public website.
- **Inquiry follow-up — observed:** marking one fictional inquiry responded reduced the awaiting-response count from two to one. The UI explicitly said no message was sent.
- **CSV export — observed:** Admin download produced `C:\Users\camer\Downloads\srnc-demo-inquiries.csv` (239 bytes). Its header was `Inquiry, Type, Organization, Pillar, Location, Owner, Status, Received`; the downloaded row contained the seeded fictional practicum inquiry. The file is local demonstration output, not a real inquiry export.
- **Preview draft — failed during validation:** clicking the visible Preview draft button blanked the page in Chrome; a reload restored the editor. The same happened after a second click. No preview rendering was confirmed; the staff frontend owner should reproduce and resolve this before training on that control.

## Not verified / pending

- A successful Publish action was **not** verified. The seeded draft is missing guardian consent; the editor has no control to grant consent, and there was no other eligible draft. No fixture was altered to simulate approval.
- Reject-with-reason control labels and required-reason behavior were inspected in source; the action was not submitted in the manual walkthrough.
- Production sign-in, session expiration, sign-out, server-side permission enforcement, inquiry assignment/notifications, API writes/read-back, public publication/withdrawal, CSV authorization, field sync/media upload, AWS deployment, and a backup restore were not tested.
- The guide was not followed by an SR&C staff user. Client acceptance remains pending.

## Source and related checks

The workflow labels and routes were checked against current `frontend/staff/src/admin.jsx`, `field.jsx`, `context.jsx`, `store.js`, `api.js`, `frontend/staff/README.md`, and `server.js`, plus the separate staff worker's `OVERNIGHT_VERIFICATION.md`. That worker reports 8 production-mode UI tests and 1 local IndexedDB retry test, plus a production-mode frontend build; those are their checks, not tests run by this documentation checkout. See [maintainer handoff](HANDOFF.md) for service boundaries and owner actions.
