#!/usr/bin/env bash
# Reproduce the inherited faults on the untouched starter (git tag "baseline"). Needs REDIS_URL for the cache fault.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); d=$(mktemp -d); trap 'kill $pid 2>/dev/null; rm -rf "$d"' EXIT
git archive baseline | tar -x -C "$d"; cd "$d"; npm ci --silent; npx tsc
node "$here/answers.cjs"; SCENARIO=mirror node "$here/answers.cjs"
PORT=3055 DB_FILE="$d/b.sqlite" node dist/main.js > /dev/null & pid=$!; sleep 2; node "$here/live.cjs"
