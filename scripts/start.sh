#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

origin="${PUBLIC_ORIGIN:-https://accounts.kira.pics}"
export CORS_ORIGIN="${CORS_ORIGIN:-${origin%/}}"
export BETTER_AUTH_URL="${BETTER_AUTH_URL:-$CORS_ORIGIN/api/auth}"
export PROFILE_ORIGIN="${PROFILE_ORIGIN:-https://portfolio.kira.pics}"
export SERVER_INTERNAL_URL="http://127.0.0.1:3002"

(cd apps/server && HOST=127.0.0.1 PORT=3002 exec node dist/index.mjs) &
api=$!
(cd apps/web && exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p "${PORT:-3000}") &
web=$!

trap 'kill "$api" "$web" 2>/dev/null || true' EXIT
trap 'exit 0' INT TERM

# Exit the container if either process dies so the orchestrator restarts it.
wait -n "$api" "$web"
exit 1
