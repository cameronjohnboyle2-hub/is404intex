# Demo readiness handoff

## What this package establishes

This feature adds a GET-only route smoke CLI and focused local tests. It exercises public route delivery, the sign-in page and redirect, nested staff app-shell refreshes, field service worker files, anonymous `/auth/me`, and the non-SPA error behavior for unknown `/api/*` and `/auth/*` routes. It does not inspect response bodies or send credentials. Its sanitized report explicitly distinguishes HTML shell delivery from authentication, authorization, capabilities, metrics, database integration, or field sync.

The current `main` source confirms that Lex's auth handlers are present: anonymous `GET /auth/me` returns 401 JSON; signed-in identity includes email/name; `POST /auth/logout` exists. No capabilities are returned by `/auth/me` in this source. Express routes public paths through the public SPA fallback, serves `/staff/sign-in` from the existing auth page, redirects `/staff` to sign-in, and serves `/staff/admin/*` and `/staff/field/*` from the staff React shell. Unknown API/auth paths are reserved and return 404. The CLI checks these contracts without attempting login or mutation.

Nolan's inquiry, field, content and result APIs remain configuration seams/contracts; this package makes no claim that they are deployed or connected to PostgreSQL. The inquiry adapter contract says it sends no data when unset and only accepts a committed successful response. The staff frontend documentation identifies response/payload shapes as proposals, not deployed routes. The service worker is intended to be scoped to `/staff/field/`.

## Run and reproduce

From repository root:

```powershell
npm ci
npm --prefix frontend/public-site ci
npm --prefix frontend/staff ci
npm test --prefix frontend/public-site
npm run build
node --test test/demo-readiness.test.mjs
node scripts/demo-readiness.mjs --base-url http://127.0.0.1:3086 --out docs/demo-readiness/reports/local-smoke.md
```

Start the local production server in a separate terminal after all builds complete:

```powershell
$env:NODE_ENV = 'production'
$env:PORT = '3086'
npm start
```

No default or deployed URL is assumed. Use a deployed origin only after Lex confirms it. The probe exits nonzero if any route fails or is unverified; `--format json` writes sanitized JSON. `--timeout-ms` accepts 100–60000. Every request is anonymous GET with redirects not followed. Do not add credentials, cookies, POSTs or query data.

## Current evidence and gaps

- Local installs completed with `npm ci` at the root and each frontend package. Both Vite production builds passed with `VITE_PUBLIC_SAMPLE_MODE` and `VITE_DEMO_MODE` unset/false; no relevant local `.env` overrides were present.
- `npm test --prefix frontend/public-site`: 18/18 passed. `node --test test/demo-readiness.test.mjs`: 5/5 passed after the worker-scope assertion was added. The tests use only a temporary fixture HTTP server; no real service or database is involved.
- Built Express app started from this checkout on `http://127.0.0.1:3086` with `NODE_ENV=production`. `node scripts/demo-readiness.mjs --base-url http://127.0.0.1:3086 --out docs/demo-readiness/reports/local-smoke.md` passed all 16 checks. The report records 200s for public routes, staff sign-in, nested staff shells and worker assets; `/staff` 302; anonymous `/auth/me` 401 JSON; and unknown API/auth 404 non-HTML.
- Browser opened `/staff/field/` on that local server and showed “Staff services aren’t connected yet.” It states production will not create a sign-in session or substitute fictional records. The registered scope is declared as `/staff/field/` in staff client source; the server serves the worker at `/staff/field/sw.js`. The CLI checks the response's effective maximum scope (directory default unless overridden), but does not register a service worker in a browser or prove offline sync.
- Desktop/mobile screenshots are not included; this package's task is route/demo readiness, not UI redesign or full responsive visual QA.
- Deployed smoke test: not run. No deployed origin was confirmed in the reviewed source/issue evidence.
- Official course brief URL: read-only fetch was inaccessible; course-specific details beyond repository `AGENTS.md` remain unverified.
- Production auth/capabilities, meaningful staff pending count, API persistence/readback, field sync, approved-only public results, AWS configuration, HTTPS, multi-AZ/RDS, secret ownership, cost and merged-to-main PR: not proven by this package.
- IS 402 source gap map is in `IS402_GAPS.md`; no authoritative detailed schema/workbook/seed SQL was found in repository inventory. Nolan must supply sources before any schema/deliverable comparison.

## Owner next actions

- **Nolan:** confirm exact API contracts and isolated DB; provide schema workbook, detailed ERD and create/seed SQL sources; perform the fictional record commit/read-back, staff queue, review/audit and approved-only public-feed acceptance in `OWNER_CHECKLIST.md`.
- **Lex:** confirm deployed HTTPS origin; verify identity, explicit capabilities and server-side authorization; capture full Elastic Beanstalk saved configuration, prescribed VPC/subnet outputs, RDS/Aurora screenshot, health/HTTPS/multi-AZ/secret ownership/cost evidence, and merged main PR. Do not treat a Supabase `srca_demo` fixture as AWS RDS evidence.
- **Course brief owner:** provide an accessible authoritative brief if the submission URL remains unavailable.
