// The dive state machine: a pure function of (state, command, actor, frozen opening data).
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { Command } from "./dto";
import {
  available,
  canonical,
  loadManifest,
  mission,
  model,
  reconstruct,
  value,
  type Manifest,
  type Model,
  type Position,
} from "./ocean";
export { Command };
export type Receipt = {
  window: string;
  packet: string;
  result: string;
  sent: number;
  version: number;
};
export type State = Position & {
  version: number;
  phase: string;
  pending: string;
  receipts: Receipt[];
};
export type Frozen = { scenario: string; manifest: Manifest; model: Model };
export const current = (scenario?: string): Frozen => ({
  scenario: scenario ?? process.env.SCENARIO ?? "mission",
  manifest: scenario ? loadManifest(scenario) : mission,
  model,
});
export function opening(m: Manifest = mission): State {
  const copies: Record<string, string[]> = {};
  for (const n of Object.keys(m.nodes))
    copies[n] = m.packets.filter((p) => p.source === n).map((p) => p.id);
  return {
    copies,
    step: 0,
    energy: m.energy,
    phase: "Ready",
    version: 0,
    pending: "",
    receipts: [],
  };
}
export function authorise(action: string, actor: string) {
  const role =
    action === "resolve"
      ? "relay"
      : action === "publish"
        ? "scientist"
        : "pilot";
  if (actor !== role)
    throw new ForbiddenException(`Only the ${role} may ${action}`);
}
export const meaning = (c: Command) =>
  canonical({
    action: c.action,
    version: c.version,
    packet: c.packet,
    outcome: c.outcome,
    scenario: c.scenario,
  });
export function decide(
  before: State,
  c: Command,
  actor: string,
  m: Manifest = mission,
): State {
  authorise(c.action, actor);
  if (c.version !== before.version)
    throw new ConflictException(
      `Stale version: you saw v${c.version}, the dive is at v${before.version}`,
    );
  const s = structuredClone(before),
    w = m.windows[s.step];
  const wrong = () =>
    new ConflictException(
      `${c.action} is not available while the dive is ${s.phase}`,
    );
  const pass = () => {
    s.step++;
    s.phase = s.step === m.windows.length ? "Review" : "Open";
  };
  s.version++;
  if (c.action === "launch") {
    if (s.phase !== "Ready") throw wrong();
    s.phase = "Open";
  } else if (c.action === "send") {
    if (s.phase !== "Open") throw wrong();
    if (!m.packets.some((p) => p.id === c.packet))
      throw new BadRequestException(`Unknown packet ${c.packet}`);
    if (!available(s, m).includes(c.packet!))
      throw new ConflictException(
        `${c.packet} cannot be sent in ${w.id}: check the sender, the receiver and the energy`,
      );
    s.energy -= w.cost; // paid on acceptance, whatever the later receipt says
    s.pending = c.packet!;
    s.phase = "InTransit";
  } else if (c.action === "wait") {
    if (s.phase !== "Open") throw wrong();
    s.receipts.push({
      window: w.id,
      packet: "",
      result: "skipped",
      sent: s.version,
      version: s.version,
    });
    pass();
  } else if (c.action === "resolve") {
    if (s.phase !== "InTransit") throw wrong();
    if (!c.outcome) throw new BadRequestException("Invalid receipt");
    if (c.outcome === "received") s.copies[w.receiver].push(s.pending);
    s.receipts.push({
      window: w.id,
      packet: s.pending,
      result: c.outcome,
      sent: before.version,
      version: s.version,
    });
    s.pending = "";
    pass();
  } else {
    if (s.phase !== "Review") throw wrong();
    s.phase = "Published";
  }
  return s;
}
// Follow a delivered packet back through receipts to its source.
export function lineage(s: State, m: Manifest, packet: string) {
  const hops = [];
  let node = "Ice";
  for (const r of [...s.receipts].reverse()) {
    const w = m.windows.find((x) => x.id === r.window)!;
    if (r.packet === packet && r.result === "received" && w.receiver === node) {
      hops.unshift({
        window: w.id,
        from: w.sender,
        to: w.receiver,
        decision: r.sent,
        receipt: r.version,
      });
      node = w.sender;
    }
  }
  return hops;
}
// For each absent packet: who holds it, can it still arrive, and which direct contacts were not used?
export function gaps(s: State, m: Manifest) {
  return m.packets
    .filter((p) => !s.copies.Ice.includes(p.id))
    .map((p) => {
      const cost = new Map(
        Object.keys(m.nodes)
          .filter((n) => s.copies[n].includes(p.id))
          .map((n) => [n, { e: 0, via: [] as string[] }]),
      );
      for (const w of m.windows.slice(
        s.step + (s.phase === "InTransit" ? 1 : 0),
      )) {
        const from = cost.get(w.sender),
          to = cost.get(w.receiver);
        if (
          from &&
          from.e + w.cost <= s.energy &&
          (!to || from.e + w.cost < to.e)
        )
          cost.set(w.receiver, {
            e: from.e + w.cost,
            via: [...from.via, w.id],
          });
      }
      const missed: { window: string; result: string }[] = [],
        held = new Set([p.source]);
      let energy = m.energy;
      for (const r of s.receipts) {
        const w = m.windows.find((x) => x.id === r.window)!;
        if (w.receiver === "Ice" && held.has(w.sender) && w.cost <= energy)
          missed.push({
            window: w.id,
            result:
              r.packet === p.id
                ? "attempted, lost"
                : r.packet
                  ? "used for " + r.packet
                  : "waited",
          });
        if (r.packet) energy -= w.cost;
        if (r.packet === p.id && r.result === "received") held.add(w.receiver);
      }
      const lastMove = [...s.receipts]
        .reverse()
        .find((r) => r.packet === p.id && r.result === "received");
      return {
        packet: p.id,
        holders: [...held],
        lastNode: lastMove
          ? m.windows.find((w) => w.id === lastMove.window)!.receiver
          : p.source,
        route: cost.get("Ice")?.via ?? null,
        missed,
      };
    });
}
export function view(s: State, f: Frozen = current()) {
  const m = f.manifest;
  return {
    ...s,
    window: m.windows[s.step] || null,
    available: s.phase === "Open" ? available(s, m) : [],
    score: value(s.copies.Ice, m),
    science: reconstruct(s.copies.Ice, m),
    gaps: gaps(s, m),
    lineage: Object.fromEntries(s.copies.Ice.map((p) => [p, lineage(s, m, p)])),
    scenario: f.scenario,
  };
}
