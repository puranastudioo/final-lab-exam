#!/usr/bin/env bash
# Promote one already-tested image. RELEASE_DIR holds .env and the active image, outside the checkout.
set -euo pipefail
: "${IMAGE:?immutable image reference}" "${RELEASE_DIR:?private path on the release host}"
PROJECT=${PROJECT:-nereid}; PORT=${EDGE_PORT:-8080}
previous=$(cat "$RELEASE_DIR/active" 2>/dev/null || true)
dc() { docker compose -p "$PROJECT" --env-file "$RELEASE_DIR/.env" "$@"; }
launch() {
  export IMAGE="$1"
  local want; want=$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1") || return 1
  dc up -d --no-build --wait --wait-timeout "${WAIT:-90}" || return 1
  EXPECT_RELEASE="$want" BASE_URL="http://127.0.0.1:$PORT" node --env-file="$RELEASE_DIR/.env" scripts/rehearsal.cjs || return 1
}
case "$IMAGE" in *@sha256:*) docker pull "$IMAGE";; esac
if launch "$IMAGE"; then
  printf '%s\n' "$IMAGE" > "$RELEASE_DIR/active"; echo "ACTIVE $IMAGE"
else
  echo "FAILED $IMAGE"
  if [ -n "$previous" ]; then launch "$previous" && echo "RESTORED $previous"; fi
  exit 1
fi
