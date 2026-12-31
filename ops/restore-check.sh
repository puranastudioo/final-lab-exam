#!/usr/bin/env bash
# Back up the running database, restore it into a separate instance, replay a dive there.
# usage: bash ops/restore-check.sh <dive>
set -euo pipefail
dive=${1:?dive}; box=nereid-restore-$$; trap 'docker rm -f $box >/dev/null' EXIT
docker compose exec -T db pg_dump -U ocean -Fc ocean > "/tmp/$box.dump"
docker run -d --name $box -e POSTGRES_USER=ocean -e POSTGRES_PASSWORD=restore -e POSTGRES_DB=ocean -p 127.0.0.1::5432 postgres:17-alpine >/dev/null
until docker exec $box pg_isready -U ocean -h 127.0.0.1 >/dev/null 2>&1; do sleep 0.5; done
docker exec -i $box pg_restore -U ocean -d ocean < "/tmp/$box.dump"; rm "/tmp/$box.dump"
port=$(docker port $box 5432 | head -1 | cut -d: -f2)
DATABASE_URL=postgres://ocean:restore@127.0.0.1:$port/ocean node scripts/replay.cjs --db "$dive"
