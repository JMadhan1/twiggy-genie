#!/bin/sh
# On boot: sync the schema to the database, seed the catalogue (skips if already
# seeded), then start the server. Safe to run on every deploy/restart.
set -e

echo "[entrypoint] syncing database schema..."
npx prisma db push --skip-generate --accept-data-loss

echo "[entrypoint] seeding catalogue..."
npx tsx src/seed/seed.ts

echo "[entrypoint] starting Twiggy Genie..."
exec npx tsx src/index.ts
