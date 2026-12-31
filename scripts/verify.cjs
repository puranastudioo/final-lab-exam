// npm run verify: independent check. Shares no code with src/: plain sets, no memo, full enumeration.
const fs = require("node:fs");
function oracle(m, md) {
  const q = m.windows.map(
    (w) =>
      1 /
      (1 +
        Math.exp(
          -(
            md.w[0] +
            (md.w[1] * w.noise) / 100 +
            (md.w[2] * w.turbulence) / 100 +
            (md.w[3] * w.range) / 25
          ),
        )),
  );
  let visited = 0;
  const score = (ice) =>
    m.packets.reduce((n, p) => n + (ice.has(p.id) ? p.value : 0), 0) +
    m.sets.reduce(
      (n, s) => n + (s.requires.every((p) => ice.has(p)) ? s.bonus : 0),
      0,
    );
  function actions(i, energy, held) {
    const w = m.windows[i],
      out = [{ packet: "WAIT", cost: 0, expected: best(i + 1, energy, held) }];
    if (w.cost <= energy)
      for (const p of held[w.sender])
        if (!held[w.receiver].has(p)) {
          const got = {
            ...held,
            [w.receiver]: new Set([...held[w.receiver], p]),
          };
          out.push({
            packet: p,
            cost: w.cost,
            expected:
              q[i] * best(i + 1, energy - w.cost, got) +
              (1 - q[i]) * best(i + 1, energy - w.cost, held),
          });
        }
    const top = Math.max(...out.map((a) => a.expected));
    const pick = out
      .filter((a) => a.expected >= top - 1e-6)
      .sort((a, b) => a.cost - b.cost || (a.packet < b.packet ? -1 : 1))[0];
    return { out, pick: pick.packet, top };
  }
  function best(i, energy, held) {
    visited++;
    return i === m.windows.length
      ? score(held.Ice)
      : actions(i, energy, held).top;
  }
  const held = Object.fromEntries(
    Object.keys(m.nodes).map((n) => [
      n,
      new Set(m.packets.filter((p) => p.source === n).map((p) => p.id)),
    ]),
  );
  return { ...actions(0, m.energy, held), visited: () => visited };
}
function generate(seed, base, windows) {
  let n = (seed * 7919) % 2147483647; // spread neighbouring seeds
  const r = () => (n = (n * 48271) % 2147483647) / 2147483647,
    int = (a, b) => a + Math.floor(r() * (b - a + 1)),
    nodes = Object.keys(base.nodes);
  const m = structuredClone(base);
  m.name = "seed-" + seed;
  r();
  m.energy = int(2, 14);
  m.packets = m.packets
    .slice(0, int(3, 6))
    .map((p) => ({ ...p, value: int(0, 12) }));
  m.sets = m.sets
    .filter((s) => s.requires.every((id) => m.packets.some((p) => p.id === id)))
    .map((s) => ({ ...s, bonus: int(0, 40) }));
  m.windows = Array.from({ length: windows }, (_, i) => {
    const a = int(0, 3),
      b = (a + int(1, 3)) % 4;
    return {
      id: "S" + (i + 1),
      sender: nodes[a],
      receiver: nodes[b],
      cost: int(1, 4),
      noise: int(0, 100),
      turbulence: int(0, 100),
      range: int(1, 25),
    };
  });
  return m;
}
module.exports = { oracle, generate };
if (require.main === module) {
  const app = require("../dist/ocean"),
    { opening } = require("../dist/dive"),
    md = JSON.parse(fs.readFileSync("data/model.json"));
  const SEED = Number(process.env.SEED || 2026),
    base = JSON.parse(fs.readFileSync("data/mission.json"));
  const inputs = [
    JSON.parse(fs.readFileSync(process.argv[2] || "data/mirror.json")),
  ];
  if (inputs[0].windows.length > 5)
    throw Error("Full enumeration is limited to five windows");
  for (let k = 0; k < 60; k++)
    inputs.push(generate(SEED + k, base, 4 + (k % 2)));
  let actions = 0,
    worst = 0;
  for (const m of inputs) {
    const o = oracle(m, md),
      a = app.advise(opening(m), m, app.forecasts(m, md));
    if (a.recommended !== o.pick || a.choices.length !== o.out.length) {
      console.error(
        "DISAGREE",
        m.name,
        a.recommended,
        o.pick,
        JSON.stringify(m),
      );
      process.exit(1);
    }
    for (const x of o.out) {
      const d = Math.abs(
        a.choices.find((c) => c.packet === x.packet).expected - x.expected,
      );
      worst = Math.max(worst, d);
      actions++;
      if (d > 1e-9) {
        console.error("VALUE", m.name, x, d);
        process.exit(1);
      }
    }
    if (m === inputs[0])
      console.log(
        m.name,
        o.out.map((x) => `${x.packet}=${x.expected.toFixed(6)}`).join(" "),
        "choose",
        o.pick,
        "| tree nodes",
        o.visited(),
        "vs",
        a.explored,
        "states",
      );
  }
  console.log(
    `${inputs.length} dives, ${actions} action values agree. Seed ${SEED}. Largest difference ${worst.toExponential(2)} (limit 1e-9)`,
  );
  let big = { explored: 0 };
  for (let k = 0; k < 25; k++) {
    const m = generate(SEED + 500 + k, base, 12);
    m.energy = 24;
    m.packets = base.packets;
    m.sets = base.sets;
    const t = performance.now(),
      a = app.advise(opening(m), m, app.forecasts(m, md));
    if (a.explored > big.explored)
      big = {
        seed: m.name,
        explored: a.explored,
        ms: +(performance.now() - t).toFixed(1),
      };
  }
  console.log(
    "Largest 12-window instance",
    big,
    "peak RSS MB",
    Math.round(process.resourceUsage().maxRSS / 1024),
  );
}
