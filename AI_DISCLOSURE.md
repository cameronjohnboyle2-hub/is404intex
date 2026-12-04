# AI Disclosure

**Project:** BYU Information Systems Junior Core INTEX, Fall 2026  
**Client:** Solomon Rise & Care Association (SR&C)  
**Team 3-02:** Cameron Boyle (Product Owner), Nolan Ford (Scrum Master), Lex Mackey (Developer)  
**Repository:** [cameronjohnboyle2-hub/is404intex](https://github.com/cameronjohnboyle2-hub/is404intex), branch `Website`  
**Date:** December 3, 2026 (America/Denver)

This statement describes how the team used artificial intelligence while building the SR&C system, and how AI appears as a product feature. It is intended for the INTEX submission packet and to accompany the presentation disclosure.

## 1. Requirements we followed

We looked for an official AI-disclosure template or question list in Canvas (IS 401, IS 402, IS 403, and IS 404: assignments, modules, pages, announcements, and course syllabi) and in the project repository. That Canvas review was a point-in-time read on the evening of December 3, 2026.

**What we found**

- There is no standalone Canvas assignment, rubric, or form titled “AI disclosure” in those four courses.
- The IS 401 INTEX assignment describes the Monday, November 30 kickoff and the Friday, December 4 presentations. It does not include an AI-disclosure template. The IS 403 INTEX assignment has no description text.
- The team’s slide and speaker-note materials, which quote the INTEX presentation brief, require an **AI disclosure statement describing what AI helped with and what the team did**. This document is organized around those two questions, and it also records the tools used, who used them, how output was reviewed, what was human-directed, and known limitations.
- Course policies allow AI as a learning and production aid on project work, with conditions: students must remain the ones thinking and deciding, must review and verify output, must not submit an AI-generated deliverable as if it were solely their own work, and must not use AI on quizzes or exams. IS 403 additionally forbids AI on Verify Mastery tests and Pre-Assessment Quizzes. IS 404 forbids pasting passwords, keys, tokens, or other secrets into an AI system. Those exam and quiz restrictions do not apply to this project deliverable; the review, ownership, and secrecy rules do.

**TODO:** The official kickoff packet (`PROJECT BRIEF.docx`, `Intex kick off and context transcript.docx`, and `Resources and Links.docx`) was not located on the machine used to draft this file. If that packet specifies a different format or additional questions, a teammate should update this document before submission. The IS 402 syllabus in Canvas is a PDF (`IS402_Syllabus_Fall2026.pdf`) that was not retrieved in this review; any IS 402-specific wording should be checked and added if needed.

## 2. What AI helped with

The team used AI extensively as a build-time assistant. The work below was directed, reviewed, and accepted or rejected by team members. Commit and pull-request history is in the public repository.

### Cameron Boyle

On Cameron’s computer, coding work was typically planned by a Codex CLI agent named Sol (`gpt-6.2-sol`) and implemented by a Codex CLI agent named Luna (`gpt-6-luna`). Cameron’s assistant, Grok Bot, orchestrated that work, reviewed results, drafted emails, prepared planning documents, and filled the Thursday FigJam traceability table. ChatGPT, used with the Figma MCP, helped upload the FigJam update.

Examples of repository work produced this way and later reviewed and merged into `Website` include:

- Pull request [#32](https://github.com/cameronjohnboyle2-hub/is404intex/pull/32): advisory inquiry triage with TypeSafe Jev (staff “Analyze,” fail-closed).
- Pull request [#33](https://github.com/cameronjohnboyle2-hub/is404intex/pull/33): customizable form builder and adaptive field capture, behind the `ENABLE_ADAPTIVE_CAPTURE` flag.
- Pull request [#36](https://github.com/cameronjohnboyle2-hub/is404intex/pull/36): public-site photo crop fixes. Cameron reviewed screenshots, asked for taller banners so more of the houses would show, and approved the merge after a layout check.
- Pull request [#31](https://github.com/cameronjohnboyle2-hub/is404intex/pull/31): IS 403 code-comment pass (comments only).
- Pull request [#23](https://github.com/cameronjohnboyle2-hub/is404intex/pull/23): public-site polish, including logo and map work.

Gemini was used to help prepare the INTEX slide deck. Sol and Luna later critiqued and edited slides. AI was also used to trace the client’s approved logo into SVG, PNG, and PDF exports. An AI-invented logo was rejected; the team kept the client-approved mark.

Google Antigravity agents were also used on Cameron’s machine during the project.

A read-only MCP server, so an administrator could connect their own AI agents to inquiry and impact data, was started on December 3, 2026. As of the `Website` tip reviewed for this document (commit `71e17ac`, December 3, 2026, 10:23 p.m. America/Denver), that work was not in an open or merged pull request.

Grok Bot also drafted this team disclosure from Canvas, the repository, Nolan’s disclosure file, and project records, for the team to review before submission.

**TODO (Cameron / team):** Confirm a short, accurate list of the Google Antigravity work, or add it in a teammate note below.

### Nolan Ford

Nolan’s own statement is already in the repository at [`NOLANS_AI_DISCLOSURE.md`](NOLANS_AI_DISCLOSURE.md) (commit [`71e17ac`](https://github.com/cameronjohnboyle2-hub/is404intex/commit/71e17ac19d7c762fff897041f0ec701cec9fd6c3), December 3, 2026, 10:23 p.m. America/Denver). In summary, he used ChatGPT and Claude Code. ChatGPT helped clarify client requirements, develop personas and simulated interviews, normalize and document the database, and develop and test the public and admin sites. Claude Code helped implement field-app sign-in, correct public-site wording, fix a database migration, generate the ERD, run automated tests, and prepare and rehearse the AWS deployment and database upgrade package for Lex. Many of Nolan’s December 2–3 commits include a `Co-Authored-By: Claude Sonnet 5.5` trailer, which is consistent with that account.

### Lex Mackey

Lex’s merged `Website` pull requests include staff sign-in work on Codex-named branches, among them [#3](https://github.com/cameronjohnboyle2-hub/is404intex/pull/3) (`codex/final-login-auth`), [#5](https://github.com/cameronjohnboyle2-hub/is404intex/pull/5) (`codex/remove-preview-py`), and [#30](https://github.com/cameronjohnboyle2-hub/is404intex/pull/30), [#34](https://github.com/cameronjohnboyle2-hub/is404intex/pull/34), and [#35](https://github.com/cameronjohnboyle2-hub/is404intex/pull/35) (`codex/login-frontend-match`). Those branch names indicate Codex was used for login, sign-in UI, and related deployment preparation. Lex has also been the teammate responsible for AWS deployment and HTTPS on the live site.

**TODO (Lex):** Please add a short first-person statement (tools used, what they helped with, and how you reviewed the work), similar to Nolan’s file, or confirm that the paragraph above is complete and accurate.

## 3. What the team did

AI did not replace the team’s responsibility for the product. Team members:

- Met with the client, ran Scrum sprints, and chose what was in and out of scope, including consent and approval rules.
- Directed the agents: they set goals, reviewed plans, accepted or rejected changes, and decided what to merge.
- Wrote, edited, and approved product copy and design decisions. They rejected an AI-invented logo and kept the client-approved mark.
- Tested with a real user (Jane) and used that feedback to change the public site.
- Reviewed photo-crop changes visually before merge, including a second pass to make the work and impact banners taller.
- Wrote and ran automated tests. For the photo-crop change, the pull request recorded public-site tests 25/25, a successful public-site build, and staff `test:production` tests 42/42.
- Nolan reviewed AI-generated work and tested changes locally himself. He decided what to merge, what to push, and what to hand off to Lex.
- Lex owns the AWS deployment path and the live-environment settings.
- Each team member is accountable for the solution we present and can explain it.

## 4. AI as a product feature, not only a build tool

These items are part of the product, or were intended to be, and are separate from the assistants used to write code.

| Feature | What it does | Status as of this disclosure |
|---|---|---|
| **Jev (TypeSafe)** | Advisory triage of incoming inquiries: type, program, priority, and spam. Staff can run “Analyze.” The design is fail-closed. Jev does not suggest an owner and does not draft replies. | Code is merged to `Website` (pull request #32). |
| **Read-only MCP server** | A planned endpoint so an administrator could connect their own AI agents to list and search inquiries, view Jev triage, and pull impact stats. | Work was started on December 3, 2026, and was not on `Website` when this document was prepared. |

The form builder from pull request #33 is merged, but it stays hidden on the live site until `ENABLE_ADAPTIVE_CAPTURE` is set in the Elastic Beanstalk environment. A redeploy alone does not turn it on.

## 5. Limitations

- AI output can be wrong. The team treated it as a draft or a proposal, not as a finished answer, and is responsible for what shipped.
- Inquiry confirmation and staff notification emails are stored but are not actually sent. That is a product gap, not something we claim AI solved.
- Jev’s triage is advisory and limited to the fields listed above.
- This disclosure may not list every small prompt or chat used during the week. It covers the tools and bodies of work we can document from the repository, Canvas, Nolan’s statement, and the team’s project records.
- We did not use AI on course quizzes or exams in connection with this deliverable.

## 6. Items teammates should complete before submission

- [ ] **Lex Mackey:** Add or confirm your AI-use statement (see section 2).
- [ ] **Cameron Boyle:** Confirm or briefly list the Google Antigravity work.
- [ ] If the official INTEX brief or kickoff transcript has required questions this file does not answer, copy those questions in and answer them.
- [ ] Check the IS 402 syllabus PDF for any additional AI-disclosure rule and add it if needed.
- [ ] Confirm the team roster above if anyone else should be named.
- [ ] Update the MCP server line if that work is merged before the packet is submitted.
- [ ] Have each teammate skim this document for accuracy, especially the summary of their own tools.

Nolan’s first-person disclosure is already in [`NOLANS_AI_DISCLOSURE.md`](NOLANS_AI_DISCLOSURE.md). This file is the team-level statement and does not replace his.

## 7. Accountability

AI helped the team move faster. People made the decisions, reviewed the output, and own the system we are submitting and presenting.
