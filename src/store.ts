// Persistence. One transaction holds the command, new state, journal entry and stored response.
// Lock scope and order: (1) advisory lock on the dive name, which also covers a dive with no row yet,
// (2) the dive row, (3) journal insert. One dive per transaction, so unrelated dives never wait.
import {
  ConflictException,
  BadRequestException,
  Injectable,
} from "@nestjs/common";
import {
  Column,
  DataSource,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from "typeorm";
import { createClient } from "redis";
import { Counter } from "prom-client";
import { Command } from "./dto";
import {
  authorise,
  current,
  decide,
  meaning,
  opening,
  view,
  type Frozen,
  type State,
} from "./dive";
import { revision, type Manifest, type Model } from "./ocean";
import { Baseline1700000000000, FrozenDives1700000000001 } from "./migrations";
@Entity()
export class Dive {
  @PrimaryColumn() id!: string;
  @Column("simple-json") state!: State;
  @Column({ default: 0 }) version!: number;
  @Column({ default: "mission" }) scenario!: string;
  @Column("simple-json", { nullable: true }) manifest!: Manifest;
  @Column("simple-json", { nullable: true }) model!: Model;
  @Column({ default: "" }) opened!: string;
}
@Entity()
@Index(["dive", "version"], { unique: true })
@Index(["dive", "key"], { unique: true })
export class Decision {
  @PrimaryGeneratedColumn() seq!: number;
  @Column() dive!: string;
  @Column() version!: number;
  @Column() actor!: string;
  @Column() key!: string;
  @Column("simple-json") command!: Command;
  @Column("simple-json") snapshot!: State;
  @Column() at!: string;
  @Column({ default: "" }) manifestRevision!: string;
  @Column({ default: "" }) modelRevision!: string;
  @Column({ default: "" }) request!: string;
  @Column("simple-json", { nullable: true, select: false }) response!: unknown;
}
const url = process.env.DATABASE_URL;
const common = {
  entities: [Dive, Decision],
  synchronize: !url,
  migrations: [Baseline1700000000000, FrozenDives1700000000001],
};
export const db = new DataSource(
  url
    ? {
        type: "postgres",
        url,
        ...common,
        extra: { max: 12, connectionTimeoutMillis: 2500 },
      }
    : {
        type: "sqljs",
        location: process.env.DB_FILE || "nereid.sqlite",
        autoSave: true,
        ...common,
      },
);
const hits = new Counter({
  name: "nereid_cache_reads_total",
  help: "Versioned view reads",
  labelNames: ["result"],
});
const commits = new Counter({
  name: "nereid_decisions_total",
  help: "Newly accepted decisions, replays excluded",
  labelNames: ["action"],
});
const replays = new Counter({
  name: "nereid_command_replays_total",
  help: "Repeated commands answered from the journal",
});
const cache = process.env.REDIS_URL
  ? createClient({
      url: process.env.REDIS_URL,
      disableOfflineQueue: true,
      socket: {
        connectTimeout: 1000,
        reconnectStrategy: (n) => Math.min(200 * n, 3000),
      },
    })
  : null;
cache?.on("error", () => {});
const quick = <T>(p: Promise<T>) =>
  Promise.race([
    p.catch(() => null),
    new Promise<null>((r) => setTimeout(r, 150, null)),
  ]);
export async function init() {
  await db.initialize();
  if (cache) void cache.connect().catch(() => {});
}
export const cacheReady = () => (cache ? cache.isReady : null);
export type Read = { state: ReturnType<typeof view>; frozen: Frozen };
@Injectable()
export class Ledger {
  private tail: Promise<unknown> = Promise.resolve();
  events(id: string) {
    return db
      .getRepository(Decision)
      .find({ where: { dive: id }, order: { version: "ASC" } });
  }
  async frozen(
    id: string,
    scenario?: string,
  ): Promise<Frozen & { opened: string }> {
    const d = await db.getRepository(Dive).findOneBy({ id });
    if (d)
      return {
        scenario: d.scenario,
        manifest: d.manifest,
        model: d.model,
        opened: d.opened,
      };
    try {
      return { ...current(scenario), opened: "" };
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }
  // PostgreSQL always supplies the version number. Redis only ever holds immutable (dive, version)
  // views, so no invalidation is needed and a cached entry can never be a stale "live" answer.
  async read(id: string, cut?: number, scenario?: string) {
    const row = await db
      .getRepository(Dive)
      .findOne({
        select: { id: true, version: true, opened: true },
        where: { id },
      });
    const version = cut ?? row?.version ?? 0;
    if (version > (row?.version ?? 0))
      throw new BadRequestException(
        `Unknown version ${version}: the latest is ${row?.version ?? 0}`,
      );
    if (!row)
      return {
        ...view(
          opening((await this.frozen(id, scenario)).manifest),
          await this.frozen(id, scenario),
        ),
        opened: false,
      };
    const k = `nereid:view:1:${id}:${row.opened}:${version}`;
    const cached = cache?.isReady ? await quick(cache.get(k)) : null;
    if (cached) {
      hits.inc({ result: "hit" });
      return JSON.parse(cached as string);
    }
    hits.inc({ result: cache?.isReady ? "miss" : "bypass" });
    const f = await this.frozen(id);
    const state = version
      ? (
          await db
            .getRepository(Decision)
            .findOneByOrFail({ dive: id, version })
        ).snapshot
      : opening(f.manifest);
    const data = { ...view(state, f), opened: true };
    if (cache?.isReady)
      void quick(cache.set(k, JSON.stringify(data), { EX: 300 }));
    return data;
  }
  async apply(id: string, c: Command, actor: string, request = "") {
    authorise(c.action, actor);
    let fresh = true;
    const run = () =>
      db.transaction(async (tx) => {
        if (url) {
          await tx.query("SET LOCAL lock_timeout = '3s'");
          await tx.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            [id],
          );
        }
        const journal = tx.getRepository(Decision);
        const prev = await journal.findOne({
          where: { dive: id, key: c.key },
          select: {
            seq: true,
            actor: true,
            command: true as any,
            response: true as any,
            snapshot: true as any,
          },
        });
        if (prev) {
          if (prev.actor !== actor || meaning(prev.command) !== meaning(c))
            throw new ConflictException(
              "This command key was already used for a different command",
            );
          fresh = false;
          return prev.response ?? view(prev.snapshot, await this.frozen(id));
        }
        const repo = tx.getRepository(Dive);
        let dive = await repo.findOne({
          where: { id },
          ...(url ? { lock: { mode: "pessimistic_write" as const } } : {}),
        });
        if (!dive) {
          let f: Frozen;
          try {
            f = current(c.scenario);
          } catch (e) {
            throw new BadRequestException((e as Error).message);
          }
          dive = repo.create({
            id,
            state: opening(f.manifest),
            version: 0,
            ...f,
            opened: new Date().toISOString(),
          });
        }
        const f = {
          scenario: dive.scenario,
          manifest: dive.manifest,
          model: dive.model,
        };
        const state = decide(dive.state, c, actor, dive.manifest);
        dive.state = state;
        dive.version = state.version;
        const response = { ...view(state, f), opened: true };
        await repo.save(dive);
        await journal.insert({
          dive: id,
          version: state.version,
          key: c.key,
          actor,
          command: { ...c },
          snapshot: state,
          at: new Date().toISOString(),
          manifestRevision: revision(f.manifest),
          modelRevision: revision(f.model),
          request,
          response: response as any,
        });
        return response;
      });
    const op = url ? run() : this.tail.then(run);
    if (!url) this.tail = op.catch(() => {});
    const state: any = await op;
    if (fresh) commits.inc({ action: c.action });
    else replays.inc();
    return { state, fresh };
  }
}
