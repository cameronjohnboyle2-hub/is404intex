# Staff workflow guide

Use this document with [Quick start](START_HERE.md). Every workflow is conditional on a production sign-in, server permissions, and the relevant service being available. The local demo is fictional and uses this browser's IndexedDB.

## Field submissions

1. In the Admin workspace, choose **Field submissions**. The queue has Pending, Approved, Rejected, and All entries filters. Open a record to see its visit details.
2. Compare the type of work, community/site, date, project, amount when applicable, private reference, and field note with the source materials available to your authorized role.
3. Read the consent panel. Check participant consent, guardian consent when a child is involved, consent for people shown in evidence, and permission for anonymized public sharing. Open private evidence only if your account has evidence access. Keep receipts and identifiable details inside the staff tools.
4. If all review checks are satisfied, choose **Approve submission**. In a connected system, the server must confirm the decision, reviewer, and audit history before the queue is refreshed. If public sharing was not authorized, the approved record must remain out of public results.
5. If required consent is absent or the record cannot be verified, leave it pending. If rejecting is the correct outcome, choose **Reject with reason**, enter a clear reason, and save. The screen requires a reason. Do not use the local demo to decide anything about a real person.

**Local demo note:** the approval action changed a fictional pending record to Approved and refreshed the queue count from two pending records to one. Because its public-sharing consent was not confirmed, the message said it stayed private. This is local IndexedDB behavior; it does not establish a server write or public result.

## Inquiries and follow-up

1. Choose **Inquiries** and use Awaiting response, Responded, or All inquiries to narrow the list. The row shows support type, organization, program area, location, owner, received date, and any overdue indicator.
2. Open an inquiry to read the message and current owner. Contact the person only using a separate, approved channel. **Mark responded** records that follow-up has already occurred; it does not write or send a reply message.
3. The current screen has no control to change the owner and the demo explicitly says assignment and notifications are not connected. Ask SR&C's designated inquiry owner to confirm who should follow up; do not assume that the displayed owner was notified.
4. To download a CSV, an authorized Admin selects **Download CSV**. The current UI exports subject, type, organization, pillar, location, owner, status, and received date. Follow the organization's approved handling instructions for any real export; this guide does not set a storage or retention policy.

**Local demo note:** marking one fictional inquiry responded reduced the awaiting count and explicitly stated no message was sent. The local Admin download created `srnc-demo-inquiries.csv` containing fictional rows on this device. Neither action contacted a person or backend.

## Website content and consent

1. Choose **Website content** and open an editorial page, story, or business profile. Field-derived results appear in a separate read-only panel; change their source field record instead of editing a copy.
2. Review the title, type, and public copy. **Save draft** saves a private draft when the content service confirms the change. **Preview draft** is intended to show the public copy without private evidence or beneficiary references.
3. Before publication, confirm story/profile sharing permission, permission for each referenced person, and guardian consent for each child described or shown. If a check is incomplete, leave the item in draft and resolve consent through the organization's approved process. The UI disables Publish when its checks fail.
4. When an authorized editor has completed consent checks, **Publish** asks the content service to update publication state. Verify its confirmation before treating the change as live.
5. For an item that is already published, **Withdraw** asks the content service to remove it from the public site. Confirm both the staff status and the public result after the service has verified removal.

**Preview status and demo limitation:** the earlier manual run against `main` at `5377db805a47ac341f8d5ba6b606b840c3e8d483` showed a blank page after clicking Preview draft. The staff frontend owner's separate PR11 candidate at `b43404cc455252ff3e5c8e1b240df49a4fef1ee6` was manually retested in its own fictional demo: preview opened, closed, and reopened with the copy visible at 1440 px and 390 px. That candidate is still unmerged; this does not establish that `main` or production is fixed or accepted. The seeded fictional draft still lacks guardian consent and Publish remains disabled. Positive publication was not attempted.

## Field app: recording and local status

The portrait Field workspace has Home, **Record Data**, and **New Note** tabs. The record form offers school-fee support or Water & wash station, a title, community, school/station, date, private participant reference, notes, private receipt/photo, and consent choices. School-fee records also have a fee amount. A child record requires guardian consent before saving. A private note is excluded from public results.

In the explicitly labeled local demo, **Save on this phone** stores a fictional record in browser IndexedDB. The status card and saved-work list show local/simulated state. **Sync now**, offline toggles, and failure controls simulate behavior in the demo and do not connect to a server. Do not describe a local save as delivery to the staff queue.

For production, the field service must be connected first. The current staff code leaves unsent production work in the open form when the field service is not configured, and private-photo upload requires a secure media service. Lex owns confirmation of the field sync/media workflow; Nolan owns the collection and review contract.
