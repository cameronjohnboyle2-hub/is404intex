# SR&C brand assets

## System and files

The **Rise & Care** system pairs a sun with an open cradle: growth supported by care. This original geometric drawing does not trace the former client logo or claim to depict a specific Solomon Islands cultural symbol. The full name uses outlined DM Sans. SVGs contain paths, with no live text, embedded fonts or external images.

| Use | Color | Black | White |
|---|---|---|---|
| Horizontal full-name lockup | `public/brand/srnc-wordmark-color.svg` | `public/brand/srnc-wordmark-black.svg` | `public/brand/srnc-wordmark-white.svg` |
| Compact mark | `public/brand/srnc-mark-color.svg` | `public/brand/srnc-mark-black.svg` | `public/brand/srnc-mark-white.svg` |

Each SVG has a matching transparent PNG and vector PDF beside it. Mark PNGs are 512 × 512 px; wordmark PNGs are 1200 × 288 px. PDF artboards are 96 × 96 pt and 400 × 96 pt, scalable for print. Use color on light backgrounds, black for single-ink printing, and white on dark backgrounds. White artwork is intentionally invisible on white.

## Geometry and placement

The mark uses a 96-unit square, centered on x=48, with visible bounds x=16–80 and y=16–80. Paired 32/20-unit radii form the 12-unit cradle band. The sun has a 13-unit radius with a 9-unit yellow inset in color; its green surround preserves the silhouette on light paper. Monochrome variants use a solid sun.

Preserve the built-in margins and at least 12 units of clear space from the visible drawing to unrelated content. Never stretch, rotate or add shadows. Use the compact SVG at 24 px or larger. The wordmark is intended for 44–48 px tall navigation, with a minimum height of 40 px; below that use the compact mark with a separate accessible organization name. Existing header/footer image paths are preserved.

`public/favicon.svg` uses the color mark. Repository file `frontend/staff/public/field/icon.svg` uses the same drawing in white/yellow on a full-bleed green square. All artwork fits within the maskable central safe circle (radius 38.4 on its 96-unit canvas). Do not round the source square's corners.

## Palette and type

- Forest green `#235E4A`: brand shapes and accents.
- Charcoal `#20211E`: primary interface text.
- Warm paper `#F7F6F0`: light backgrounds.
- Signal yellow `#F4E846`: sun inset and high-visibility actions. Use charcoal text on yellow; never yellow text on a light background.

Keep DM Sans for interface/body copy, Playfair Display for editorial headings, and DM Mono for metadata. The wordmark uses DM Sans weight 650 for the name and 550 for the tracked association line. See `public/brand/OFL-DM-Sans.txt` for its SIL Open Font License. The outlined artwork requires no installed font to display.

## Editable sources and regeneration

SVGs are the editable vector masters. Repository scripts `scripts/generate-brand.py` and `scripts/export-brand.mjs` record the geometry, font-to-path construction, vector PDF generation and PNG exports. No application dependencies were added. Install Python `fonttools`, `reportlab` and `svglib` in an isolated environment, obtain the [DM Sans variable TTF](https://github.com/google/fonts/blob/main/ofl/dmsans/DMSans%5Bopsz,wght%5D.ttf), then run from repository root:

```sh
python scripts/generate-brand.py /path/to/DMSans.ttf
node scripts/export-brand.mjs
```

Use the same font version to reproduce identical outlines; new font versions can change geometry. The supplied masters and exports require no network for ordinary use. All six SVG/PNG/PDF variants are included in the repository and submission code zip; no separate brand archive is needed.

## Review and rights handoff

This refresh replaces the earlier project-generated artwork. AI assisted the geometry, layout, outlining and exports. The original drawing was made for SR&C; DM Sans remains under its own font license. Client/team approval and formal ownership transfer still need to be recorded by the team. This package does not assert legal assignment or client approval.
