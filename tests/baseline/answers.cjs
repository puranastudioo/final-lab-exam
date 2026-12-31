const o = require(process.cwd() + "/dist/ocean"),
  d = require(process.cwd() + "/dist/dive");
const t = Date.now();
const a = o.advise(d.opening());
console.log(
  o.mission.name,
  "starter advice",
  a.choices.map((c) => c.packet + " " + c.expected.toFixed(2)).join(" | "),
  "states",
  a.explored,
  Date.now() - t + "ms",
);
const r = o.reconstruct(["TX", "B", "M"]);
console.log(
  "starter verdict",
  r.verdict,
  r.fits.length,
  JSON.stringify(
    r.fits.map((f) => [
      f.x,
      f.y,
      f.delay,
      +f.rms.toFixed(2),
      f.records.map((q) => q.matches.map((m) => m.observed)),
    ]),
  ),
);
