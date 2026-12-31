// npm run evaluate: recompute held-out metrics from the saved parameters only, then compare with the
// application, and with a live server when BASE_URL is set.
const rows = require("../data/archive.json").filter((r) => r.batch > 90),
  md = require("../data/model.json"),
  saved = require("../data/evaluation.json"),
  app = require("../dist/ocean");
const p = (r) =>
  1 /
  (1 +
    Math.exp(
      -(
        md.w[0] +
        (md.w[1] * r.noise) / 100 +
        (md.w[2] * r.turbulence) / 100 +
        (md.w[3] * r.range) / 25
      ),
    ));
const brier =
  rows.reduce((a, r) => a + (p(r) - r.received) ** 2, 0) / rows.length;
const drift = Math.max(...rows.map((r) => Math.abs(p(r) - app.probability(r))));
console.log({
  n: rows.length,
  brier,
  saved: saved.methods.logit.brier,
  largestDifferenceFromApp: drift,
});
if (Math.abs(brier - saved.methods.logit.brier) > 1e-12 || drift > 1e-12)
  process.exit(1);
console.table(saved.methods.logit.bands);
if (process.env.BASE_URL)
  (async () => {
    const { login, request } = require("./rehearsal.cjs"),
      m = await request("api/mission", await login("scientist"));
    const d = Math.max(...m.windows.map((w) => Math.abs(w.p - p(w))));
    console.log(
      "live API: largest difference over",
      m.windows.length,
      "windows",
      d,
    );
    if (d > 1e-12) process.exit(1);
  })();
