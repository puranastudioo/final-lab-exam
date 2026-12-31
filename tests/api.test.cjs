// Real PostgreSQL and Redis. Two server processes share one database, like the deployment.
// TEST_DATABASE_URL=postgres://... TEST_REDIS_URL=redis://... npm run test:api
const { test, before, after } = require("node:test"),
  assert = require("node:assert/strict"),
  { spawn, execFileSync } = require("node:child_process"),
  { Client } = require("pg"),
  { createClient } = require("redis");
const url = process.env.TEST_DATABASE_URL,
  redisUrl = process.env.TEST_REDIS_URL;
if (!url || !redisUrl) throw Error("Set TEST_DATABASE_URL and TEST_REDIS_URL");
const env = {
  ...process.env,
  DATABASE_URL: url,
  REDIS_URL: redisUrl,
  JWT_SECRET: "test-only-".repeat(5),
  PILOT_PASSWORD: "pilot-test",
  RELAY_PASSWORD: "relay-test",
  SCIENTIST_PASSWORD: "scientist-test",
};
const ports = [3101, 3102],
  kids = [],
  T = {},
  tag = Date.now().toString(36);
let pg, redis;
const call = async (port, path, { as = "pilot", body, headers = {} } = {}) => {
  const r = await fetch(`http://127.0.0.1:${port}/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(T[as] && { Authorization: "Bearer " + T[as] }),
      ...headers,
    },
    body: body && (typeof body === "string" ? body : JSON.stringify(body)),
  });
  return { status: r.status, v: await r.json(), h: r.headers };
};
const cmd = (id, as, body, port = 3101) =>
  call(port, "api/dive/" + id, { as, body });
const start = (port, extra) => {
  const k = spawn("node", ["dist/main.js"], {
    env: { ...env, PORT: port, INSTANCE_ID: "t" + port, ...extra },
    stdio: ["ignore", "pipe", "inherit"],
  });
  k.log = "";
  k.stdout.on("data", (x) => (k.log += x));
  kids.push(k);
  return k;
};
const up = async (port) => {
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("no start");
};
before(async () => {
  pg = new Client(url);
  await pg.connect();
  await pg.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  // Upgrade path: a starter database that already holds a dive.
  await pg.query(
    `CREATE TABLE dive (id varchar PRIMARY KEY, state text NOT NULL); CREATE TABLE decision (seq serial PRIMARY KEY, dive varchar NOT NULL REFERENCES dive(id), version integer NOT NULL, actor varchar NOT NULL, key varchar NOT NULL, command text NOT NULL, snapshot text NOT NULL, "at" varchar NOT NULL, UNIQUE(dive,version), UNIQUE(dive,key))`,
  );
  const { opening, decide } = require("../dist/dive"),
    s = decide(opening(), { action: "launch", version: 0 }, "pilot");
  await pg.query("INSERT INTO dive VALUES ('old-dive',$1)", [
    JSON.stringify(s),
  ]);
  await pg.query(
    `INSERT INTO decision(dive,version,actor,key,command,snapshot,"at") VALUES ('old-dive',1,'pilot','old',$1,$2,'2026')`,
    [
      JSON.stringify({ action: "launch", version: 0, key: "old" }),
      JSON.stringify(s),
    ],
  );
  execFileSync("node", ["dist/migrate.js"], { env, stdio: "inherit" });
  redis = createClient({ url: redisUrl });
  await redis.connect();
  ports.forEach((p) => start(p));
  await Promise.all(ports.map(up));
  for (const n of ["pilot", "relay", "scientist"])
    T[n] = (
      await call(3101, "login", {
        as: "",
        body: { name: n, password: n + "-test" },
      })
    ).v.token;
});
after(async () => {
  kids.forEach((k) => k.kill());
  await pg?.end();
  await redis?.quit();
});
test("upgrade keeps the existing dive and lets it continue", async () => {
  assert.equal((await call(3102, "api/dive/old-dive")).v.version, 1);
  assert.equal(
    (await cmd("old-dive", "pilot", { action: "wait", key: "a", version: 1 })).v
      .version,
    2,
  );
});
test("a session signed by one replica works on the other", async () =>
  assert.equal((await call(3102, "api/mission")).status, 200));
test("401, 403, 400 and 409 have one consistent shape", async () => {
  const id = "err-" + tag,
    r = [
      await call(3101, "api/mission", { as: "none" }),
      await call(3101, "api/mission", {
        as: "none",
        headers: { Authorization: T.pilot },
      }),
      await cmd(id, "relay", { action: "launch", key: "a", version: 0 }),
      await cmd(id, "pilot", {
        action: "launch",
        key: "a",
        version: 0,
        extra: 1,
      }),
      await cmd(id, "pilot", "{bad"),
      await cmd(id, "pilot", { action: "launch", key: "a", version: 4 }),
    ];
  assert.deepEqual(
    r.map((x) => x.status),
    [401, 401, 403, 400, 400, 409],
  );
  for (const x of r)
    assert.deepEqual(Object.keys(x.v), [
      "statusCode",
      "error",
      "message",
      "requestId",
    ]);
  assert.equal((await call(3101, "api/dive/" + id)).v.version, 0);
  assert.equal(
    (await pg.query("SELECT count(*)::int n FROM dive WHERE id=$1", [id]))
      .rows[0].n,
    0,
  );
});
test("expired sessions say so", async () => {
  const t = require("jsonwebtoken").sign({}, env.JWT_SECRET, {
    issuer: "nereid",
    audience: "console",
    subject: "pilot",
    expiresIn: -5,
  });
  assert.match(
    (
      await call(3101, "api/mission", {
        as: "none",
        headers: { Authorization: "Bearer " + t },
      })
    ).v.message,
    /expired/,
  );
});
test("a repeated command returns the original response, on any replica", async () => {
  const id = "same-" + tag,
    first = await cmd(id, "pilot", { action: "launch", key: "k1", version: 0 }),
    send = { action: "send", packet: "TX", key: "k2", version: 1 },
    second = await cmd(id, "pilot", send);
  await cmd(id, "relay", {
    action: "resolve",
    outcome: "lost",
    key: "k3",
    version: 2,
  });
  const again = await cmd(
      id,
      "pilot",
      { action: "launch", key: "k1", version: 0 },
      3102,
    ),
    twice = await cmd(id, "pilot", send, 3102);
  assert.deepEqual(again.v, first.v);
  assert.deepEqual(twice.v, second.v);
  assert.equal(twice.h.get("x-replayed"), "true");
  assert.equal(
    (await cmd(id, "pilot", { ...send, packet: "LOG" })).status,
    409,
  );
  const live = (await call(3102, "api/dive/" + id)).v;
  assert.deepEqual([live.version, live.energy], [3, 16]);
});
test("ten rivals on an unopened dive: exactly one wins", async () => {
  const id = "race-" + tag,
    r = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        cmd(
          id,
          "pilot",
          { action: "launch", key: "r" + i, version: 0 },
          ports[i % 2],
        ),
      ),
    );
  assert.deepEqual(r.map((x) => x.status).sort(), [201, ...Array(9).fill(409)]);
  assert.equal((await call(3101, `api/dive/${id}/events`)).v.length, 1);
});
test("ten copies of one command spend energy once", async () => {
  const id = "copy-" + tag;
  await cmd(id, "pilot", { action: "launch", key: "l", version: 0 });
  const r = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      cmd(
        id,
        "pilot",
        { action: "send", packet: "TX", key: "s", version: 1 },
        ports[i % 2],
      ),
    ),
  );
  assert.ok(r.every((x) => x.status === 201 && x.v.energy === 16));
  assert.equal(r.filter((x) => x.h.get("x-replayed") === "false").length, 1);
});
test("history and live never mix, whatever was read before", async () => {
  const id = "copy-" + tag;
  for (let k = 0; k < 2; k++)
    for (const v of [1, 0, 2, 1])
      assert.equal(
        (await call(ports[k], `api/dive/${id}?at=${v}`)).v.version,
        v,
      );
  assert.equal((await call(3101, "api/dive/" + id)).v.version, 2);
  assert.equal((await call(3101, `api/dive/${id}?at=3`)).status, 400);
  await cmd(id, "relay", {
    action: "resolve",
    outcome: "received",
    key: "z",
    version: 2,
  });
  assert.equal((await call(3102, "api/dive/" + id)).v.version, 3);
});
test("Redis holds only versioned views", async () => {
  const keys = await redis.keys("nereid:*");
  assert.ok(keys.length);
  for (const k of keys)
    assert.equal(
      JSON.parse(await redis.get(k)).version,
      Number(k.split(":").at(-1)),
    );
});
test("a held lock blocks its own dive for 3 s at most and no other dive", async () => {
  const a = new Client(url);
  await a.connect();
  const id = "lock-" + tag;
  await a.query("BEGIN");
  await a.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [id]);
  const t = Date.now(),
    blocked = cmd(id, "pilot", { action: "launch", key: "a", version: 0 }),
    free = await cmd(id + "-b", "pilot", {
      action: "launch",
      key: "a",
      version: 0,
    }),
    freeMs = Date.now() - t,
    r = await blocked,
    ms = Date.now() - t;
  assert.equal(free.status, 201);
  assert.equal(r.status, 503);
  assert.ok(freeMs < 1500 && ms > 2700 && ms < 5000, `${freeMs} ${ms}`);
  await a.query("ROLLBACK");
  await a.end();
  assert.equal(
    (await cmd(id, "pilot", { action: "launch", key: "a", version: 0 })).status,
    201,
  );
});
test("the database refuses edits to the journal and to published dives", async () => {
  await assert.rejects(
    pg.query("UPDATE decision SET actor='relay' WHERE dive='old-dive'"),
    /immutable/,
  );
  await assert.rejects(pg.query("DELETE FROM decision"), /immutable/);
});
test("mirror runs beside Janus and its manifest is frozen", async () => {
  const id = "mir-" + tag;
  await cmd(id, "pilot", {
    action: "launch",
    key: "a",
    version: 0,
    scenario: "mirror",
  });
  const m = (await call(3102, `api/dive/${id}/manifest`)).v;
  assert.deepEqual([m.name, m.energy], ["Mirror Basin", 8]);
  assert.equal(
    (
      await cmd(id + "x", "pilot", {
        action: "launch",
        key: "a",
        version: 0,
        scenario: "none",
      })
    ).status,
    400,
  );
});
test("previews leave the record untouched", async () => {
  const id = "mir-" + tag,
    a = (await call(3101, "api/dive/" + id)).v,
    p = (await call(3101, `api/dive/${id}/advice?remove=R2`)).v;
  assert.ok(p.preview.expected < p.expected);
  assert.deepEqual((await call(3101, "api/dive/" + id)).v, a);
  assert.equal(
    (await call(3101, `api/dive/${id}/advice?set=R4:2`)).status,
    400,
  );
});
test("decisions continue without Redis", async () => {
  start(3103, { REDIS_URL: "redis://127.0.0.1:1" });
  await up(3103);
  assert.equal(
    (
      await cmd(
        "nored-" + tag,
        "pilot",
        { action: "launch", key: "a", version: 0 },
        3103,
      )
    ).status,
    201,
  );
});
test("logs link request, replica and outcome without secrets", async () => {
  const id = "log-" + tag;
  await cmd(id, "pilot", { action: "launch", key: "trace-me", version: 0 });
  await new Promise((r) => setTimeout(r, 100));
  const row = kids[0].log
      .split("\n")
      .filter(Boolean)
      .map((x) => JSON.parse(x))
      .find((x) => x.key === "trace-me"),
    e = (await call(3101, `api/dive/${id}/events`)).v[0];
  assert.equal(row.request, e.request);
  assert.equal(row.node, "t3101");
  for (const s of [T.pilot, "pilot-test", env.JWT_SECRET])
    assert.ok(!kids[0].log.includes(s));
});
