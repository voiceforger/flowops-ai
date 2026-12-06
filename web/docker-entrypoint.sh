#!/bin/sh
# Applies pending migrations, optionally seeds synthetic demo data (only into an empty database),
# then starts the Next.js server.
set -eu

node scripts/migrate.mjs

if [ "${SEED_DEMO_DATA:-true}" = "true" ]; then
  node scripts/seed.mjs
fi

exec node server.js
