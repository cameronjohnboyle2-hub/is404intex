# Demo readiness evidence

- Generated: 2026-12-02T02:35:31.622Z
- Tested origin: http://127.0.0.1:3086
- Runner commit: 1b75af34409d4390d72e809aca7177a93dfa2369
- Tested target commit: 5377db805a47ac341f8d5ba6b606b840c3e8d483
- Target commit evidence: Explicitly supplied by the operator; this CLI does not independently validate target-code provenance.
- Mode: read-only; anonymous GET requests only; no cookies, credentials, form submissions, or writes

| Check | Result | HTTP | Content type | Expected | Note |
|---|---|---:|---|---|---|
| Public route / | PASS | 200 | text/html; charset=UTF-8 | 200 html |  |
| Public route /about | PASS | 200 | text/html; charset=UTF-8 | 200 html |  |
| Public route /work/education | PASS | 200 | text/html; charset=UTF-8 | 200 html |  |
| Public route /contact | PASS | 200 | text/html; charset=UTF-8 | 200 html |  |
| Public route /privacy | PASS | 200 | text/html; charset=UTF-8 | 200 html |  |
| Public route /impact | PASS | 200 | text/html; charset=UTF-8 | 200 html |  |
| Public route /inquire | PASS | 200 | text/html; charset=UTF-8 | 200 html |  |
| Staff root redirects to sign-in | PASS | 302 | text/html; charset=utf-8 | 302 Location: /staff/sign-in | Redirect contract only; no sign-in was attempted. |
| Staff sign-in page | PASS | 200 | text/html; charset=utf-8 | 200 html |  |
| Staff admin nested refresh shell | PASS | 200 | text/html; charset=UTF-8 | 200 html | HTML shell proves route delivery only, not identity, capabilities, authorization, or data access. |
| Staff field nested refresh shell | PASS | 200 | text/html; charset=UTF-8 | 200 html | HTML shell proves route delivery only, not identity, capabilities, authorization, or sync. |
| Field worker URL and effective maximum scope | PASS | 200 | application/javascript; charset=UTF-8 | 200 javascript | Browser default maximum scope is the script directory unless Service-Worker-Allowed overrides it; the client registration source separately sets scope to /staff/field/. |
| Field service worker manifest | PASS | 200 | application/manifest+json | 200 manifest |  |
| Anonymous identity endpoint | PASS | 401 | application/json; charset=utf-8 | 401 json | Anonymous check only; no credential or cookie is sent. |
| Unknown API path is not SPA HTML | PASS | 404 | text/plain; charset=utf-8 | 404 not-html |  |
| Unknown auth path is not SPA HTML | PASS | 404 | text/plain; charset=utf-8 | 404 not-html |  |

## Limits

- A 200 HTML app shell proves delivery only. It does not prove sign-in, authorization, capabilities, meaningful staff metrics, database integration, or field sync.
- This probe does not inspect or retain response bodies, cookies, query values, names, contact details, beneficiary information, or private media.
- A passing route check is not a production readiness certification. Run owner acceptance and infrastructure evidence checks separately.
