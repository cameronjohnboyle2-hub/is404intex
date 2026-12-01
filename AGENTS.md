# Fall 2026 INTEX project context

This file is the shared starting point for AI agents working on BYU's Fall 2026 INTEX project. Read the current course brief, team board, and relevant code before treating a proposed feature or architecture choice as settled. The course requirements below apply even when the team changes a feature from the client's wishlist. Support the team's work and help it understand, verify, and disclose its AI use.

## Client and problem

Solomon Rise & Care Association (SRCA) is a nonprofit in the Solomon Islands. It works in education, basic human needs such as clean water and shelter, and job creation. It runs small businesses to give community members employment experience and help them become self-reliant. It needs its first web presence to earn trust, attract donors and partners, and make results easier for staff to capture and report.

At kickoff, SRCA emphasized tracking school-fee support and wash stations as immediate operational priorities. Field officers need a simple way to capture school registration receipts and document wash-station work, then sync when they regain connectivity. Job creation remains a longer-term priority. Design around inexpensive Android phones, limited or costly mobile data outside Honiara, and staff who need simple workflows. Research real connectivity in Honiara and the provinces.

## Scope and team decisions

- The brief proposes a public site, staff admin portal, and installable, offline-first field app. The core data flow is field capture, sync, staff review, and publication of approved results to the public site and impact map. Compute headline metrics from approved records and include an as-of date.
- The client wishlist is a starting point. Identify the need behind each requested feature, choose what fits, and explain scope changes in the problem/solution matrix and presentation.
- The [Public Website Features](PUBLIC_SITE_FEATURES.md) file defines the 14 must-have features to build for the public-facing site. Use it to scope work on the public site.
- Demo scope and the remaining feature commitments are open. Supabase was mentioned as an example and has no assigned role. IS 404 requires PostgreSQL-compatible AWS RDS or Aurora for the graded deployment.
- The kickoff calls for JavaScript with Node.js and Express. Specific service choices, the AWS region, and the client's monthly budget are open. The repo's configured default branch was `Website` at setup, while IS 404 explicitly asks for a feature-branch PR merged into `main`.

## Client wishlist and acceptance criteria

### Public site and brand

- Serve individual donors, institutional funders, and partners such as universities, nonprofits, and businesses. Show the mission, three pillars, results, history, leadership, legal status, partners, photos, and stories. Provide a page per pillar, business profiles with employment and progress toward self-sufficiency, and an impact map fed by approved field entries.
- Publish annual reports, governance documents, and information about where funds go. Offer donor, university, and business paths into a prefilled inquiry form, with a named contact. The university project board proposes applications, rubric-based review, milestone funding, and progress reports.
- Deliver a culturally respectful visual identity with full logo and compact icon in color, black, and white. Keep it legible as an app icon or favicon and usable on low-cost printers. Include an accessible color palette, free web fonts, photo guidance, editable sources, and SVG, PNG, and PDF exports. SRCA owns the brand.
- Meet WCAG 2.2 AA, including alt text, contrast, keyboard navigation, and form labels. In-country screens should load under 1 MB on first use, show main content within five seconds on throttled slow 3G, and work without video or large downloads. Compress and resize photos on upload.

### Staff portal and inquiries

- Provide secure staff login with MFA and admin, editor, and viewer roles. Support CRUD and a lightweight CRM for contacts, donors, partners, and inquiries. Track owners, notes, contacts, and statuses from New through Contacted, In conversation, Partner/Donor, and Closed. Filter by type, status, pillar, and owner. Restrict CSV exports to admins.
- Send a receipt to the submitter and notify assigned staff. Add spam protection, rate limits, email-based contact deduplication, and a flag when an inquiry has no response after five business days.
- Let staff edit pages, business profiles, stories, and results. Use drafts, editor or admin publication, and version history. Record story and photo consent, including who consented and when. Require guardian consent for photos of children and remove content from the public site when withdrawn.
- Draft inquiry fields cover type, name, email, optional phone, organization and role when applicable, country/state, pillars, forms of support, conditional giving range or university/program, message, newsletter opt-in, consent to contact, and captured source page.

### Field reporting

- On low-cost Android phones, let staff record visits, people served, business metrics (employees, hours, and monthly revenue), photos, location, and notes offline. Draft records also capture project or business, pillar, entry type, date, consent, recording staff member, and review status.
- Save locally and sync when service returns. Resume interrupted photo uploads, prevent duplicates, and surface both versions of conflicting edits for staff resolution. Only approved entries feed public reporting.
- Acceptance test: capture ten entries with photos in airplane mode, reconnect, and confirm that each appears exactly once in the staff portal.

### AI, safeguards, and handoff

- Proposed AI features are inquiry classification by type, pillar, and likely value, spam flags, owner suggestions, editable draft replies, and donor-update drafts from approved field data. Log staff overrides, link donor-update figures to source records, and require human approval before external use. Keep beneficiary personal information and photos without consent out of AI services.
- Document the AI provider, data sent, monthly cost, and fallback behavior. Test inquiry triage on at least 30 real or realistic examples and report accuracy.
- Compare building, configuring, and buying CRM, site management, and email tools. Justify the recommendation on cost, maintainability, and fit. List recurring services and costs. SRCA should own accounts and domains.
- Use HTTPS, least privilege, role-based access, MFA, audit logs for changes and exports, and a short threat model. Minimize collected data, publish a privacy policy, and capture form consent. Set up daily backups and test a restore. Send email from SRCA's domain with SPF, DKIM, and DMARC.
- Deliver an admin guide, technical README, and runbook. The handoff test asks an SRCA staff member to publish an update, approve a field entry, and export the CRM without developer help.

## Total Features List

These features use the IDs from the original 95-item client wishlist. The mobile field app section lists only the team’s Must Haves. Use the original feature IDs to cross-reference the team’s problem/solution matrix and MoSCoW decisions. The current team plan determines which features are in scope for a release. Items marked *all three parts* apply across the product.

### Public website

- **#1** Full and compact SRCA logos in color, black, and white, legible at icon size and in print
- **#2** Solomon Islands–appropriate brand guidelines for accessible colors, free fonts, and photos
- **#3** Editable brand sources and SVG, PNG, and PDF exports, with rights owned by SRCA
- **#4** Homepage with the mission, pillars, headline results, and lead photos
- **#5** Homepage video as a later addition
- **#6** About page with history, board, leadership, and legal status
- **#7** Public listing of current partners
- **#8** One Our Work page per pillar with goals, projects, photos, stories, and results
- **#9** Solomon Islands impact map showing projects and businesses with photos and details
- **#10** Business profiles with activity, employment, start date, and progress toward self-sufficiency
- **#11** Accountability page with spending information, annual reports, and governance documents
- **#12** Donor, university, and business paths with prefilled inquiry types
- **#13** University project board listing open problems for student teams
- **#14** University student team applications
- **#17** University team progress reports at each milestone
- **#18** Contact page with named points of contact
- **#19** Inquiry form for donors, funders, universities, businesses, volunteers, mentors, and others
- **#20** Inquiry fields for contact, organization, location, support interests, giving range, program, and message
- **#21** Optional newsletter opt-in on the inquiry form
- **#22** Consent to be contacted on the inquiry form
- **#23** Automatic capture of the inquiry source page
- **#71** Calculate public headline results from approved field data and show as-of dates
- **#87** Public privacy policy
- **#90** WCAG 2.2 AA accessibility with alt text, contrast, keyboard navigation, and form labels *(all three parts)*

### Staff admin site

Each row is one developer backlog card for SR&C. **MH** = Must Have, **SH** = Should Have, **CH** = Could Have, **WH** = Won’t Have this release. IDs refer to the original client wishlist. An asterisk marks a proposed scope or priority change.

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
| Approve or reject a field submission | Save the decision, reviewer, timestamp, and reason if rejected. Refresh the queue and dashboard count after the save. #69 | MH |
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

### Mobile field app

#### Must Have

- **#49** Mobile-first design for low-cost Android phones that scales to desktop
- **#50** First-load size under 1 MB for screens used in the Solomon Islands
- **#51** Automatic photo compression and resizing on upload
- **#53** Use in-country features without video or large downloads
- **#54** Installable mobile field app
- **#58** Capture field photos with consent for each person shown
- **#59** Record field stories and their consent details
- **#64** Save field entries locally when offline
- **#65** Automatically sync offline entries when a connection returns
- **#66** Background photo uploads that resume after interruption
- **#67** Show both versions of conflicting offline edits and let staff choose
- **#68** Prevent lost or duplicate field entries during sync

## Course deliverables

- **IS 401 — Project management and design.** Run daily Scrum sprints with a Product Owner and Scrum Master for the week. Use the team FigJam and Trello boards. Capture before-sprint screenshots at the required time. Keep all classes' work in one backlog and one burndown. Track time on exactly the card being worked. The Product Owner submits each day's FigJam section as a PNG, including the problem/solution matrix Monday and Thursday. Monday focuses on requirements and the first two matrix columns. Tuesday covers design alternatives, feedback, and system, data-flow, and ER diagrams. Wednesday includes five key screens, a working vertical slice, and user feedback. Thursday covers design changes, the completed matrix, retrospective, presentation plan, and handoff.
- **IS 402 — Database.** Document normalization through 3NF in Excel, one step per tab, then add surrogate keys in a separate tab. Deliver an ERD with fields and types, relationships, cardinality, and optionality. Provide a PostgreSQL script that creates and seeds the database. The application reads and writes the database.
- **IS 403 — Business programming.** Deliver a professional public landing page and login controlling staff access. Show at least one meaningful metric to logged-in users, use cookies, call an external API, and add comments explaining code decisions.
- **IS 404 — Infrastructure.** Deploy to load-balanced Elastic Beanstalk configured for multiple Availability Zones, with custom DNS and HTTP redirected to HTTPS. Use a VPC CIDR that does not overlap the lab's `10.10.0.0/16`. Use PostgreSQL-compatible RDS or Aurora and supply database credentials to Beanstalk from AWS Secrets Manager. Show a merged PR from a feature branch into `main`. Optional extra credit is a functioning CloudFormation template for foundational VPC components.
- **IS 404 PDF and handoff.** Include the custom URL, full Beanstalk saved configuration, prescribed CloudShell VPC and subnet output, RDS/Aurora console screenshot, and merged PR URL. Summarize in two to four sentences why the client can trust the solution, then list security, reliability, and scalability features. Diagram Availability Zones, subnets, load balancer, EC2, database, and traffic flow. Include health checks, troubleshooting, database roles and grants, and monthly AWS cost range with assumptions. Justify the hosting region and configuration.
- **Presentation.** Give a 20-minute client pitch and technical demo, followed by five minutes of Q&A. Explain the needs served, scope decisions, workflows, architecture and data flow, operating costs, and ownership. Be candid about gaps. Each team member should be able to explain the whole solution. Include an AI disclosure statement describing what AI helped with and what the team did.

Project submissions are due **Thursday, December 3, 2026 at 11:59 p.m. Mountain Time**. Presentations are **Friday, December 4**, at the assigned time. Peer evaluations are due that day at 11:59 p.m. Mountain Time. The Monday “Anyone, Anywhere” one-page social-impact business pitch is a separate service project.

## References

- [GitHub repository](https://github.com/cameronjohnboyle2-hub/is404intex)
- [Team FigJam board](https://www.figma.com/board/lJln789zNELnsKpNIIrL40/2026F-INTEX-Figma-template--Copy-?node-id=0-1)
- [Team Trello board](https://trello.com/b/6kmwlRRc/intex-trello-board)
- Original source documents are in the team's `Context and assignment files` folder. The documents are `PROJECT BRIEF.docx`, `Intex kick off and context transcript.docx`, and `Resources and Links.docx`. Refer to the course brief and current team boards for exact instructions and updates.
