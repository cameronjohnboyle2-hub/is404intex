# Simple website editing — local development

Built from the restored pre-3–9 baseline, commit `06cd853`, on branch `feat/simple-website-content-local`. The larger record-management implementation remains separately preserved on `feat/records-3-9-local`.

## Editing public pages

Sign in as an Admin and open **Website content → Page text and homepage photo**.

1. Choose a page.
2. Choose the section on that page.
3. Edit **Heading** and **Paragraph text**.
4. Click **Save changes**. Both fields are saved together and immediately shown on the public page.
5. Use **View this page** to check the result.

The editor covers 10 pages and 43 fixed sections. It does not create pages, move sections, change routes, edit result values or alter forms and navigation. Program activity lists use one activity per line. Edits are checked for simultaneous changes; a conflict or failed save keeps the typed text. Switching sections with unsaved text requires an explicit choice. The previous public text is recorded in the existing audit log.

Only Admins can change fixed page text, including through the old text API. Editors use the separate story workflow. The demo and alternate team API adapters retain their existing interface.

## Homepage photograph

Choose **Home → Main heading and lead photo**. The photo control exists only here.

Choose a JPEG, PNG or WebP image and enter a description for visitors who cannot see it. If people are identifiable, add each person's name or private reference and the appropriate guardian reference for children. Confirm the permission statement, then choose **Update homepage photo**. Updating replaces the selected homepage image; removing it keeps the old stored file and permission records.

Files are decoded, resized to at most 1600 pixels and stripped of embedded metadata. They are stored under ignored `.local-uploads/simple-site/`, outside static assets. The public file route checks the current selection, publication state and permission fingerprint each time. No other text section offers image upload.

## Our Work stories

**Website content → Our Work stories** lets Admins and Editors submit a story for an existing project. Use text intended for visitors, separate from private notes. Record the permission reference and public-sharing confirmation; include guardian permission when applicable.

The existing field-report form also offers an optional, separate public story. The report and its story are saved together. A field story stays private until a different Admin approves the field report for public sharing, then an Admin reviews the story itself.

An Admin reviews the submitted story and permission, checks the review box, then clicks **Publish story**. It appears dynamically in Our Work and its matching program page. **Withdraw story** removes it from public delivery. Changed or revoked permission invalidates publication. Receipts, private notes and permission references are never copied into the public story feed.

No email, remote storage or offline synchronization service is introduced. Offline field synchronization remains outside this change.

## Local test sign-in

The existing Jacob test account is prefilled on local development sign-in. It still uses normal password verification; no account or password was changed. The prefill values are stored only in ignored `.env` variables:

- `LOCAL_TEST_LOGIN_PREFILL`
- `LOCAL_TEST_LOGIN_EMAIL`
- `LOCAL_TEST_LOGIN_PASSWORD`

Prefill is disabled for production, hosted database targets, non-loopback clients/hosts and inactive or non-Admin test accounts. The password is not committed, built into React, or exposed in a production page. Set `LOCAL_TEST_LOGIN_PREFILL=false` to disable the local convenience.

## Technical boundaries and rollback

This remains PERN: React, Express/Node.js, PostgreSQL and parameterized SQL. **No database schema changes** were made. Page edits, photos, permissions, story/project/field links and review metadata use existing tables. The shared text catalog is `public-page-sections.json`; the frontend and backend accept only its known page/section keys.

New endpoints are:

- `GET /api/public/site-content`, `GET /api/staff/site-content`
- `PATCH /api/staff/site-content/:page/:section`
- `GET/POST/DELETE /api/staff/homepage-photo`, `GET /api/public/site-photo`
- `GET/POST /api/staff/project-stories`, `POST /api/staff/project-stories/:id/publish`, `POST /api/staff/project-stories/:id/withdraw`
- `GET /api/public/stories`

The pre-change code checkpoint is `checkpoint/before-simple-website-content-20261202`. The current local database and environment were backed up to ignored `.local-backups/simple-website-content/before.dump` and `before.env` before implementation. Uploaded files require a separate backup. Roll back code by switching to `feat/staff-management-local`; preserve current edits first. Restore database backups into a new local database rather than overwriting current data.

No GitHub push, Supabase change, main-branch merge or remote deployment was performed. Stop/restart your own local server after switching versions so it loads the selected backend.

## Verification

- 37 local backend tests, plus the rollback-only existing content scenario: passed.
- 34 staff UI tests: passed.
- 24 public unit tests and 14 public browser checks: passed.
- Both frontend builds: passed.
- The section API test saved/read back all 43 sections in a rolled-back PostgreSQL transaction. Role denial, stale saves, invalid image assignment and transaction failure were checked.
- Live browser with real authentication and a disposable local database: prefilled sign-in; Admin heading/paragraph save and actual homepage read-back; project story submission, Admin publication and actual Our Work display without its private permission reference: passed.
- The live browser file chooser stalled before photo upload could be completed. The separate real PostgreSQL/HTTP/file test passed image upload, replacement conflict, permission checks, metadata removal, resizing, withdrawal and cleanup; three photo UI tests passed. Manual picker completion is the remaining browser-specific check.

All temporary QA servers and disposable QA databases were removed. No test copy was restored over current application data.
