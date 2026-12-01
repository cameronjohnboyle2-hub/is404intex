# Public website content handoff

The public React app is ready for Nolan to connect to an approved content feed and inquiry endpoint, and for Lex to serve its page routes and assets. Unconfigured production builds show pending content. The opt-in local review sample labels its figures and illustration as fictional.

## Public content endpoint

Set `VITE_PUBLIC_CONTENT_FEED_ENDPOINT` to a same-origin path, such as `/api/public-content`, when the API contract is available. The client sends a GET request with `Accept: application/json`. The value must begin with one slash and must not begin with two. It should resolve through the same Express host.

Example response:

```json
{
  "results": [
    {
      "id": "result-education-2026",
      "title": "Education support",
      "label": "Learners supported",
      "value": "12",
      "summary": "Approved, non-identifying public summary.",
      "period": "2026 school year",
      "approved": true,
      "visibility": "public"
    }
  ],
  "pillars": {
    "education": {
      "projects": [],
      "stories": [],
      "photos": [],
      "results": []
    },
    "basic-needs": {
      "projects": [],
      "stories": [],
      "photos": [],
      "results": []
    },
    "livelihoods": {
      "projects": [],
      "stories": [],
      "photos": [],
      "results": []
    }
  }
}
```

Each published item must have a unique non-empty `id`, `title`, `approved: true`, and `visibility: "public"`. Result items also need `label` and `value`. Photo items need an image `url` served from the same origin and a useful `alt` description. `summary` and `period` are optional. The client drops every other API field, including private notes, evidence, consent records, and contacts. It drops unapproved or non-public items and photos without valid same-origin URLs and alt text. Do not include names or precise beneficiary locations in a public response unless SR&C has approved that disclosure and the appropriate consent is recorded.

## Inquiry endpoint

Set `VITE_INQUIRY_ENDPOINT` to a same-origin path such as `/api/inquiries`. The page sends a POST JSON payload only after the visitor completes required fields and contact consent. The expected shape is documented in `src/inquiry.js`. When unset, the page states that submissions are unavailable and does not send contact data.

Inquiry routes use `/inquire?type=donor`, `university`, `business`, `volunteer`, `mentor`, or `other`. The form also reads an optional `program` value and prefills the matching support interest.

## Public routes

- `/` homepage
- `/about` organization, mission, vision, values, accountability, and legal status
- `/work` overview
- `/work/education`, `/work/basic-needs`, `/work/livelihoods` program details and approved updates
- `/impact` approved public impact map
- `/contact` inquiry paths and organization email
- `/privacy` draft awaiting SR&C policy review
- `/staff/sign-in` server-owned Lex sign-in page

Express should serve the built public site at `/` with SPA fallback for these public routes, preserving the explicit `/staff/sign-in`, `/staff/admin`, `/staff/field`, `/api`, and `/auth` route contracts. The static brand package is under `public/brand/`.
