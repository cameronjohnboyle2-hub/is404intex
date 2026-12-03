#!/bin/sh
# The API development launcher uses POSIX shell and OpenSSL for a reusable local HTTPS certificate so secure browser features can be tested.
set -eu

# Keep the development key private and reuse the certificate between runs.
umask 077
mkdir -p .localhost-tls
if [ ! -e .localhost-tls/key.pem ] && [ ! -e .localhost-tls/cert.pem ]; then
  openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 90 \
    -subj "/CN=localhost" \
    -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
    -addext "basicConstraints=critical,CA:FALSE" \
    -addext "extendedKeyUsage=serverAuth" \
    -keyout .localhost-tls/key.pem -out .localhost-tls/cert.pem
fi

exec node --watch-path=.env --watch-path=server.js server.js --https
