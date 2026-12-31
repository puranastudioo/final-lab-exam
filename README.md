# Nereid mission control

CS-301L Full Stack Web Development Lab, final examination, Fall 2026.

Three underwater vehicles must pass recordings up to a surface station through short, unreliable contacts. Nereid plans each send, records every decision, and says what the recovered evidence does and does not prove.

![The mission desk: three vehicles under the ice, the open contact, and the recommended action](evidence/screens/desk-1366.png)

| Read this | For |
|---|---|
| [docs/REPORT.pdf](docs/REPORT.pdf) | The full report: faults found, results, limits |
| [docs/work-record.md](docs/work-record.md) | Work items, decisions, AI use, self-review |
| [evidence/](evidence) | Screens, load results, outage and release records |

**Built with** NestJS, TypeORM, PostgreSQL, Redis, React, Redux, NGINX, Docker, Prometheus, Grafana and GitHub Actions. The scene picture and video are AI-generated decoration; every number, label and link on them comes from the API.

| Folder | Holds |
|---|---|
| `src/` | API, planner, forecast model, evidence analysis |
| `web/` | React interface |
| `data/` | Mission files and training records |
| `tests/` | Unit, API and browser tests, independent Python reference |
| `ops/`, `compose.yaml` | NGINX, monitoring, release and restore scripts |

## Laptop launch (one process, SQL.js)

Needs Node.js 22.

    npm ci
    npm run build
    npm test
    npm start

Open http://127.0.0.1:3000 in three separate browser sessions. Local passwords: `pilot-local`, `relay-local`, `scientist-local`.
Direct links look like `/#/dive/NAME/signal?v=7`. To open a dive on another manifest, put a valid JSON file in `data/` and type its name in the Manifest box, or use `?scenario=mirror`. No restart is needed. An invalid file is refused with its reasons and nothing is written.

## Deployment (two replicas, NGINX, PostgreSQL, Redis, Prometheus, Grafana)

    node scripts/setup.cjs
    docker build --build-arg RELEASE_ID=$(git rev-parse --short HEAD) -t nereid:local .
    docker compose up -d --no-build --wait
    BASE_URL=http://127.0.0.1:8080 node --env-file=.env scripts/rehearsal.cjs

App: http://127.0.0.1:8080. Prometheus: http://127.0.0.1:9090. Grafana: http://127.0.0.1:3100 (admin, `GRAFANA_PASSWORD` in `.env`). Role passwords are in `.env`. `migrate` runs once before the replicas start. `docker compose down` keeps the data.
A permitted configuration change, for example `SCENARIO=mirror` or `TOKEN_TTL=2m` in `.env`, followed by the same `up` and `rehearsal` commands, repeats the procedure. With `SCENARIO=mirror` use `scripts/field.cjs data/passage.json` as the check.

## Commands for the panel

| Purpose | Command |
|---|---|
| Independent planner check, up to five windows | `npm run verify` or `npm run verify -- data/FILE.json` |
| Separate Python reference | `python3 tests/oracle.py .` |
| Train, then re-score held-out data | `npm run train`, `npm run evaluate` (add `BASE_URL` to include the live API) |
| Run a log on a fresh dive | `node scripts/field.cjs data/drift.json NAME` |
| Replay an evidence package, optionally to a version | `npm run replay -- exports/NAME.json 6` |
| API tests on real PostgreSQL and Redis | `TEST_DATABASE_URL=... TEST_REDIS_URL=... npm run test:api` (the test database is wiped) |
| Browser journeys | `npm run test:e2e` (needs Playwright and Chromium) |
| Load, healthy then with a lost replica | `node --env-file=.env scripts/load.cjs`, then `LOSE=west node --env-file=.env scripts/load.cjs`, both with `BASE_URL` |
| Back up, restore elsewhere, replay | `bash ops/restore-check.sh NAME` |
| Release with automatic rollback | `IMAGE=... RELEASE_DIR=... bash ops/release.sh` |
| Reproduce the starter's faults | `REDIS_URL=redis://... bash tests/baseline/run.sh` |

## API additions

Every starter route is kept. Dive reads take `at` (a version) and `scenario` (before launch).

- `POST /api/dive/:id`: `{key, version, action}` plus `packet` for send, `outcome` for resolve, optional `scenario` for launch. `X-Replayed: true` marks an answer repeated from the journal.
- `GET /api/dive/:id/advice`: previews with `set=W5:0`, `remove=W6`, `bonus=Trace:25`, `forecast=constant`. Previews are never stored.
- `GET /api/dive/:id/manifest`, `/export`; `GET /api/model`; `POST /api/manifest/check`.
- Errors are always `{statusCode, error, message, requestId}`. 503 means the database is unavailable or the dive lock was busy; retry the same command.

## Cache

Key `nereid:view:1:{dive}:{opened}:{version}`, 300 s expiry, immutable values. PostgreSQL always supplies the current version number, so no invalidation is needed. Without Redis, reads go to PostgreSQL.
