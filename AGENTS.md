# Fall 2026 INTEX project context

This file is the shared starting point for AI agents working on BYU's Fall 2026 INTEX project. Read the current course brief, team board, and relevant code before treating a proposed feature or architecture choice as settled. The course requirements below apply even when the team changes a feature from the client's wishlist. Support the team's work and help it understand, verify, and disclose its AI use.

## Client and problem

Solomon Rise & Care Association (SRCA) is a nonprofit in the Solomon Islands. It works in education, basic human needs such as clean water and shelter, and job creation. It runs small businesses to give community members employment experience and help them become self-reliant. It needs its first web presence to earn trust, attract donors and partners, and make results easier for staff to capture and report.

At kickoff, SRCA emphasized tracking school-fee support and wash stations as immediate operational priorities. Field officers need a simple way to capture school registration receipts and document wash-station work, then sync when they regain connectivity. Job creation remains a longer-term priority. Design around inexpensive Android phones, limited or costly mobile data outside Honiara, and staff who need simple workflows. Research real connectivity in Honiara and the provinces.

## Scope and team decisions

- The brief proposes a public site, staff admin portal, and installable, offline-first field app. The core data flow is field capture, sync, staff review, and publication of approved results to the public site and impact map. Compute headline metrics from approved records and include an as-of date.
- The client wishlist is a starting point. Identify the need behind each requested feature, choose what fits, and explain scope changes in the problem/solution matrix and presentation.
- The team is just starting. Demo scope and feature commitments are open. Supabase was mentioned as an example and has no assigned role. IS 404 requires PostgreSQL-compatible AWS RDS or Aurora for the graded deployment.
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
