# Staff Admin Site Features

Use this file for staff admin release priorities and the [Trello Product Backlog](https://trello.com/b/6kmwlRRc/intex-trello-board) for developer assignments and estimates. **MH** = Must Have, **SH** = Should Have, **CH** = Could Have, **WH** = Won’t Have this release. IDs refer to the original client wishlist. An asterisk marks a proposed scope or priority change.

#### Staff access and dashboard

| Backlog item | What to build | Priority |
|---|---|---|
| Let staff sign in and out | Add staff sign-in, MFA, and sign-out. Require a valid session for portal pages and APIs. #24–25 | MH |
| Enforce staff permissions | Define what admins, editors, and viewers can do. Enforce those permissions on the server for viewing, editing, approving, publishing, and exporting. #26 | MH |
| Show what needs attention | Show the live count of field submissions awaiting review and link it to the queue. This covers the IS 403 logged-in metric. | MH |
| Manage staff access | Let an admin grant, change, or revoke staff access. Document how staff recover a lost login or MFA device. New item | SH* |

#### Field records and public results

| Backlog item | What to build | Priority |
|---|---|---|
| Find and open field submissions | List incoming school-fee and wash-station records. Filter by review status and open a record to see its details, evidence, and consent status. #69 | MH |
| Approve or reject a field submission | Save the decision, reviewer, timestamp, and reason if rejected. Refresh the queue and dashboard count after the save. Only Admins can decide; an Admin may approve their own submission, and every other role needs an Admin's approval (decided December 2, 2026). #69 | MH |
| Share approved field results with the public site | Agree on the fields the website can read. Supply approved records for public results, pillar pages, and the map. Keep receipts and private evidence inside the portal. #70 | MH |

#### Inquiries and follow-up

| Backlog item | What to build | Priority |
|---|---|---|
| Receive inquiries and acknowledge them | Save public form submissions to the staff inbox. Apply spam protection and rate limits, then send an acknowledgment after a successful save. #33, #35 | MH |
| Assign an inquiry and notify the owner | Let staff assign one person to follow up. Notify that person and show the current owner on the inquiry. #29, #34 | MH* |
| Track which inquiries need a response | Give staff a way to mark an inquiry as responded to. Flag inquiries still awaiting a response after five business days. #37 | MH |
| Export inquiries as CSV | Give admins a CSV export from the inquiry inbox. Verify that other roles cannot export through the API. #32 | MH |
| Manage contacts and relationships | Add donor and partner records, notes, additional contacts, and the full inquiry status workflow. Add filters for type, status, pillar, and owner. Match repeat submitters by email. #27–28, #30–31, #36 | SH |

#### Website content and consent

| Backlog item | What to build | Priority |
|---|---|---|
| Edit website content | Build a shared editor for pages, results, business profiles, and stories, with fields appropriate to each type. Identify which results staff can edit and which come from field records. #39–42 | MH |
| Save, preview, and publish changes | Keep drafts private until an editor or admin publishes them. Let staff preview the draft before it goes live. #43–44 | MH |
| Check and record consent before publication | Record who consented and when. Require guardian consent for photos of children before publication. #46–47 | MH |
| Withdraw a published story or photo | Let authorized staff remove it from public view and verify that it disappears from the public site. #48 | MH |
| View previous content versions | Keep a history of published versions so editors can see what changed and who changed it. #45 | SH |

#### Release and handoff

| Backlog item | What to build | Priority |
|---|---|---|
| Define the record actions staff need | For each record type, list the actions and allowed roles. Implement those actions in the relevant workflow, including correction or removal where staff need it. #38 | MH* |
| Make staff screens accessible and forms clear | Check keyboard navigation, focus, labels, contrast, and image descriptions. Add clear consent language where forms collect personal information. #88, #90 *(all three parts)* | MH |
| Deploy securely and hand over ownership | Coordinate HTTPS across all three parts with the deployment team and document who at SR&C owns the production accounts and domains. #83 *(all three parts)*, #92 | MH |
| Test a backup restore | Restore a backup into a test environment and verify that core records can be read. Record the steps and the result. #86 | MH |
| Write the staff guide and technical README | Have a staff user follow the guide to publish an update, approve a field entry, and export inquiries. Document setup and deployment in the README. #93–94 | MH |
| Log staff changes and exports | Record who performed a staff change or export, what it affected, and when it happened. #84 | SH |
| Automate backups and document routine operations | Schedule daily backups and write a short runbook for backups, restore, and common problems. #85, #95 | SH |
| Review what data the portal collects | Review each form, record, and export and remove fields SR&C has no operational reason to collect. #89 *(all three parts)* | SH |
| Send email from SR&C’s domain | Configure the sender domain with SPF, DKIM, and DMARC. Verify that inquiry receipts and staff notifications arrive. #91 | SH |

#### AI and university workflows

| Backlog item | What to build | Priority |
|---|---|---|
| Keep humans in control of AI | If AI ships, let staff override triage, require approval before external sharing, exclude beneficiary personal information and photos without consent, and keep manual workflows usable when AI is unavailable. #75, #80–82 | MH if AI ships* |
| Suggest inquiry categories and flag spam | Suggest type, pillar, and likely value. Surface suspected spam for staff review. #72–73 | SH |
| Show sources for figures in AI donor drafts | If donor drafts ship, link each figure to its approved source records. #79 | SH if donor drafts ship |
| Add AI owner suggestions and override logging | Suggest an inquiry owner and record staff corrections so the team can evaluate triage accuracy. #74, #76 | CH |
| Draft replies and donor updates | Generate editable inquiry replies or donor updates from approved material for staff review. #77–78 | CH |
| Review university applications and release milestone funding | Keep rubric-based scoring and milestone disbursement in the future-build plan. #15–16 | WH |

**Proposed scope changes for team confirmation.** Move basic inquiry assignment from SH to MH so staff notifications have a recipient. Replace blanket CRUD with workflow-specific actions. Make the AI safeguards mandatory for any AI feature that ships, with manual workflows available from day one. Staff access management is a new SH item.

**First integration test.** A school-fee submission arrives from the field app, appears in the staff queue, gets approved, and contributes to a public result.
