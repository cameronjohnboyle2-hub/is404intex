# Manual validation record

## Environment

- Checkout: `C:\Users\camer\Documents\INTEX\overnight-work\staff-guide`
- Branch: `docs/overnight-staff-guide`
- Demo command: `npm run dev:demo -- --port 4188 --strictPort` from `frontend/staff/`
- Browser: Google Chrome, local URL `http://127.0.0.1:4188/staff/admin`
- Mode banner: **Fictional local demo — No backend session or public site is connected**
- Browser data store: this origin's IndexedDB only; no service, shared database, real inquiry, or real identity was used.
- The usual `4174` and `4175` ports were already occupied, so the isolated validation instance used 4188. The demo startup script automatically selected 4176 when initially started without a strict alternate port; that process was stopped immediately.

## Preview regression: main baseline and PR11 candidate

- **Historical main baseline — failed, preserved:** this checkout at `main` SHA `5377db805a47ac341f8d5ba6b606b840c3e8d483` was the source for the earlier 4188 fictional-demo walkthrough. Clicking **Preview draft** twice blanked Chrome until reload. The seeded draft lacked guardian consent; Publish was disabled. This history remains a valid observation of that main revision.
- **Candidate source:** a separate shallow clone at `C:\Users\camer\Documents\INTEX\overnight-work\staff-guide-validation`, checked out detached at PR11 candidate `b43404cc455252ff3e5c8e1b240df49a4fef1ee6` (`feat/overnight-staff-verification`; [draft PR #11](https://github.com/cameronjohnboyle2-hub/is404intex/pull/11)). The preview fix reads `isDemo` from the staff context before rendering its local-demo caption. This clone is separate from both the documentation checkout and the staff verification worker's checkout.
- **Candidate install and launch:** `npm ci --prefix frontend/staff`, then from `frontend/staff/`, `npm run dev:demo -- --port 4189 --strictPort`. Chrome opened `http://localhost:4189/staff/admin`; using `127.0.0.1` timed out in this Chrome session, so manual verification used `localhost`. The banner visibly read **Fictional local demo — No backend session or public site is connected**.
- **Candidate preview — manually passed locally:** opened Website content → the seeded fictional draft **A community garden skills day** → **Preview draft**. The page remained rendered and displayed `PRIVATE PREVIEW · FICTIONAL DEMO`, its title, and the draft copy. Clicked **Close preview**, then **Preview draft** again; the preview rendered again. Repeated the visible-state check at 1440×900 and 390×844. At both sizes, the preview fit the viewport without document horizontal overflow. At 390 px, the consent and publication sections remained readable below the preview.
- **Guardian-consent gate — manually confirmed, no changes made:** the same seeded draft showed guardian consent **Not confirmed**, the warning that publishing stays disabled, and a disabled **Publish** button. No consent, seed, role, or publication state was changed; no publish action was attempted.
- This historical manual run used the candidate SHA above in the fictional local demo. The documentation checkout ran no automated tests or builds for that retest.
- **Independent integration check:** the corrected PR #11 head `ec4cc73b20a219069fb74d347390c9bc1f4044d7` passed the Chrome preview open/close/reopen and missing-guardian-consent gate checks at 1440×900 and 390×844 in the local integration candidate. This used the seeded fictional draft and did not change consent or publish a story. Production verification and SR&C staff acceptance remain pending.

## Observed outcomes

- **Role-denied route — observed:** choosing simulated Viewer on a field record displayed “Access unavailable. Your signed-in account does not have permission to view this section.” This is a demo-only UI state and does not prove production/server authorization.
- **Missing-consent block — observed:** a fictional draft identified missing guardian consent; Publish was disabled and the page stated that publishing was blocked. No content was published.
- **Approval and pending-count refresh — observed:** the fictional queue began with two pending entries. Approving the school-fee example changed its status to Approved, the queue badge fell to one, and the UI stated the entry stayed private because sharing consent was absent.
- **Withdrawal — observed:** withdrawing an already-published fictional page changed the visible status to Withdrawn. Reload kept that local IndexedDB state and the Withdraw control was no longer present. This did not change any public website.
- **Inquiry follow-up — observed:** marking one fictional inquiry responded reduced the awaiting-response count from two to one. The UI explicitly said no message was sent.
- **CSV export — observed:** Admin download produced `C:\Users\camer\Downloads\srnc-demo-inquiries.csv` (239 bytes). Its header was `Inquiry, Type, Organization, Pillar, Location, Owner, Status, Received`; the downloaded row contained the seeded fictional practicum inquiry. The file is local demonstration output, not a real inquiry export.
- **Preview draft on main — failed during the original walkthrough:** clicking the button blanked the page twice until reload. See the separate PR11 candidate-only manual retest above; do not erase this historical result or attribute the candidate result to main.

## Not verified / pending

- A successful Publish action was **not** verified. The seeded draft is missing guardian consent; the editor has no control to grant consent, and there was no other eligible draft. No fixture was altered to simulate approval.
- Reject-with-reason control labels and required-reason behavior were inspected in source; the action was not submitted in the manual walkthrough.
- Production sign-in, session expiration, sign-out, server-side permission enforcement, inquiry assignment/notifications, API writes/read-back, public publication/withdrawal, CSV authorization, field sync/media upload, AWS deployment, and a backup restore were not tested. The guide's save-error/session-expiry instructions describe only confirmed behavior; unsaved content drafts have no autosave guarantee.
- The guide was not followed by an SR&C staff user. Client acceptance remains pending.

## Source and related checks

The documentation worker checked workflow labels and routes against the staff frontend and Express source. See the [staff verification notes](../../frontend/staff/OVERNIGHT_VERIFICATION.md) for the separate automated fixture tests and [maintainer handoff](HANDOFF.md) for service boundaries and owner actions.
