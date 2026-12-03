# SR&C brand assets

## System and files

The Solomon Rise & Care Association logo places a golden rising sun and a sweeping green leaf inside a teal water-drop outline. The full lockup centers the mark above three lines of outlined lettering, reading “Solomon,” “Rise & Care,” and “ASSOCIATION.” The color and one-color artwork were traced from the supplied Gemini references.

| Use | Color | Black | White |
|---|---|---|---|
| Stacked full-name lockup | `public/brand/srnc-wordmark-color.svg` | `public/brand/srnc-wordmark-black.svg` | `public/brand/srnc-wordmark-white.svg` |
| Compact mark | `public/brand/srnc-mark-color.svg` | `public/brand/srnc-mark-black.svg` | `public/brand/srnc-mark-white.svg` |

Each SVG has a matching transparent PNG and a vector PDF. Mark PNGs are 512 × 512 px. Lockup PNGs are 1200 px wide and retain the aspect ratio of each source. Use color on light backgrounds, black for single-ink printing, and white on dark backgrounds.

## Placement and icons

Keep the built-in margins and scale artwork proportionally. The public navigation uses the stacked SVG at 48 px high on desktop and 44 px high on mobile. The footer uses 44 px. At these sizes the full name is available as accessible image text. Use the compact mark in favicon-sized placements.

`public/favicon.svg` uses the full-color compact mark. The staff icon at `frontend/staff/public/field/icon.svg` uses that same trace with gold and green artwork on the teal app tile sampled from the reference. The background runs to the edge, with the artwork inside the central maskable safe circle.

## Palette and type

| Use | Colors |
|---|---|
| Full-color mark | Teal `#08546E`, sun gold `#E19E07`, leaf green `#1E6F4D` |
| Outlined wordmark | Ink `#0D1015` |
| Staff app icon | Teal `#0F5169`, gold `#BD9A2D`, green `#4C8B51` |
| Website interface | Forest green `#235E4A`, charcoal `#20211E`, warm paper `#F7F6F0`, signal yellow `#F4E846` |

Use charcoal text on signal yellow. The site uses DM Sans for interface and body copy, Playfair Display for editorial headings, and DM Mono for metadata. The traced wordmark requires no installed fonts. See [the DM Sans license](public/brand/OFL-DM-Sans.txt) for the interface typeface.

## Editable sources and exports

The checked-in SVGs are the editable masters. To regenerate the vector PDFs and PNGs from those masters, install Python packages `reportlab` and `svglib` in an isolated environment and install the repository's Node dependencies. Run from the repository root.

```sh
python scripts/generate-brand.py
node scripts/export-brand.mjs
```

All 18 assets are included under `frontend/public-site/public/brand/` in the submission code zip. The [review sheet](../../docs/brand/logo-review.png) shows the source crops, same-size renders, and pixel differences. AI assisted the tracing and export. Record formal ownership transfer with the project handoff.
