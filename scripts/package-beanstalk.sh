#!/bin/sh
# Builds the Elastic Beanstalk upload zip from a git branch/commit (default: HEAD).
#   sh scripts/package-beanstalk.sh [git-ref] [output.zip]
# The zip holds server code, both built React sites and the Beanstalk config. It does NOT hold
# secrets, .env files, tests, docs, node_modules (Beanstalk runs `npm ci`/`npm install` itself).
set -eu
REF="${1:-HEAD}"
ROOT="$(git rev-parse --show-toplevel)"
COMMIT="$(git -C "$ROOT" rev-parse --short "$REF")"
OUT="${2:-$ROOT/srca-beanstalk-$COMMIT.zip}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "Packaging commit $COMMIT ($REF)"
mkdir "$WORK/src" "$WORK/app"
git -C "$ROOT" archive "$REF" | tar -x -C "$WORK/src"

# 1. Build both React sites from that exact commit. VITE_DEMO_MODE stays unset: a demo build would
#    show fictional records on the live site.
export VITE_INQUIRY_ENDPOINT=/api/inquiries
export VITE_PUBLIC_IMPACT_FEED_URL=/api/public/impact
export VITE_PUBLIC_CONTENT_FEED_ENDPOINT=/api/public-content
export VITE_PUBLIC_SAMPLE_MODE=false
export VITE_LOCAL_HOME_CONTENT=false
export VITE_STAFF_API_BASE_URL=
export VITE_STAFF_SESSION_ENDPOINT=/auth/me
export VITE_STAFF_INQUIRIES_ENDPOINT=/api/staff/inquiries
export VITE_STAFF_CONTENT_ENDPOINT=/api/staff/content
export VITE_STAFF_FIELD_ENTRIES_ENDPOINT=/api/staff/field-entries
export VITE_STAFF_PUBLIC_RESULTS_ENDPOINT=/api/staff/public-results
export VITE_STAFF_FIELD_SYNC_ENDPOINT=
export VITE_LOCAL_FIELD_TEST=false
export VITE_DEMO_MODE=false
(cd "$WORK/src" && npm --prefix frontend/public-site ci --no-audit --no-fund >/dev/null \
  && npm --prefix frontend/staff ci --no-audit --no-fund >/dev/null \
  && npm run build >/dev/null)

# 2. Copy only what the running server needs.
cd "$WORK/src"
cp package.json package-lock.json Procfile "$WORK/app/"
for f in *.js *.html *.json; do [ -f "$f" ] && cp "$f" "$WORK/app/"; done
cp -R .ebextensions .platform "$WORK/app/"
mkdir -p "$WORK/app/database" "$WORK/app/frontend/public-site" "$WORK/app/frontend/staff"
cp database/connection.js "$WORK/app/database/"
cp -R frontend/public-site/dist "$WORK/app/frontend/public-site/dist"
cp -R frontend/staff/dist "$WORK/app/frontend/staff/dist"
# local-media.js serves its lead photo from the source assets folder, not from dist.
[ -d frontend/public-site/assets ] && cp -R frontend/public-site/assets "$WORK/app/frontend/public-site/assets"

# 3. Refuse to ship anything that looks like a secret.
if find "$WORK/app" \( -name ".env*" -o -name "*.pem" -o -name ".localhost-tls" \) | grep -q .; then
  echo "Refusing: secret-like file found in package" >&2; exit 1
fi

# 4. Zip with the hook's executable bit preserved.
rm -f "$OUT"
(cd "$WORK/app" && zip -qr -X "$OUT" . )
echo "Wrote $OUT ($(du -h "$OUT" | cut -f1))"
