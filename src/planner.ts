// Exact finite-horizon dynamic programme.
// State = (next window, energy, packets held at EVERY node). Keeping only Ice's holdings would merge
// states with different relay copies, and therefore different futures.
import { value, type Manifest, type Position } from "./ocean";
export const TIE = 1e-6;
export type Option = {
  packet: string;
  probability: number | null;
  cost: number;
  expected: number;
  success: number;
  failure: number;
};
type Leaf = (iceMask: number) => number;
export class Planner {
  readonly ids: string[];
  readonly nodes: string[];
  private readonly n: number;
  private readonly links: { s: number; r: number; c: number }[];
  private readonly tail: number[];
  private readonly points: number[];
  private readonly ice: number;
  private readonly memo: Map<number, number>[];
  constructor(
    readonly m: Manifest,
    readonly q: number[],
  ) {
    this.ids = m.packets.map((p) => p.id).sort((a, b) => (a < b ? -1 : 1)); // ASCII, not locale
    this.nodes = Object.keys(m.nodes);
    this.n = m.windows.length;
    this.links = m.windows.map((w) => ({
      s: 6 * this.nodes.indexOf(w.sender),
      r: 6 * this.nodes.indexOf(w.receiver),
      c: w.cost,
    }));
    this.tail = Array(this.n + 1).fill(0);
    for (let i = this.n - 1; i >= 0; i--)
      this.tail[i] = this.tail[i + 1] + this.links[i].c;
    this.points = Array.from(
      { length: 1 << this.ids.length },
      (_, k) => value(this.names(k), m).total,
    );
    this.ice = 6 * this.nodes.indexOf("Ice");
    this.memo = Array.from({ length: this.n }, () => new Map());
  }
  names(mask: number) {
    return this.ids.filter((_, i) => (mask >> i) & 1);
  }
  pack(copies: Record<string, string[]>) {
    let h = 0;
    this.nodes.forEach((node, i) =>
      copies[node].forEach((p) => (h |= 1 << (6 * i + this.ids.indexOf(p)))),
    );
    return h;
  }
  private legal(step: number, e: number, h: number) {
    const l = this.links[step];
    return l.c > e ? 0 : (h >> l.s) & ~(h >> l.r) & 63;
  }
  solve(step: number, e: number, h: number): number {
    if (step === this.n) return this.points[(h >> this.ice) & 63];
    // Energy beyond the cost of all remaining windows can never be spent: an exact merge.
    if (e > this.tail[step]) e = this.tail[step];
    const key = h * 32 + e,
      known = this.memo[step].get(key);
    if (known !== undefined) return known;
    const l = this.links[step],
      q = this.q[step];
    let best = this.solve(step + 1, e, h),
      bits = this.legal(step, e, h);
    if (bits) {
      const lost = this.solve(step + 1, e - l.c, h);
      while (bits) {
        const bit = bits & -bits;
        bits ^= bit;
        const v =
          q * this.solve(step + 1, e - l.c, h | (bit << l.r)) + (1 - q) * lost;
        if (v > best) best = v;
      }
    }
    this.memo[step].set(key, best);
    return best;
  }
  options(step: number, e: number, h: number): Option[] {
    if (step >= this.n) return [];
    const l = this.links[step],
      q = this.q[step],
      wait = this.solve(step + 1, e, h),
      bits = this.legal(step, e, h);
    const all: Option[] = [
      {
        packet: "WAIT",
        probability: null,
        cost: 0,
        expected: wait,
        success: wait,
        failure: wait,
      },
    ];
    this.ids.forEach((packet, i) => {
      if (!((bits >> i) & 1)) return;
      const success = this.solve(step + 1, e - l.c, h | (1 << (l.r + i))),
        failure = this.solve(step + 1, e - l.c, h);
      all.push({
        packet,
        probability: q,
        cost: l.c,
        success,
        failure,
        expected: q * success + (1 - q) * failure,
      });
    });
    const top = Math.max(...all.map((o) => o.expected)),
      tied = (o: Option) => o.expected >= top - TIE;
    const order = (a: Option, b: Option) =>
      a.cost - b.cost || (a.packet < b.packet ? -1 : 1);
    return [
      ...all.filter(tied).sort(order),
      ...all
        .filter((o) => !tied(o))
        .sort((a, b) => b.expected - a.expected || order(a, b)),
    ];
  }
  private greedy(step: number, e: number, h: number) {
    const bits = this.legal(step, e, h);
    const worth = (id: string) =>
      this.m.packets.find((p) => p.id === id)!.value;
    return (
      this.names(bits).sort(
        (a, b) => worth(b) - worth(a) || (a < b ? -1 : 1),
      )[0] ?? "WAIT"
    );
  }
  // Expected value of a leaf measure while following a fixed policy.
  follow(
    kind: "optimal" | "baseline",
    leaf: Leaf,
    step: number,
    e: number,
    h: number,
    memo = new Map<string, number>(),
  ): number {
    if (step === this.n) return leaf((h >> this.ice) & 63);
    const key = step + "/" + e + "/" + h,
      known = memo.get(key);
    if (known !== undefined) return known;
    const act =
      kind === "optimal"
        ? this.options(step, e, h)[0].packet
        : this.greedy(step, e, h);
    const l = this.links[step],
      q = this.q[step];
    const v =
      act === "WAIT"
        ? this.follow(kind, leaf, step + 1, e, h, memo)
        : q *
            this.follow(
              kind,
              leaf,
              step + 1,
              e - l.c,
              h | (1 << (l.r + this.ids.indexOf(act))),
              memo,
            ) +
          (1 - q) * this.follow(kind, leaf, step + 1, e - l.c, h, memo);
    memo.set(key, v);
    return v;
  }
  next(step: number, e: number, h: number) {
    return step === this.n
      ? {
          terminal: true,
          action: null,
          score: this.points[(h >> this.ice) & 63],
        }
      : {
          terminal: false,
          action: this.options(step, e, h)[0].packet,
          window: this.m.windows[step].id,
        };
  }
  private after(
    step: number,
    e: number,
    h: number,
    o: Option,
    ok: boolean,
  ): [number, number, number] {
    const l = this.links[step];
    return [
      step + 1,
      e - o.cost,
      ok && o.packet !== "WAIT"
        ? h | (1 << (l.r + this.ids.indexOf(o.packet)))
        : h,
    ];
  }
  tree(step: number, e: number, h: number, depth: number): any {
    if (step === this.n)
      return { terminal: true, score: this.points[(h >> this.ice) & 63] };
    if (!depth)
      return {
        ...this.next(step, e, h),
        expected: this.solve(step, e, h),
        energy: e,
      };
    return {
      window: this.m.windows[step].id,
      energy: e,
      atIce: this.names((h >> this.ice) & 63),
      options: this.options(step, e, h).map((o) => ({
        ...o,
        received: this.tree(...this.after(step, e, h, o, true), depth - 1),
        ...(o.packet === "WAIT"
          ? {}
          : {
              lost: this.tree(...this.after(step, e, h, o, false), depth - 1),
            }),
      })),
    };
  }
  traceChance(step: number, e: number, h: number) {
    const set = this.m.sets.find((s) => s.id === "Trace");
    if (!set) return null;
    return this.follow(
      "optimal",
      (k) => (set.requires.every((p) => this.names(k).includes(p)) ? 1 : 0),
      step,
      e,
      h,
    );
  }
  advise(s: Position) {
    const t = performance.now(),
      h = this.pack(s.copies);
    const choices = this.options(s.step, s.energy, h).map((o) => ({
      ...o,
      follow: {
        received: this.next(...this.after(s.step, s.energy, h, o, true)),
        ...(o.packet === "WAIT"
          ? {}
          : { lost: this.next(...this.after(s.step, s.energy, h, o, false)) }),
      },
    }));
    const expected = this.solve(s.step, s.energy, h);
    const baseline = this.follow(
      "baseline",
      (k) => this.points[k],
      s.step,
      s.energy,
      h,
    );
    return {
      recommended: choices[0]?.packet ?? null,
      choices,
      expected,
      margin:
        choices.length > 1 ? choices[0].expected - choices[1].expected : null,
      baseline: {
        action: s.step < this.n ? this.greedy(s.step, s.energy, h) : null,
        expected: baseline,
      },
      advantage: expected - baseline,
      trace: this.traceChance(s.step, s.energy, h),
      explored: this.memo.reduce((n, k) => n + k.size, 0),
      ms: performance.now() - t,
      heapMb: process.memoryUsage().heapUsed / 1048576,
      final: s.step === this.n ? this.points[(h >> this.ice) & 63] : null,
      tree: this.tree(s.step, s.energy, h, 2),
    };
  }
  // Every state the official policy can reach: where would the other plan act differently?
  compare(other: Planner, s: Position) {
    let layer = new Map<string, [number, number]>([
      ["", [s.energy, this.pack(s.copies)]],
    ]);
    const reach = [];
    let first = null;
    for (let i = s.step; i < this.n; i++) {
      const id = this.m.windows[i].id,
        j = other.m.windows.findIndex((w) => w.id === id),
        next = new Map<string, [number, number]>();
      let changed = 0;
      for (const [e, h] of layer.values()) {
        const o = this.options(i, e, h)[0];
        const alt = j < 0 ? "REMOVED" : other.options(j, e, h)[0].packet;
        if (alt !== o.packet && j >= 0) {
          changed++;
          first ??= {
            window: id,
            energy: e,
            holdings: Object.fromEntries(
              this.nodes.map((n, k) => [n, this.names((h >> (6 * k)) & 63)]),
            ),
            official: o.packet,
            preview: alt,
            margin:
              o.expected - (this.options(i, e, h)[1]?.expected ?? o.expected),
          };
        }
        for (const ok of o.packet === "WAIT" ? [false] : [true, false]) {
          const [, e2, h2] = this.after(i, e, h, o, ok);
          next.set(e2 + "/" + h2, [e2, h2]);
        }
      }
      reach.push({
        window: id,
        states: layer.size,
        changed: j < 0 ? null : changed,
      });
      layer = next;
    }
    return { reach, first };
  }
}
