# SR&C frontend integration

The public and staff React apps share one Express server. Work from `main`. Use [Issue #1](https://github.com/cameronjohnboyle2-hub/is404intex/issues/1) to agree on API, deployment, and ownership changes that affect both teams.

## Install, build, and run

From the repository root:

```sh
npm ci
npm --prefix frontend/public-site ci
npm --prefix frontend/staff ci
npm --prefix frontend/public-site test
npm run build
npm start
```

| URL | Owner of the UI |
| --- | --- |
| `/`, `/about`, `/work`, `/work/:pillar`, `/contact`, `/privacy`, `/impact`, `/inquire` | Public React app |
| `/staff/sign-in` | Lex’s sign-in page |
| `/staff/admin`, `/staff/field/` | Staff React app |
| `/api/*`, `/auth/*` | Backend routes mounted ahead of the frontend fallbacks in `server.js` |

Vite reads the `VITE_*` values when building. Rebuild after changing them. Treat these values as public browser configuration. Keep secrets on the server. Configure service paths on the same origin as the app.

## Nolan · PostgreSQL and application APIs

- **Public inquiries.** Set `VITE_INQUIRY_ENDPOINT` to the agreed public POST route. The form links at `/inquire?type=donor`, `university`, and `business` prefill the support interest. The adapter in [inquiry.js](public-site/src/inquiry.js) defines the body. Acknowledge success only after the insert commits. Coordinate Cameron’s routing and notifications from the saved record. Implement server-side validation and spam controls at the endpoint.
- **Public content.** Follow the [public content contract](public-site/CONTENT_INTEGRATION.md) and the [impact map contract](public-site/IMPACT_MAP_INTEGRATION.md). Publish only approved public fields and generalized map coordinates. Staff evidence, private references, and draft content belong in authenticated APIs.
- **Staff API.** See the [staff integration instructions](staff/README.md) for data and capabilities. First verify that a saved inquiry or field record can be read back, then wire staff review, inquiry assignment and follow-up, and content publishing.

## Lex · Staff sessions, field sync, and deployment

- Preserve Express’s current page routes when integrating [the login changes on `Website`](https://github.com/cameronjohnboyle2-hub/is404intex/pull/3). That branch and `main` both changed the root server and packages. Port the auth handlers and compatible dependencies through a feature PR against `main`, keeping the public homepage at `/` and staff sign-in at `/staff/sign-in`.
- `GET /auth/me` in PR #3 returns `{email, name}`. The staff UI can identify that user. Agree with Nolan on the server-provided capabilities before enabling staff actions. `POST /auth/logout` is Lex’s sign-out route. Test sessions across the deployed load-balanced environment.
- Confirm the field sync and private upload contracts with Nolan. Preserve each client record ID across retries and require the server to deduplicate writes. The [staff README](staff/README.md) identifies what remains on-device and where the API connects.
- Smoke-test the public homepage, staff sign-in, and direct refresh of nested app routes on the deployed HTTPS origin. The field service worker scope is `/staff/field/`. Verify that it leaves the public site and staff admin outside its scope.

## Public launch content

The company profile supplied the mission, vision, program descriptions, and values. The [brand guide](public-site/BRAND.md) includes source asset and approval details. Confirm named contacts and leadership details, approve the privacy policy, and supply approved photos, stories, and results before publishing those materials. Local samples and simulated staff workflows are opt-in.
