# Public inquiry API handoff

The public form is ready for Nolan's inquiry route. It sends no data while the
endpoint is unset. Configure `VITE_INQUIRY_ENDPOINT` as a same-origin path such
as `/api/inquiries` after the backend route and prefill contract are confirmed.
The adapter rejects absolute URLs, protocol-relative paths, backslashes, control
characters, and paths that resolve off the current origin. It uses
`redirect: "error"` so a 307/308 cannot forward the submitted contact details.

The browser sends a JSON `POST` with same-origin credentials and an
`application/json` content type. Its payload is:

```json
{
  "contact": {
    "name": "Ari Example",
    "email": "ari@example.org",
    "phone": "+677 700 0000"
  },
  "organization": "Example University",
  "location": "Honiara",
  "supportInterests": ["university", "mentor"],
  "givingRange": "",
  "program": "education",
  "message": "I would like to learn about a possible partnership.",
  "consentToContact": true
}
```

`supportInterests` values are `donation`, `university`, `business`,
`volunteer`, `mentor`, and `other`. `program` values are `education`,
`basic-needs`, `housing`, `water`, `humanitarian`, and `livelihoods`. The
inquiry link `type` prefill accepts `donor`, `funder`, `university`, `business`,
`volunteer`, `mentor`, `other`, and `own-entry` (mapped to `other`). Program
prefills use the same allowlist. Unknown values are ignored. Optional unanswered
fields are empty strings. The form requires contact name, a valid email, at
least one support interest, a message, and explicit contact consent.

The frontend accepts a `204 No Content` response, or a successful 2xx response
with a valid JSON content type and body. It displays success only after one of
those responses. Other statuses, redirects, network failures, and non-JSON
success responses are shown as errors, with the entered values retained for
retry. The endpoint must validate the payload and consent server-side, apply
spam protection and rate limits, persist the inquiry before sending an
acknowledgment, and avoid echoing private data in public responses.

The form never writes inquiry details to local storage. QA can pass an endpoint
explicitly to `submitInquiry(payload, fetchMock, "/api/inquiries")` and test
the adapter without setting a production build variable.
