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

The 95 items below are the original client wishlist. Use the original feature IDs to cross-reference the team’s problem/solution matrix and MoSCoW decisions. The current team plan determines which features are in scope for a release. Items marked *all three parts* apply across the product.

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

- **#15** Admin review of university applications using a scoring rubric
- **#16** Funding for approved teams released at milestones
- **#24** Secure staff login
- **#25** Multi-factor authentication for staff
- **#26** Role-based access for admins, editors, and viewers
- **#27** CRM for partners, donors, and inquiry submitters
- **#28** Staff notes and additional contacts on CRM records
- **#29** Assignment of a staff owner to CRM records
- **#30** CRM status workflow from New through Contacted, In Conversation, Partner/Donor, and Closed
- **#31** CRM filters for type, status, pillar, and owner
- **#32** Admin-only CSV export
- **#33** Automatic email acknowledgment to inquiry submitters
- **#34** Email notifications to assigned staff
- **#35** Inquiry spam protection with submission rate limiting
- **#36** Match repeat inquiry submitters by email
- **#37** Flag inquiries with no staff response after five business days
- **#38** Create, read, update, and delete records across all tables
- **#39** Staff editing of public pages
- **#40** Staff editing of public results
- **#41** Staff editing of business profiles
- **#42** Staff editing of stories
- **#43** Save site changes as drafts
- **#44** Publish site changes as an editor or admin
- **#45** Version history for site changes
- **#46** Record who consented to each photo or story and when
- **#47** Require guardian consent for photos of children
- **#48** Withdraw stories or photos from the public site
- **#69** Admin review of field entries with pending, approved, and rejected statuses
- **#70** Publish only approved field entries to public results, pillar pages, and the impact map
- **#72** AI inquiry classification by type, pillar, and likely value
- **#73** AI spam flags for inquiries
- **#74** AI suggestions for inquiry owners
- **#75** Staff overrides of AI inquiry triage
- **#76** Log staff overrides to measure AI accuracy
- **#77** AI drafts of initial inquiry replies for staff to edit and send
- **#78** AI drafts of donor updates or newsletters from approved field data and stories
- **#79** Link each figure in a draft donor update to its source entry
- **#80** Require human approval before AI output is shared outside SRCA
- **#81** Exclude beneficiary personal information and photos without consent from AI inputs
- **#82** Fallback behavior when the AI service is unavailable
- **#83** HTTPS *(all three parts)*
- **#84** Audit log of staff changes and exports
- **#85** Automated daily backups
- **#86** Restore from backup
- **#88** Consent on every form *(all three parts)*
- **#89** Collect only data that SRCA needs *(all three parts)*
- **#91** Email from SRCA’s domain with SPF, DKIM, and DMARC
- **#92** SRCA ownership of accounts and domains
- **#93** Staff admin guide
- **#94** Technical README
- **#95** Runbook for common tasks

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

#### Should Have

- **#52** Main content readable within five seconds on throttled slow 3G
- **#55** Record project visits
- **#56** Record people served
- **#57** Record business metrics for employee count, hours, and monthly revenue
- **#60** Automatically capture GPS location for field entries
- **#61** Capture a short note on field entries
- **#62** Capture the project or business, pillar, entry type, and date

#### Could Have

- **#63** Automatically record which staff member submitted a field entry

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
