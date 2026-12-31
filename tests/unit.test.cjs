const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const o = require("../dist/ocean"),
  d = require("../dist/dive"),
  { shape, version } = require("../dist/dto"),
  { oracle, generate } = require("../scripts/verify.cjs");
const janus = o.loadManifest("mission"),
  mirror = o.loadManifest("mirror"),
  near = (a, b, e = 1e-9) =>
    assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const run = (m, actions, stop = 99) => {
  let s = d.opening(m);
  for (const c of actions.slice(0, stop))
    s = d.decide(
      s,
      { ...c, version: s.version },
      c.action === "resolve"
        ? "relay"
        : c.action === "publish"
          ? "scientist"
          : "pilot",
      m,
    );
  return s;
};
const drift = require("../data/drift.json"),
  passage = require("../data/passage.json");
const bad = (f, status) => assert.throws(f, (e) => e.getStatus() === status);
// Expected numbers below come from tests/oracle.py, written separately in Python.
test("Janus: TX is worth 99.176590, not a tie with LOG", () => {
  const a = o.advise(d.opening(janus), janus);
  assert.equal(a.recommended, "TX");
  near(a.expected, 99.17659034820119);
  near(a.choices.find((c) => c.packet === "WAIT").expected, 92.07121823519648);
  near(a.choices.find((c) => c.packet === "LOG").expected, 90.87554658342908);
});
test("Mirror: TX is worth 40.967929 and WAIT beats an equal LOG", () => {
  const a = o.advise(d.opening(mirror), mirror);
  near(a.expected, 40.96792935103214);
  assert.deepEqual(
    a.choices.map((c) => c.packet),
    ["TX", "WAIT", "LOG"],
  );
});
test("range uses the training scale", () =>
  near(
    o.probability(janus.windows[3]),
    1 /
      (1 +
        Math.exp(
          -(
            4.990163566717716 -
            4.020388838300421 * 0.72 -
            1.676790426514549 * 0.61 -
            (2.6716392349451485 * 21) / 25
          ),
        )),
  ));
test("planner matches full enumeration on 40 seeded dives", () => {
  for (let k = 0; k < 40; k++) {
    const m = generate(9000 + k, janus, 4 + (k % 2)),
      a = o.advise(d.opening(m), m),
      b = oracle(m, o.model);
    assert.equal(a.recommended, b.pick);
    for (const x of b.out)
      near(a.choices.find((c) => c.packet === x.packet).expected, x.expected);
  }
});
test("equal surface score, different underwater copies, different best action", () => {
  const a = {
      step: 5,
      energy: 5,
      copies: {
        Kite: ["TX", "LOG"],
        Bell: ["B", "ICE", "TX"],
        Moth: ["M", "MAP"],
        Ice: ["B", "M"],
      },
    },
    b = structuredClone(a);
  b.copies.Bell = ["B", "ICE"];
  assert.equal(o.advise(a, janus).recommended, "TX");
  assert.notEqual(o.advise(b, janus).recommended, "TX");
});
test("exact ties go to the cheaper action, then ASCII order", () => {
  const m = structuredClone(mirror);
  m.packets.forEach((p) => (p.value = 5));
  m.sets = [];
  const a = o.advise(d.opening(m), m);
  // TX and LOG are now equally useful, so ASCII order decides.
  assert.equal(a.recommended, "LOG");
  m.windows = m.windows.slice(1);
  const b = o.advise(d.opening(m), m);
  assert.ok(
    b.choices.findIndex((c) => c.packet === "B") <
      b.choices.findIndex((c) => c.packet === "ICE"),
  );
});
test("end of horizon has a score and no action", () => {
  const a = o.advise(run(janus, drift), janus);
  assert.equal(a.recommended, null);
  assert.equal(a.final, 107);
});
test("removing W6 changes nothing in the official plan", () => {
  const q = o.forecasts(janus, o.model),
    before = o.canonical(janus),
    m = structuredClone(janus);
  m.windows.splice(5, 1);
  const p = q.toSpliced(5, 1);
  const a = o.advise(d.opening(m), m, p);
  assert.ok(a.expected < 99.17);
  assert.equal(o.canonical(janus), before);
});
test("drift: 17 energy spent, 107 points, Delayed", () => {
  const v = d.view(run(janus, drift), { manifest: janus, scenario: "mission" });
  assert.deepEqual(
    [
      v.version,
      v.energy,
      v.score.base,
      v.score.total,
      v.science.verdict,
      v.phase,
    ],
    [20, 0, 51, 107, "Delayed", "Published"],
  );
  assert.deepEqual([...v.copies.Ice].sort(), ["B", "ICE", "M", "MAP", "TX"]);
  assert.deepEqual(v.copies.Bell.sort(), ["B", "ICE", "TX"]);
});
test("drift after W3 is Insufficient with 12 energy; after W6 it is Delayed", () => {
  const a = d.view(run(janus, drift, 7), { manifest: janus }),
    b = d.view(run(janus, drift, 13), { manifest: janus });
  assert.deepEqual(
    [a.energy, a.science.verdict, a.science.missing],
    [12, "Insufficient", ["TX", "M"]],
  );
  assert.deepEqual([b.energy, b.science.verdict], [4, "Delayed"]);
});
test("energy is paid when a send is accepted, also when lost", () => {
  assert.equal(run(janus, drift, 4).energy, 14);
  assert.equal(run(janus, drift, 5).energy, 14);
  assert.ok(!run(janus, drift, 5).copies.Bell.includes("M"));
});
test("mirror passage: 72 points, nothing left", () => {
  const v = d.view(run(mirror, passage), { manifest: mirror });
  assert.deepEqual(
    [v.energy, v.score.total, v.science.verdict],
    [0, 72, "Ambiguous"],
  );
});
test("clock conversion keeps full precision", () => {
  near(o.calibrate("Bell", 8154, janus), 11488.465396188565);
  near(o.calibrate("Kite", 11820, janus), 10000);
  assert.ok(!Number.isInteger(o.calibrate("Bell", 8154, janus)));
});
test("Janus has one explanation, using peaks 2, 3 and 5", () => {
  const r = o.reconstruct(["TX", "B", "M"], janus);
  assert.deepEqual(
    r.fits.map((f) => [f.x, f.y, f.delay]),
    [[900, 600, 320]],
  );
  near(r.fits[0].rms, 1.9280014257166185, 1e-7);
  assert.deepEqual(
    r.fits[0].records.map((k) => k.matches.map((x) => x.index)),
    [
      [1, 2, 4],
      [1, 2, 4],
    ],
  );
});
test("Mirror keeps both explanations", () => {
  const r = o.reconstruct(["TX", "B", "M"], mirror);
  assert.equal(r.verdict, "Ambiguous");
  assert.deepEqual(
    r.fits.map((f) => [f.x, f.y, f.delay]),
    [
      [300, 900, 0],
      [600, 600, 480],
    ],
  );
  assert.deepEqual(
    r.fits[1].records.map((k) => k.matches.map((x) => x.index)),
    [
      [1, 3, 5],
      [2, 3, 5],
    ],
  );
  assert.ok(r.proposal.decisive);
});
test("one peak never explains two emissions, and each residual obeys the tolerance", () => {
  const m = structuredClone(janus);
  m.packets[1].peaks = [8154, 9250];
  assert.equal(o.reconstruct(["TX", "B", "M"], m).verdict, "Unresolved");
  const t = structuredClone(janus);
  t.tolerance = 3.9;
  assert.equal(o.reconstruct(["TX", "B", "M"], t).verdict, "Unresolved");
  t.tolerance = 3.92;
  assert.equal(o.reconstruct(["TX", "B", "M"], t).verdict, "Delayed");
});
test("zero-delay evidence is a Reflection", () => {
  const m = structuredClone(mirror);
  m.delays = [0];
  assert.equal(o.reconstruct(["TX", "B", "M"], m).verdict, "Reflection");
});
test("any missing recording is Insufficient with no fit offered", () => {
  for (const x of ["TX", "B", "M"]) {
    const r = o.reconstruct(
      ["TX", "B", "M"].filter((p) => p !== x),
      janus,
    );
    assert.deepEqual(
      [r.verdict, r.missing, r.fits.length],
      ["Insufficient", [x], 0],
    );
  }
});
test("collections report exactly what is absent", () =>
  assert.deepEqual(
    o.value(["TX", "MAP"], janus).bonuses.map((b) => b.missing),
    [["B", "M"], ["ICE"], ["LOG"]],
  ));
test("rules: wrong role 403, stale version 409, illegal packet 409, unknown packet 400", () => {
  const s = run(janus, drift, 1);
  bad(() => d.decide(s, { action: "wait", version: 1 }, "relay", janus), 403);
  bad(() => d.decide(s, { action: "wait", version: 0 }, "pilot", janus), 409);
  bad(
    () =>
      d.decide(s, { action: "send", packet: "B", version: 1 }, "pilot", janus),
    409,
  );
  bad(
    () =>
      d.decide(s, { action: "send", packet: "ZZ", version: 1 }, "pilot", janus),
    400,
  );
  bad(
    () =>
      d.decide(
        run(janus, drift, 2),
        { action: "wait", version: 2 },
        "pilot",
        janus,
      ),
    409,
  );
});
test("fields must belong to the action", () => {
  bad(() => shape({ action: "wait", packet: "TX" }), 400);
  bad(() => shape({ action: "resolve", outcome: "lost", packet: "TX" }), 400);
  bad(() => shape({ action: "send" }), 400);
  bad(() => version(""), 400);
  bad(() => version("1e0"), 400);
});
test("invalid manifests are refused with reasons", () => {
  const change = (f) => {
    const m = structuredClone(janus);
    f(m);
    return o.validate(m).length;
  };
  assert.equal(o.validate(janus).length, 0);
  for (const f of [
    (m) => (m.energy = 25),
    (m) => (m.energy = 1.5),
    (m) => (m.windows[1].id = "W1"),
    (m) => (m.windows[0].receiver = "Nowhere"),
    (m) => (m.packets[1].id = "TX"),
    (m) => m.sets[0].requires.push("XX"),
    (m) => (m.clocks.Bell = [5, 5]),
    (m) => (m.windows = m.windows.slice(0, 3)),
  ])
    assert.ok(change(f) > 0);
});
test("lineage follows TX through Bell to its decisions", () =>
  assert.deepEqual(d.lineage(run(janus, drift), janus, "TX"), [
    { window: "W1", from: "Kite", to: "Bell", decision: 2, receipt: 3 },
    { window: "W6", from: "Bell", to: "Ice", decision: 12, receipt: 13 },
  ]));
test("gaps name the last holder and the missed contact", () => {
  const g = d.gaps(run(janus, drift), janus)[0];
  assert.deepEqual(
    [g.packet, g.lastNode, g.route, g.missed],
    ["LOG", "Kite", null, [{ window: "W4", result: "attempted, lost" }]],
  );
});
test("saved model metrics are reproducible", () => {
  const e = JSON.parse(fs.readFileSync("data/evaluation.json")),
    rows = require("../data/archive.json").filter((r) => r.batch > 90);
  near(
    rows.reduce((a, r) => a + (o.probability(r) - r.received) ** 2, 0) /
      rows.length,
    e.methods.logit.brier,
  );
  assert.equal(
    e.methods.logit.bands.reduce((n, b) => n + b.n, 0),
    480,
  );
});
