// Exercise the DegradedExperience alert: stop PostgreSQL, keep reading, wait for the alert, then recover.
const { execSync } = require("node:child_process"),
  fs = require("node:fs");
const base = process.env.BASE_URL || "http://127.0.0.1:8080",
  prom = "http://127.0.0.1:9090/api/v1/alerts",
  start = Date.now(),
  t = () => Math.round((Date.now() - start) / 1000),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = { statuses: {} };
(async () => {
  const { token } = await (
    await fetch(base + "/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "pilot",
        password: process.env.PILOT_PASSWORD,
      }),
    })
  ).json();
  const alert = async () =>
    (await (await fetch(prom)).json()).data.alerts.find(
      (a) => a.labels.alertname === "DegradedExperience",
    );
  const run = async (until) => {
    while (t() < 330 && !(await until())) {
      for (let i = 0; i < 10; i++) {
        const r = await fetch(base + "/api/dive/abyss", {
          headers: { Authorization: "Bearer " + token },
        }).catch(() => ({ status: "none" }));
        log.statuses[r.status] = (log.statuses[r.status] || 0) + 1;
        await sleep(100);
      }
    }
  };
  execSync("docker compose stop -t 2 db", { stdio: "ignore" });
  log.databaseStopped = t();
  try {
    await run(async () => (await alert())?.state === "firing");
    log.firing = t();
    log.alert = await alert();
  } finally {
    execSync("docker compose start db", { stdio: "ignore" });
    log.databaseStarted = t();
  }
  await run(async () => !(await alert()));
  log.resolved = t();
  fs.writeFileSync(
    "evidence/ops/degraded-alert.json",
    JSON.stringify(log, null, 2),
  );
  console.log(JSON.stringify(log));
})();
