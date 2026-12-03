#!/bin/bash
# Runs on every Elastic Beanstalk deploy, before the app starts. Installs Amazon's public RDS
# certificate bundle so the app can verify its TLS connection to the database
# (DATABASE_CA_FILE=/etc/pki/rds/global-bundle.pem). The bundle is public; no secret is involved.
set -euo pipefail
mkdir -p /etc/pki/rds
curl -fsS --retry 3 --max-time 60 -o /etc/pki/rds/global-bundle.pem \
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
chmod 644 /etc/pki/rds/global-bundle.pem
# A truncated or error page download must fail the deploy, not the first database query.
grep -q "BEGIN CERTIFICATE" /etc/pki/rds/global-bundle.pem
