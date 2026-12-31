// npm run replay -- <package.json> [version]      from an exported evidence package
// npm run replay -- --db <dive> [version]         from the journal in DATABASE_URL
const { opening, view, decide } = require("../dist/dive"),
  { canonical, mission, model } = require("../dist/ocean");
async function load(args) {
  if (args[0] !== "--db") {
    const p = JSON.parse(require("node:fs").readFileSync(args[0]));
    return Array.isArray(p)
      ? { events: p, manifest: mission, model, at: args[1] }
      : { ...p, published: p.result, at: args[1] };
  }
  const { Client } = require("pg"),
    c = new Client(process.env.DATABASE_URL);
  await c.connect();
  const d = (await c.query("SELECT * FROM dive WHERE id=$1", [args[1]]))
      .rows[0],
    e = (
      await c.query("SELECT * FROM decision WHERE dive=$1 ORDER BY version", [
        args[1],
      ])
    ).rows;
  await c.end();
  if (!d) throw Error("Unopened dive " + args[1]);
  return {
    dive: d.id,
    scenario: d.scenario,
    manifest: JSON.parse(d.manifest),
    model: JSON.parse(d.model),
    published: JSON.parse(d.state),
    at: args[2],
    events: e.map((x) => ({
      ...x,
      command: JSON.parse(x.command),
      snapshot: JSON.parse(x.snapshot),
    })),
  };
}
const core = (s) =>
  canonical({
    step: s.step,
    energy: s.energy,
    copies: s.copies,
    phase: s.phase,
    version: s.version,
    pending: s.pending,
    receipts: s.receipts,
  });
async function main() {
  const p = await load(process.argv.slice(2)),
    at = Number(p.at ?? p.events.length);
  if (!Number.isInteger(at) || at < 0 || at > p.events.length)
    throw Error("Unknown version " + p.at);
  let state = opening(p.manifest),
    divergence = null;
  for (const e of p.events.slice(0, at)) {
    if (e.version !== state.version + 1) {
      divergence = {
        version: state.version + 1,
        reason: "missing or reordered entry",
      };
      break;
    }
    try {
      state = decide(state, e.command, e.actor, p.manifest);
    } catch (x) {
      divergence = { version: e.version, reason: x.message };
      break;
    }
    if (core(state) !== core(e.snapshot)) {
      divergence = {
        version: e.version,
        reason: "recomputed state differs from the recorded state",
        recomputed: { energy: state.energy, copies: state.copies },
        recorded: { energy: e.snapshot.energy, copies: e.snapshot.copies },
      };
      break;
    }
  }
  if (
    !divergence &&
    at === p.events.length &&
    p.published &&
    core(state) !== core(p.published)
  )
    divergence = {
      version: at,
      reason: "published state differs from the journal",
    };
  const v = view(state, {
    scenario: p.scenario,
    manifest: p.manifest,
    model: p.model,
  });
  console.log(
    JSON.stringify(
      {
        dive: p.dive,
        version: v.version,
        phase: v.phase,
        pending: v.pending,
        energy: v.energy,
        copies: v.copies,
        score: v.score.total,
        verdict: v.science.verdict,
        explanations: v.science.fits.map((f) => ({
          x: f.x,
          y: f.y,
          delay: f.delay,
          rms: f.rms,
        })),
        agreement: !divergence,
        divergence,
      },
      null,
      2,
    ),
  );
  if (divergence) process.exit(1);
}
main().catch((e) => {
  console.error(e.message);
  process.exit(2);
});
