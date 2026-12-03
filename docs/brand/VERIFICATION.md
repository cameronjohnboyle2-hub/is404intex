# Logo refresh verification

Branch: `feat/src-logos`. Review sheet: [logo-review.png](logo-review.png).

- Replaced all 18 existing mark/wordmark SVG, PNG and PDF files in place.
- Reopened and rendered all six vector PDFs; compared them visually with the SVG raster exports on light/dark backgrounds.
- Inspected the compact mark at 24 px, lockup at 40/44/48 px high, and field icon at 64 px. No clipping or overlapping shapes; the full-name lockup and small mark remain distinguishable.
- Checked exact PNG dimensions (mark 512 × 512; wordmark 1200 × 288) and absence of SVG text/image nodes.
- Verified the built field icon matches the source and the built public HTML references the favicon.
- Root and both frontend dependency installs completed with zero reported vulnerabilities. Root install needed a worktree-local cache after a Windows cache permission error.
- Public production build passed; public unit tests passed 24/24; staff production build passed. Vite builds initially hit a sandbox parent-directory read denial and passed with approved execution outside that sandbox.
- `git diff --check` passed. PDF paths are marked binary in `.gitattributes` to prevent Windows newline conversion from damaging byte offsets.
- `git grep -n srca-brand-kit` returned no references before removing the obsolete archive.

Public header/footer image references and application behavior are preserved. Only their logo sizing changed. No database, authentication, sync, upload or deployment behavior changed. These checks establish local assets/builds, not client approval or deployed verification.
