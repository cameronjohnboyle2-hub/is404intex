# Public impact map integration

The public map component is `src/ImpactMap.jsx`, rendered at `/impact` by the public site router. It requests locations only when `VITE_PUBLIC_IMPACT_FEED_URL` is explicitly configured as an origin-relative path such as `/api/public/impact`. Absolute URLs, protocol-relative URLs and paths with fragments are rejected. Fetch follows no redirects. There is no assumed endpoint. Without configuration, visitors see a clear empty integration state. The component never falls back to demo or private records.

## Feed contract

Return JSON with a top-level `items` array. Each item needs a unique `id`, `type` (`project` or `business`), `title`, `summary`, `visibility: "public"`, `approved: true`, and `location` with an approved public `label`, `latitude`, and `longitude`.

```json
{
  "items": [
    {
      "id": "approved-public-record-id",
      "type": "project",
      "title": "Public project title",
      "summary": "A short approved description.",
      "visibility": "public",
      "approved": true,
      "location": {
        "label": "Approved, generalized location",
        "latitude": -9.43,
        "longitude": 159.95
      },
      "imageUrl": "https://example.org/approved-image.jpg",
      "imageAlt": "Approved image description",
      "detailsUrl": "/our-work/education"
    }
  ]
}
```

The location label and generalized coordinates must be approved for public release. Do not expose home addresses, beneficiary identities, private evidence, unpublished stories, or precise locations. Image and details links are optional. Images require meaningful alt text and use lazy loading. Each returned item is filtered again in the browser unless both public visibility and approval are explicit. Unknown item types and duplicate IDs are omitted. Coordinates outside 155.2–167.8°E and 6.1–12.3°S are omitted.

The island outlines are Natural Earth 1:50m country geometry, a generalized public-domain boundary dataset. The bundled SVG path coordinates were derived from the Natural Earth GeoJSON distributed by PiSpace Maps. Major island labels are approximate. This display is not for navigation or a claim about community boundaries. When routing becomes available, the site can supply an internal relative details link or an HTTPS external destination.

The accessible QA selectors are `.impact-map__filter`, `.impact-map__marker`, `.impact-map__location`, and `.impact-map__detail`. The pure feed normalizer and same-origin path checks are covered in `test/impact-map-data.test.js`.

## Current PostgreSQL feed

The local PostgreSQL route returns projects marked published and map-visible with a non-empty public summary and generalized in-range coordinates. It also returns a business only when `business.map_visible` is true, the business has a generalized location within the Solomon Islands bounds, and at least one associated text row in `content` is published and not withdrawn. Draft business text and private/unmapped records are excluded. The business coordinate fields and validation checks are added by `database/migrations/20261203_business_map_visibility.sql`; existing businesses default to hidden. The same fields are included in the fresh AWS schema and checked by `04-verify.sql`.

The site already renders approved `imageUrl`/`imageAlt` values when a public media route supplies them. The current database route does not return photos because the site has no general approved-photo delivery path for project/business media; the existing local photo route is limited to the homepage slot. Do not expose private storage keys or reuse the fictional homepage illustration. Lex's persistent media storage and a consent-checked public delivery route are still needed for map photos.

The Express/PostgreSQL route currently lives in the explicitly enabled local prototype path. Do not turn on `ENABLE_LOCAL_INQUIRIES` in AWS to reuse that local-only backend. Configure the production site's feed URL only after Lex provides the deployed, authorized equivalent.

Sources:

- Natural Earth data source and public-domain status: https://www.naturalearthdata.com/
- Solomon Islands outline source, scale, WGS 84 coordinates, and license: https://maps.pispace.eu/data/solomon-islands/
- Solomon Islands government report describing the main island groups and their relative arrangement: https://solomons.gov.sb/wp-content/uploads/2022/07/FINAL-Volume-1.pdf
