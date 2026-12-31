// Scientific decisions only: no HTTP, no database.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Planner } from "./planner";
export type Link = {
  id: string;
  sender: string;
  receiver: string;
  cost: number;
  noise: number;
  turbulence: number;
  range: number;
};
export type Packet = {
  id: string;
  source: string;
  value: number;
  peaks?: number[];
};
export type Manifest = {
  name: string;
  energy: number;
  speed: number;
  clocks: Record<string, number[]>;
  nodes: Record<string, number[]>;
  grid: number[];
  delays: number[];
  tolerance: number;
  packets: Packet[];
  windows: Link[];
  sets: { id: string; requires: string[]; bonus: number }[];
};
export type Model = {
  version: string;
  w: number[];
  constant: number;
  features: { name: "noise" | "turbulence" | "range"; divide: number }[];
  [k: string]: unknown;
};
export type Position = {
  step: number;
  energy: number;
  copies: Record<string, string[]>;
};
const file = (id: string) =>
  JSON.parse(readFileSync("data/" + id + ".json", "utf8"));
export const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? "[" + v.map(canonical).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.entries(v)
          .filter((e) => e[1] !== undefined)
          .sort((a, b) => (a[0] < b[0] ? -1 : 1))
          .map(([k, x]) => JSON.stringify(k) + ":" + canonical(x))
          .join(",") +
        "}"
      : JSON.stringify(v);
export const revision = (v: unknown) =>
  createHash("sha256").update(canonical(v)).digest("hex").slice(0, 12);

export function validate(m: any): string[] {
  const bad: string[] = [];
  const check = (ok: unknown, msg: string) => {
    if (!ok) bad.push(msg);
  };
  const num = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v);
  const unique = (a: unknown[]) => new Set(a).size === a.length;
  const name = (v: unknown) =>
    typeof v === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(v);
  if (!m || typeof m !== "object") return ["manifest must be an object"];
  for (const k of ["packets", "windows", "sets", "grid", "delays"])
    if (!Array.isArray(m[k])) return [k + " must be a list"];
  if (!m.nodes || !m.clocks) return ["nodes and clocks are required"];
  const nodes = Object.keys(m.nodes),
    ids = m.packets.map((p: any) => p?.id);
  check(
    nodes.length === 4 && nodes.includes("Ice"),
    "exactly four nodes including Ice are required",
  );
  for (const n of nodes)
    check(
      name(n) &&
        Array.isArray(m.nodes[n]) &&
        m.nodes[n].length === 2 &&
        m.nodes[n].every(num),
      `node ${n} needs x and y`,
    );
  check(
    Number.isInteger(m.energy) && m.energy >= 0 && m.energy <= 24,
    "energy must be an integer from 0 to 24",
  );
  check(num(m.speed) && m.speed > 0, "speed must be positive");
  check(num(m.tolerance) && m.tolerance >= 0, "tolerance must not be negative");
  check(
    m.grid.length && m.grid.every(num) && unique(m.grid),
    "grid needs distinct numbers",
  );
  check(
    m.delays.length &&
      unique(m.delays) &&
      m.delays.every((d: unknown) => num(d) && d >= 0),
    "delays must be distinct and non-negative",
  );
  check(ids.length >= 1 && ids.length <= 6, "one to six packets are required");
  check(unique(ids), "packet identifiers must be unique");
  for (const p of m.packets) {
    check(
      name(p?.id) && p.id !== "WAIT",
      `packet identifier ${p?.id} is invalid`,
    );
    check(
      nodes.includes(p?.source),
      `packet ${p?.id} has unknown source ${p?.source}`,
    );
    check(
      num(p?.value) && p.value >= 0,
      `packet ${p?.id} needs a non-negative value`,
    );
    if (p?.peaks !== undefined) {
      const ok = Array.isArray(p.peaks) && p.peaks.every(num);
      check(
        ok && p.peaks.every((t: number, i: number) => !i || t > p.peaks[i - 1]),
        `peaks of ${p.id} must ascend`,
      );
      const c = m.clocks[p.source];
      check(
        Array.isArray(c) && c.length === 2 && c.every(num) && c[1] > c[0],
        `clock anchors for ${p.source} must be two ascending numbers`,
      );
    } else
      check(
        !["TX", "B", "M"].includes(p?.id),
        `recording ${p?.id} needs peaks`,
      );
    if (p?.id === "TX")
      check(p.peaks?.length === 3, "TX needs exactly three emissions");
  }
  for (const n of Object.keys(m.clocks))
    check(nodes.includes(n), `clock names unknown node ${n}`);
  check(
    m.windows.length >= 4 && m.windows.length <= 12,
    "four to twelve windows are required",
  );
  check(
    unique(m.windows.map((w: any) => w?.id)),
    "window identifiers must be unique",
  );
  for (const w of m.windows) {
    check(name(w?.id), `window identifier ${w?.id} is invalid`);
    check(
      nodes.includes(w?.sender) &&
        nodes.includes(w?.receiver) &&
        w.sender !== w.receiver,
      `window ${w?.id} has invalid nodes`,
    );
    check(
      Number.isInteger(w?.cost) && w.cost >= 0,
      `window ${w?.id} needs an integer cost`,
    );
    for (const k of ["noise", "turbulence"])
      check(
        num(w?.[k]) && w[k] >= 0 && w[k] <= 100,
        `window ${w?.id} ${k} must be 0 to 100`,
      );
    check(num(w?.range) && w.range >= 0, `window ${w?.id} range is invalid`);
  }
  check(
    unique(m.sets.map((s: any) => s?.id)),
    "collection identifiers must be unique",
  );
  for (const s of m.sets) {
    check(
      Array.isArray(s?.requires) &&
        s.requires.length &&
        unique(s.requires) &&
        s.requires.every((p: string) => ids.includes(p)),
      `collection ${s?.id} has invalid members`,
    );
    check(
      num(s?.bonus) && s.bonus >= 0,
      `collection ${s?.id} needs a non-negative bonus`,
    );
  }
  return bad;
}
export const defaultScenario = process.env.SCENARIO || "mission";
export function loadManifest(id = defaultScenario): Manifest {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error("Invalid scenario name");
  let m: Manifest;
  try {
    m = file(id);
  } catch {
    throw new Error("Unknown or unreadable scenario " + id);
  }
  const bad = validate(m);
  if (bad.length) throw new Error("Invalid manifest: " + bad.join("; "));
  return m;
}
export const mission: Manifest = loadManifest();
export const model: Model = file("model");

// The transform lives in model.json beside the weights, so training and serving cannot drift apart.
export function probability(
  s: Pick<Link, "noise" | "range" | "turbulence">,
  md: Model = model,
) {
  const z = md.features.reduce(
    (a, f, i) => a + md.w[i + 1] * (s[f.name] / f.divide),
    md.w[0],
  );
  return 1 / (1 + Math.exp(-z));
}
export const forecasts = (m: Manifest, md: Model) =>
  m.windows.map((w) => probability(w, md));
export function value(ids: string[], m: Manifest = mission) {
  const base = m.packets
    .filter((p) => ids.includes(p.id))
    .reduce((n, p) => n + p.value, 0);
  const bonuses = m.sets.map((s) => {
    const missing = s.requires.filter((id) => !ids.includes(id));
    return {
      id: s.id,
      bonus: s.bonus,
      points: missing.length ? 0 : s.bonus,
      missing,
    };
  });
  return {
    base,
    bonuses,
    total: base + bonuses.reduce((v, b) => v + b.points, 0),
  };
}
export function available(s: Position, m: Manifest = mission) {
  const w = m.windows[s.step];
  if (!w || w.cost > s.energy) return [];
  return s.copies[w.sender].filter((p) => !s.copies[w.receiver].includes(p));
}
const planners = new Map<string, Planner>();
export function planner(m: Manifest, q: number[]) {
  const key = revision([m, q]);
  let p = planners.get(key);
  if (!p) {
    p = new Planner(m, q);
    if (planners.size >= 6) planners.delete(planners.keys().next().value!);
  } else planners.delete(key);
  planners.set(key, p);
  return p;
}
export function advise(
  s: Position,
  m: Manifest = mission,
  q: number[] = forecasts(m, model),
) {
  return planner(m, q).advise(s);
}
export function calibrate(node: string, t: number, m: Manifest = mission) {
  const [a, b] = m.clocks[node];
  return (20000 * (t - a)) / (b - a); // full precision: rounding is for display only
}
const EPS = 1e-9;
export function arrival(
  m: Manifest,
  emitted: number,
  x: number,
  y: number,
  delay: number,
  at: number[],
) {
  const k = m.nodes[m.packets.find((p) => p.id === "TX")!.source];
  return (
    emitted +
    delay +
    (1000 *
      (Math.hypot(x - k[0], y - k[1]) + Math.hypot(x - at[0], y - at[1]))) /
      m.speed
  );
}
type Match = {
  index: number;
  raw: number;
  observed: number;
  target: number;
  residual: number;
};
type Rec = {
  id: string;
  node: string;
  sse: number;
  worst: number;
  matches: Match[];
};
export function reconstruct(ids: string[], m: Manifest = mission) {
  const readings = m.packets
    .filter((p) => p.peaks && ids.includes(p.id))
    .map((p) => ({
      id: p.id,
      node: p.source,
      raw: p.peaks!,
      times: p.peaks!.map((t) => calibrate(p.source, t, m)),
    }));
  const missing = ["TX", "B", "M"].filter(
    (id) => !readings.some((r) => r.id === id),
  );
  const fits: {
    x: number;
    y: number;
    delay: number;
    rms: number;
    records: Rec[];
  }[] = [];
  let rejected: ((typeof fits)[0] & { worst: number }) | null = null;
  if (!missing.length) {
    const tx = readings.find((r) => r.id === "TX")!;
    const receivers = ["B", "M"].map((id) =>
      readings.find((r) => r.id === id)!,
    );
    for (const x of m.grid)
      for (const y of m.grid)
        for (const delay of m.delays) {
          let ok = true;
          const records: Rec[] = [];
          for (const r of receivers) {
            const target = tx.times.map((t) =>
              arrival(m, t, x, y, delay, m.nodes[r.node]),
            );
            let best: Rec | null = null,
              near: Rec | null = null;
            const n = r.times.length;
            for (let i = 0; i < n; i++)
              for (let j = i + 1; j < n; j++)
                for (let k = j + 1; k < n; k++) {
                  const matches = [i, j, k].map((index, e) => ({
                    index,
                    raw: r.raw[index],
                    observed: r.times[index],
                    target: target[e],
                    residual: r.times[index] - target[e],
                  }));
                  const worst = Math.max(
                    ...matches.map((v) => Math.abs(v.residual)),
                  );
                  const rec = {
                    id: r.id,
                    node: r.node,
                    sse: matches.reduce((a, v) => a + v.residual ** 2, 0),
                    worst,
                    matches,
                  };
                  // Loops run in index order, so a strict comparison keeps the earliest indices on ties.
                  if (
                    worst <= m.tolerance + EPS &&
                    (!best || rec.sse < best.sse - EPS)
                  )
                    best = rec;
                  if (!near || worst < near.worst - EPS) near = rec;
                }
            if (!best) ok = false;
            const keep = best ?? near;
            if (keep) records.push(keep);
          }
          if (records.length < 2) continue;
          const rms = Math.sqrt((records[0].sse + records[1].sse) / 6),
            fit = { x, y, delay, rms, records };
          if (ok) fits.push(fit);
          else {
            const worst = Math.max(...records.map((r) => r.worst));
            if (!rejected || worst < rejected.worst - EPS)
              rejected = { ...fit, worst };
          }
        }
  }
  fits.sort(
    (a, b) =>
      (Math.abs(a.rms - b.rms) > EPS ? a.rms - b.rms : 0) ||
      a.delay - b.delay ||
      a.x - b.x ||
      a.y - b.y,
  );
  const zero = fits.some((f) => f.delay === 0),
    held = fits.some((f) => f.delay > 0);
  const verdict = missing.length
    ? "Insufficient"
    : !fits.length
      ? "Unresolved"
      : zero && held
        ? "Ambiguous"
        : zero
          ? "Reflection"
          : "Delayed";
  const span = (k: "x" | "y" | "delay") => [
    Math.min(...fits.map((f) => f[k])),
    Math.max(...fits.map((f) => f[k])),
  ];
  const uncertainty = fits.length
    ? {
        x: span("x"),
        y: span("y"),
        delay: span("delay"),
        note: "Range over every admissible grid candidate. The true point may lie between grid lines.",
      }
    : null;
  return {
    readings,
    missing,
    fits,
    verdict,
    uncertainty,
    rejected,
    proposal: propose(fits, m, readings),
  };
}
function propose(
  fits: { x: number; y: number; delay: number }[],
  m: Manifest,
  readings: { id: string; times: number[] }[],
) {
  if (fits.length < 2) return null;
  const a = fits[0],
    b = fits.find((f) => (f.delay === 0) !== (a.delay === 0)) ?? fits[1];
  const t0 = readings.find((r) => r.id === "TX")!.times;
  let best: any = null;
  for (const x of m.grid)
    for (const y of m.grid) {
      if (Object.values(m.nodes).some((n) => n[0] === x && n[1] === y))
        continue;
      const first = t0.map((t) => arrival(m, t, a.x, a.y, a.delay, [x, y]));
      const second = t0.map((t) => arrival(m, t, b.x, b.y, b.delay, [x, y]));
      const gap = Math.abs(first[0] - second[0]);
      // Separation from the nearest wrong pulse, so one train cannot be mistaken for the other.
      const clear = Math.min(
        ...first.flatMap((p) => second.map((s) => Math.abs(p - s))),
      );
      if (!best || clear > best.clear + EPS)
        best = { x, y, first, second, gap, clear };
    }
  return (
    best && {
      ...best,
      a: { x: a.x, y: a.y, delay: a.delay },
      b: { x: b.x, y: b.y, delay: b.delay },
      decisive: best.clear > 2 * m.tolerance,
      status: "prediction, not evidence",
    }
  );
}
