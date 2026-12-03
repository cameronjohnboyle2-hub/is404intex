# Fall 2026 INTEX project context

This is the starting point for agents working on BYU’s Fall 2026 INTEX project for Solomon Rise & Care Association (SR&C). Read the scope file for your area, review the relevant code and work item, and check issue #1 before coordinating a change across teams.

## Build scope and coordination

- [Public website scope](PUBLIC_SITE_FEATURES.md)
- [Staff admin site scope](STAFF_ADMIN_FEATURES.md). Asterisks mark proposals that need team confirmation. The scope file explains when AI dependencies apply.
- [Mobile field app scope](MOBILE_FIELD_FEATURES.md)
- [Total Features List](TOTAL_FEATURES_LIST.md) for original client feature IDs and wishlist history.
- [Trello Product Backlog](https://trello.com/b/6kmwlRRc/intex-trello-board) for work items, owners, and estimates. One story point equals 15 minutes.
- [GitHub issue #1](https://github.com/cameronjohnboyle2-hub/is404intex/issues/1) for cross-team decisions, work ownership, handoffs, and PR base confirmation. Use the relevant issue or PR for implementation details and review.
- [Team FigJam board](https://www.figma.com/board/lJln789zNELnsKpNIIrL40/2026F-INTEX-Figma-template--Copy-?node-id=8405-324) for MoSCoW priorities and design decisions.

### Staff admin site

Use the [staff admin scope file](STAFF_ADMIN_FEATURES.md) for the priorities and acceptance details referenced in issue #1.

## Current policy decisions (these override older documents)

- **Field submission approval (decided December 2, 2026).** Only an **Admin** can approve or reject a field submission, and an **Admin may approve their own submission**. Submissions from every other role (Editor and below) need an Admin's approval; a Viewer cannot submit or review. The server enforces this (`local-field.js`) and field-linked stories follow it (`project-stories.js`); the database schema does not. Older handoff notes that say "a different Admin must review" or "self-approval is denied" are out of date. Public results still require approval plus the applicable sharing and guardian consent.
- **Photo and receipt uploads** are not available in connected mode until private, persistent file storage exists (Lex's AWS work). Do not fake them.

## UI mockups and design handoff

For each SR&C concept, deliver three labeled screens: the desktop admin portal overview, the desktop public homepage, and the portrait staff mobile home. Use fictional data. Show what staff need to act on in the admin portal, how the public can understand SR&C’s impact and get involved, and how field staff record work and see offline or sync status. Use the sketch only for the task assigned to follow it. Independent concepts should use their own layout and visual direction.

Save finished mockups in the INTEX project files (Library folder `/INTEX`). Use filenames that identify the concept or model **and** the screen. If you also produce an editable prototype, save it beside the previews. Verify that all three files open, then link them in the task’s final reply. Keep mockups available for comparison and record the selected concept and any implementation changes in FigJam or GitHub issue #1. Treat mockups as design references and follow the scope files for implementation. Mockup tasks are UI-only.

## Technology stack

Use **PERN**. Write the React frontend and the Node.js and Express backend in JavaScript. Use PostgreSQL for application data and SQL for schema, migrations, and database queries. For the graded deployment, use PostgreSQL-compatible AWS RDS or Aurora.

## Shared Supabase test database

- Use the Supabase project `https://lverszixphezoppnqipl.supabase.co` for shared application testing. Its application tables are in the PostgreSQL schema `srca_demo`, not `public`. In SQL, qualify table names (for example, `SELECT * FROM srca_demo.project;`). In the Supabase Table Editor, select `srca_demo` from the schema dropdown.
- This is the shared **test** environment, even though the Supabase project’s default branch may be labeled `main / PRODUCTION`. Use fictional data only. The graded deployment still requires the AWS PostgreSQL-compatible RDS or Aurora described below; do not assume this project is the final production database.
- The existing setup contains 22 tables and Jacob/Sarah example records. The schema has row-level security enabled and does not currently grant access to the `anon` or `authenticated` API roles. It has no app-facing policies; direct frontend access will not work until the team designs and tests least-privilege grants and policies and, if using the Data API, configures the custom schema as exposed. Do not disable RLS or expose private records to make integration work.
- Get individual Supabase project access from the project owner. Store project-specific connection values and credentials only in ignored local environment files or an approved secrets manager. Never commit database passwords, access tokens, or secret/service-role keys; never put service-role credentials in browser or mobile code. A project URL alone does not grant access.
- Do not drop, reset, reseed, or change the shared schema or data without coordinating with the team; use migrations and isolated tests. The previous reset script is destructive. The example records and file paths are fictional; auth accounts, stored files, email, and sync are not established by the schema.

## Client and integration context

- SR&C works in education, basic human needs, and job creation in the Solomon Islands. The public site helps people understand its work and get in touch.
- The first field workflows cover school-fee support and wash stations. Design for inexpensive Android phones and intermittent or costly mobile data.
- Coordinate Nolan’s inquiry save with Cameron’s routing and notification work. Coordinate Lex’s field sync with Nolan’s review queue and approved-only public feed. Keep receipts and private evidence in staff workflows.
- This repository is public. Keep credentials and private client or beneficiary data out of commits, issues, and PRs.

## Course deliverables

- **IS 401 — Project management and design.** Run daily Scrum sprints with a Product Owner and Scrum Master for the week. Use the team FigJam and Trello boards. Capture before-sprint screenshots at the required time. Keep all classes' work in one backlog and one burndown. Track time on exactly the card being worked. The Product Owner submits each day's FigJam section as a PNG, including the problem/solution matrix Monday and Thursday. Monday focuses on requirements and the first two matrix columns. Tuesday covers design alternatives, feedback, and system, data-flow, and ER diagrams. Wednesday includes five key screens, a working vertical slice, and user feedback. Thursday covers design changes, the completed matrix, retrospective, presentation plan, and handoff.
- **IS 402 — Database.** Document normalization through 3NF in Excel, one step per tab, then add surrogate keys in a separate tab. Deliver an ERD with fields and types, relationships, cardinality, and optionality. Provide a PostgreSQL script that creates and seeds the database. The application reads and writes the database.
- **IS 403 — Business programming.** Deliver a professional public landing page and login controlling staff access. Show at least one meaningful metric to logged-in users, use cookies, call an external API, and add comments explaining code decisions.
- **IS 404 — Infrastructure.** Deploy to load-balanced Elastic Beanstalk configured for multiple Availability Zones, with custom DNS and HTTP redirected to HTTPS. Use a VPC CIDR that does not overlap the lab's `10.10.0.0/16`. Use PostgreSQL-compatible RDS or Aurora and supply database credentials to Beanstalk from AWS Secrets Manager. Show a merged PR from a feature branch into `main`. Optional extra credit is a functioning CloudFormation template for foundational VPC components.
- **IS 404 PDF and handoff.** Include the custom URL, full Beanstalk saved configuration, prescribed CloudShell VPC and subnet output, RDS/Aurora console screenshot, and merged PR URL. Summarize in two to four sentences why the client can trust the solution, then list security, reliability, and scalability features. Diagram Availability Zones, subnets, load balancer, EC2, database, and traffic flow. Include health checks, troubleshooting, database roles and grants, and monthly AWS cost range with assumptions. Justify the hosting region and configuration.
- **Presentation.** Give a 20-minute client pitch and technical demo, followed by five minutes of Q&A. Explain the needs served, scope decisions, workflows, architecture and data flow, operating costs, and ownership. Be candid about gaps. Each team member should be able to explain the whole solution. Include an AI disclosure statement describing what AI helped with and what the team did.

Project submissions are due **Thursday, December 3, 2026 at 11:59 p.m. Mountain Time**. Presentations are **Friday, December 4**, at the assigned time. Peer evaluations are due that day at 11:59 p.m. Mountain Time. The Monday “Anyone, Anywhere” one-page social-impact business pitch is a separate service project.

## Source documents

The team’s `Context and assignment files` folder contains `PROJECT BRIEF.docx`, `Intex kick off and context transcript.docx`, and `Resources and Links.docx`. Use the current course brief and team boards for exact submission instructions.
