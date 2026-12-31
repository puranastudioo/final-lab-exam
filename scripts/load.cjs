// Seeded workload: 100 warm reads, then 1,000 operations from 20 clients. LOSE=west kills that replica
// after 300 operations and restores it after 700. Same seed gives the same operations in both runs.
const fs = require("node:fs"),
  os = require("node:os"),
  { execFile } = require("node:child_process"),
  { login } = require("./rehearsal.cjs");
const base = process.env.BASE_URL || "http://127.0.0.1:3000",
  SEED = Number(process.env.SEED || 11),
  LOSE = process.env.LOSE,
  name = LOSE ? "interrupted" : "healthy",
  THINK = Number(process.env.THINK_MS || 120),
  TOTAL = 1000,
  CLIENTS = 20,
  tag = (LOSE ? "x" : "h") + Date.now().toString(36);
const roles = { resolve: "relay", publish: "scientist" },
  script = require("../data/drift.json"),
  rows = [],
  accepted = new Map(),
  marks = {},
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
let done = 0,
  T,
  t0;
const docker = (...a) =>
  new Promise((ok, no) =>
    execFile("docker", ["compose", ...a], (e, o) => (e ? no(e) : ok(o))),
  );
async function hit(kind, path, role, body, expect = 200) {
  const at = performance.now() - t0,
    t = performance.now(),
    row = { kind, at: Math.round(at) };
  try {
    const r = await fetch(base + "/" + path, {
      method: body ? "POST" : "GET",
      signal: AbortSignal.timeout(5000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + T[role],
      },
      body: body && JSON.stringify(body),
    });
    row.node = r.headers.get("x-node");
    row.request = r.headers.get("x-request-id");
    row.status = r.status;
    row.replayed = r.headers.get("x-replayed") === "true";
    row.body = await r.json().catch(() => null);
  } catch (e) {
    row.status = e.name === "TimeoutError" ? "timeout" : "network";
  }
  row.ms = performance.now() - t;
  row.ok = row.status === expect;
  return row;
}
async function client(n) {
  let s = SEED * 1000 + n + 1;
  const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 5; i++) r();
  const dives = [0, 1].map((k) => ({ id: `load-${tag}-${n}-${k}`, v: 0 }));
  for (let i = 0; i < TOTAL / CLIENTS; i++) {
    const d = dives[i % 2],
      x = r(),
      pause = THINK * (0.5 + r());
    let row;
    if (d.v === 0 || x < 0.2) {
      const c = script[d.v],
        key = `op-${d.v}`,
        role = roles[c.action] || "pilot",
        body = { ...c, key, version: d.v };
      let tries = 0;
      do {
        if (tries) await wait(200);
        row = await hit("decision", "api/dive/" + d.id, role, body, 201);
        row.tries = ++tries;
        if (!row.ok)
          ((row.lost = true),
            rows.push({ ...row, body: undefined, kind: "decision-attempt" }));
      } while (!row.ok && tries < 8);
      row.key = d.id + "/" + key;
      if (row.ok) {
        accepted.set(row.key, d.v + 1);
        d.v++;
      }
    } else if (x < 0.25)
      row = await hit(
        "conflict",
        "api/dive/" + d.id,
        "pilot",
        { action: "wait", key: "stale-" + i, version: d.v + 5 },
        409,
      );
    else if (x < 0.4) {
      row = await hit(
        "history",
        `api/dive/${d.id}?at=${Math.floor(r() * (d.v + 1))}`,
        "scientist",
      );
    } else if (x < 0.5)
      row = await hit("advice", `api/dive/${d.id}/advice`, "pilot");
    else {
      row = await hit("live", "api/dive/" + d.id, "relay");
      if (row.ok && row.body.version !== d.v)
        ((row.ok = false), (row.status = "stale"));
    }
    delete row.body;
    rows.push(row);
    done++;
    if (i < TOTAL / CLIENTS - 1) await wait(pause);
  }
  return dives;
}
(async () => {
  T = {
    pilot: await login("pilot"),
    relay: await login("relay"),
    scientist: await login("scientist"),
  };
  t0 = performance.now();
  for (let i = 0; i < 100; i += 20)
    await Promise.all(
      Array.from({ length: 20 }, () => hit("warm", "api/dive/warm", "pilot")),
    );
  t0 = performance.now();
  const outage =
    LOSE &&
    (async () => {
      while (done < 300) await wait(10);
      marks.killed = Math.round(performance.now() - t0);
      await docker("kill", LOSE);
      while (done < 700) await wait(10);
      marks.startIssued = Math.round(performance.now() - t0);
      await docker("start", LOSE);
      for (;;) {
        const r = await hit("probe", "api/dive/warm", "pilot");
        if (r.node === LOSE) {
          marks.servingAgain = Math.round(performance.now() - t0);
          break;
        }
        await wait(50);
      }
    })();
  const dives = (
      await Promise.all(Array.from({ length: CLIENTS }, (_, n) => client(n)))
    ).flat(),
    seconds = (performance.now() - t0) / 1000;
  await outage;
  let missing = 0,
    extra = 0,
    journal = 0;
  for (const d of dives) {
    const e = await (
      await fetch(`${base}/api/dive/${d.id}/events`, {
        headers: { Authorization: "Bearer " + T.pilot },
      })
    ).json();
    journal += e.length;
    for (const x of e)
      if (accepted.get(d.id + "/" + x.key) !== x.version) extra++;
    for (const [k] of accepted)
      if (k.startsWith(d.id + "/") && !e.some((x) => d.id + "/" + x.key === k))
        missing++;
  }
  const rank = (a, q) => +a[Math.ceil(q * a.length) - 1]?.toFixed(1),
    ops = rows.filter((r) => r.kind !== "decision-attempt"),
    stat = (k) => {
      const a = ops
        .filter((r) => r.kind === k && r.ok)
        .map((r) => r.ms)
        .sort((x, y) => x - y);
      return { ok: a.length, p50: rank(a, 0.5), p95: rank(a, 0.95) };
    },
    tally = (f) =>
      ops.reduce((o, r) => ((o[f(r)] = (o[f(r)] || 0) + 1), o), {});
  const bad = ops.filter((r) => !r.ok),
    report = {
      run: name,
      seed: SEED,
      hardware: {
        cpu: os.cpus()[0].model,
        cores: os.cpus().length,
        memoryGb: Math.round(os.totalmem() / 2 ** 30),
      },
      operations: ops.length,
      clients: CLIENTS,
      thinkMs: THINK,
      seconds: +seconds.toFixed(2),
      throughput: +(ops.length / seconds).toFixed(1),
      mix: tally((r) => r.kind),
      byInstance: tally((r) => r.node || "none"),
      latencyMs: Object.fromEntries(
        ["live", "history", "advice", "decision"].map((k) => [k, stat(k)]),
      ),
      deliberateConflicts: ops.filter((r) => r.kind === "conflict" && r.ok)
        .length,
      unexpectedFailures: bad.length,
      failureShare: bad.length / ops.length,
      failures: bad.map((r) => ({ kind: r.kind, status: r.status, at: r.at })),
      unacknowledgedAttempts: rows.filter((r) => r.kind === "decision-attempt")
        .length,
      recoveredByRetry: ops.filter(
        (r) => r.kind === "decision" && r.tries > 1 && r.ok,
      ).length,
      reconciliation: {
        acceptedKeys: accepted.size,
        journalRows: journal,
        missingFromJournal: missing,
        notAcknowledged: extra,
      },
      outage: LOSE
        ? {
            replica: LOSE,
            ...marks,
            redundancyLostMs: marks.servingAgain - marks.killed,
          }
        : undefined,
    };
  fs.mkdirSync("evidence/load", { recursive: true });
  fs.writeFileSync(
    `evidence/load/${name}.json`,
    JSON.stringify(report, null, 2),
  );
  fs.writeFileSync(
    `evidence/load/${name}-raw.jsonl`,
    rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  console.log(JSON.stringify(report, null, 1));
  if (
    missing ||
    extra ||
    (!LOSE && (report.failureShare >= 0.01 || report.latencyMs.live.p95 >= 500))
  )
    process.exit(1);
})();
