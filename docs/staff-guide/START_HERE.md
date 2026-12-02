# SR&C staff workspace: quick start

## Before using it with real work

**Production readiness is still pending.** The staff screens are available, but the current `/auth/me` response supplies identity without the capability list the portal requires. Field, inquiry, content, and approved-results feeds are configuration seams; they are not connected to a production database. Field sync and private media upload are not ready. Do not use the local demo for real people, receipts, or inquiries.

The procedures below describe the visible interface and, where marked, the explicitly fictional local demo. For live records, wait until Lex confirms sign-in and capabilities, Nolan confirms the data services, and SR&C accepts the workflow.

## Run the fictional demo

From the repository root in PowerShell:

```powershell
cd frontend/staff
npm install
npm run dev:demo
```

Open:

- Admin workspace: <http://127.0.0.1:4174/staff/admin>
- Field workspace: <http://127.0.0.1:4174/staff/field/>

If port 4174 is occupied, use a free port explicitly, for example:

```powershell
npm run dev:demo -- --port 4188 --strictPort
```

Then replace `4174` with `4188` in the two addresses above. The app must keep the `/staff/` base path.

The yellow **Fictional local demo** notice means all names, inquiries, records, decisions, and figures are examples. In demo mode, the Admin / Editor / Viewer selector changes a simulated role; it is not a real account. Records live in this browser's local IndexedDB. They are not sent to the organization or server. Use fictional values only.

## Main tasks

1. **Review a field record:** in Admin, choose **Field submissions**, open a pending record, read its visit details and consent, and review any evidence you are allowed to see. Approve only when the required consent checks are complete. Otherwise leave it pending or choose **Reject with reason** and enter a reason. Approval refreshes the pending count. An approved record without public-sharing consent stays private.
2. **Follow up on an inquiry:** choose **Inquiries**, open an item, and contact the person only through a separately approved communication method. After follow-up has happened, choose **Mark responded**. This button changes the tracking status; it does not send a reply. The current screen shows an owner but has no assignment control, and it does not send notifications.
3. **Work with website content:** choose **Website content** and open an item. Use **Save draft** and wait for confirmation before treating edits as saved. Use **Preview draft** to inspect the proposed copy. Publish only after story/profile consent and any required guardian and participant permissions are confirmed. Use **Withdraw** on a published item that must be removed. The demo's seeded draft lacks guardian consent, so its Publish control is disabled. The preview was retested successfully in an unmerged frontend candidate; `main` and production remain pending that candidate and separate acceptance. See [validation notes](VALIDATION.md).
4. **Export inquiries:** an authorized Admin can choose **Download CSV** in the inquiry list. In the demo this downloads `srnc-demo-inquiries.csv` to this device and includes the visible inquiry tracking fields. It is fictional demo material. In production, access is intended to require the `inquiry.export` capability; production export behavior still needs verification.

## Sign in and sign out (production only)

Use the organization's confirmed staff sign-in entry at `/staff/sign-in`. The current source has password, Google, and Facebook handlers, but provider credentials and an allow-listed staff account must be configured by the auth owner. The staff scope also requires MFA; an MFA flow is not implemented. Do not use the demo role selector as a substitute for sign-in.

When a real signed-in staff header is available, choose **Sign out**. The app calls `POST /auth/logout` and returns to `/staff/sign-in`. The local fictional demo has no real sign-in or sign-out session. No real credentials were entered during this guide's validation.

## If something fails

- If a save or sync is not confirmed, stop and keep the current form open. In demo mode, “saved on this phone” means local browser storage only. It does not mean a server received the record.
- If the page says a feed is unavailable, do not infer that its count is zero. Wait for the service owner to confirm the connection.
- If you see a session-expired message, the current app clears the protected workspace view. Draft edits are not autosaved. Do not assume an edit was saved unless the save was confirmed. After signing in again, check for a confirmed draft; if the save was interrupted or uncertain, ask the service owner what the approved recovery step is. Do not copy private information to an unapproved place.
- If an action reports an error or an unconfirmed change, do not repeatedly submit it; ask the service owner to check whether it was saved.

## Related references

- [Full workflow guide](WORKFLOWS.md)
- [Manual validation and limitations](VALIDATION.md)
- [Staff walkthrough acceptance record template](CLIENT_ACCEPTANCE_RECORD.md) — blank template only; no client acceptance is claimed.
- [Maintainer and operational handover checklist](OPERATIONS_HANDOFF.md)
- [Staff frontend setup and service contract notes](../../frontend/staff/README.md)
- [Staff scope](../../STAFF_ADMIN_FEATURES.md)
