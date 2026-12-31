// npm run train: deterministic, no random seed. Fit 1-75, choose on 76-90, refit 1-90, then score 91-120 once.
const fs = require("node:fs"),
  crypto = require("node:crypto");
const raw = fs.readFileSync("data/archive.json"),
  rows = JSON.parse(raw);
const features = [
  { name: "noise", divide: 100 },
  { name: "turbulence", divide: 100 },
  { name: "range", divide: 25 },
];
const BOUNDARY = 12; // short links: range <= 12. Fixed at the middle of 1..25 before scoring.
const mean = (a) => a.reduce((n, v) => n + v, 0) / a.length;
const part = (a, b) => rows.filter((r) => r.batch >= a && r.batch <= b);
const constant = (fit) => {
  const c = mean(fit.map((r) => r.received));
  return { p: () => c, params: c };
};
function logit(fit) {
  const x = (s) => [1, ...features.map((f) => s[f.name] / f.divide)],
    w = [0, 0, 0, 0];
  const p = (s) =>
    1 / (1 + Math.exp(-x(s).reduce((a, v, i) => a + v * w[i], 0)));
  for (let epoch = 0; epoch < 160; epoch++)
    for (const s of fit) {
      const d = s.received - p(s);
      x(s).forEach((v, i) => (w[i] += 0.025 * v * d));
    }
  return { p, params: w };
}
function table(fit) {
  // 4 x 3 x 3 cells, each shrunk toward the global rate by 8 pseudo-records
  const g = mean(fit.map((r) => r.received)),
    cells = {};
  const key = (s) =>
    [
      Math.min(3, Math.floor(s.noise / 25)),
      Math.min(2, Math.floor(s.turbulence / 34)),
      Math.min(2, Math.floor((s.range - 1) / 9)),
    ].join("");
  for (const s of fit) {
    const c = (cells[key(s)] ??= [0, 0]);
    c[0] += s.received;
    c[1]++;
  }
  return {
    p: (s) => {
      const c = cells[key(s)] ?? [0, 0];
      return (c[0] + 8 * g) / (c[1] + 8);
    },
    params: cells,
  };
}
const methods = { constant, logit, table };
const brier = (p, on) => mean(on.map((r) => (p(r) - r.received) ** 2));
const development = Object.fromEntries(
  Object.entries(methods).map(([k, f]) => [
    k,
    brier(f(part(1, 75)).p, part(76, 90)),
  ]),
);
const selected = Object.keys(development).sort(
  (a, b) => development[a] - development[b],
)[0];
if (selected !== "logit")
  throw Error("Selection changed: the serving code expects a logistic model");
const final = part(1, 90),
  test = part(91, 120),
  fitted = Object.fromEntries(
    Object.entries(methods).map(([k, f]) => [k, f(final)]),
  );
function bands(p, on) {
  return Array.from({ length: 5 }, (_, i) => {
    const b = on.filter((r) => Math.min(4, Math.floor(p(r) * 5)) === i);
    return {
      lower: i / 5,
      upper: (i + 1) / 5,
      n: b.length,
      forecast: b.length ? mean(b.map(p)) : null,
      observed: b.length ? mean(b.map((r) => r.received)) : null,
    };
  }).filter((b) => b.n);
}
const score = (p, on) => ({
  n: on.length,
  observed: mean(on.map((r) => r.received)),
  forecast: mean(on.map(p)),
  brier: brier(p, on),
  bands: bands(p, on),
});
const evaluation = {
  split: {
    fit: "1-75",
    development: "76-90",
    finalFit: "1-90",
    evaluation: "91-120",
  },
  developmentBrier: development,
  selected,
  boundary: BOUNDARY,
  methods: Object.fromEntries(
    Object.entries(fitted).map(([k, f]) => [k, score(f.p, test)]),
  ),
  short: score(
    fitted.logit.p,
    test.filter((r) => r.range <= BOUNDARY),
  ),
  long: score(
    fitted.logit.p,
    test.filter((r) => r.range > BOUNDARY),
  ),
};
const model = {
  version: "logit-2",
  w: fitted.logit.params,
  featureOrder: ["intercept", ...features.map((f) => f.name)],
  features,
  constant: fitted.constant.params,
  training: {
    command: "npm run train",
    epochs: 160,
    rate: 0.025,
    seed: null,
    note: "deterministic file order",
    rows: final.length,
    batches: "1-90",
  },
  dataRevision: crypto
    .createHash("sha256")
    .update(raw)
    .digest("hex")
    .slice(0, 12),
  brier: evaluation.methods.logit.brier,
};
fs.writeFileSync("data/model.json", JSON.stringify(model, null, 2) + "\n");
fs.writeFileSync(
  "data/evaluation.json",
  JSON.stringify(evaluation, null, 2) + "\n",
);
console.log("development Brier", development, "\nselected", selected);
for (const [k, v] of Object.entries(evaluation.methods))
  console.log(
    k.padEnd(9),
    "n",
    v.n,
    "observed",
    v.observed.toFixed(4),
    "Brier",
    v.brier.toFixed(5),
  );
for (const k of ["short", "long"])
  console.log(
    k,
    "n",
    evaluation[k].n,
    "forecast",
    evaluation[k].forecast.toFixed(3),
    "observed",
    evaluation[k].observed.toFixed(3),
    "Brier",
    evaluation[k].brier.toFixed(4),
  );
