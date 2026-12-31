import "reflect-metadata";
import { existsSync, readFileSync } from "node:fs";
import { NestFactory } from "@nestjs/core";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Module,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { static as files, type Request, type Response } from "express";
import { register } from "prom-client";
import { cacheReady, db, init, Ledger } from "./store";
import { Command, Login, shape, version } from "./dto";
import { current } from "./dive";
import {
  forecasts,
  model,
  planner,
  reconstruct,
  revision,
  validate,
  type Manifest,
} from "./ocean";
import { Errors, instance, release, Session, signIn, trace } from "./http";
@Controller()
class Public {
  @Get("health") async health() {
    await db.query("SELECT 1");
    return { ok: true, node: instance, release, cache: cacheReady() };
  }
  @Get("metrics")
  @Header("Content-Type", "text/plain; version=0.0.4")
  metrics() {
    return register.metrics();
  }
  @Post("login") login(@Body() input: Login) {
    return signIn(input.name, input.password);
  }
}
const describe = (f: {
  manifest: Manifest;
  model: typeof model;
  scenario: string;
}) => ({
  ...f.manifest,
  scenario: f.scenario,
  model: f.model,
  manifestRevision: revision(f.manifest),
  modelRevision: revision(f.model),
  release,
  windows: f.manifest.windows.map((w, i) => ({
    ...w,
    p: forecasts(f.manifest, f.model)[i],
  })),
});
@Controller("api")
@UseGuards(Session)
class ConsoleApi {
  constructor(private readonly ledger: Ledger) {}
  @Get("mission") manifest(@Query("scenario") scenario?: string) {
    try {
      return describe(current(scenario));
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }
  @Post("manifest/check") check(@Body() m: Record<string, unknown>) {
    const problems = validate(m);
    return { valid: !problems.length, problems };
  }
  @Get("model") model() {
    return {
      model,
      revision: revision(model),
      evaluation: existsSync("data/evaluation.json")
        ? JSON.parse(readFileSync("data/evaluation.json", "utf8"))
        : null,
    };
  }
  @Get("dive/:id/manifest") async frozen(
    @Param("id") id: string,
    @Query("scenario") scenario?: string,
  ) {
    return describe(await this.ledger.frozen(id, scenario));
  }
  @Get("dive/:id/advice") async advice(
    @Param("id") id: string,
    @Query() raw: Record<string, string>,
  ) {
    const { at, scenario, set, remove, bonus, forecast, ...rest } = raw;
    if (Object.keys(rest).length)
      throw new BadRequestException("Unknown option " + Object.keys(rest)[0]);
    const [state, f] = [
      await this.ledger.read(id, version(at), scenario),
      await this.ledger.frozen(id, scenario),
    ];
    const q = forecasts(f.manifest, f.model),
      plan = planner(f.manifest, q);
    const transit = state.phase === "InTransit";
    const w = f.manifest.windows[state.step];
    const official: any = transit
      ? { choices: [], recommended: null }
      : plan.advise(state);
    if (transit) {
      const after = (ok: boolean) => ({
        step: state.step + 1,
        energy: state.energy,
        copies: ok
          ? {
              ...state.copies,
              [w.receiver]: [...state.copies[w.receiver], state.pending],
            }
          : state.copies,
      });
      const brief = (ok: boolean) => {
        const a = plan.advise(after(ok));
        return { expected: a.expected, action: a.recommended, final: a.final };
      };
      official.pending = {
        packet: state.pending,
        window: w.id,
        probability: q[state.step],
        received: brief(true),
        lost: brief(false),
      };
    }
    const base = {
      ...official,
      source: { dive: id, version: state.version, scenario: f.scenario },
      model: { version: f.model.version, revision: revision(f.model) },
      forecast: q,
    };
    if (!(set || remove || bonus || forecast)) return base;
    // Isolated what-if: everything below works on copies and is never written anywhere.
    const m: Manifest = structuredClone(f.manifest);
    let p = [...q];
    const at0 = state.step + (transit ? 1 : 0);
    const find = (wid: string) => {
      const i = m.windows.findIndex((x) => x.id === wid);
      if (i < at0)
        throw new BadRequestException(`${wid} is not a remaining contact`);
      return i;
    };
    if (forecast) {
      if (forecast !== "constant")
        throw new BadRequestException("forecast must be constant");
      p = p.map(() => f.model.constant);
    }
    for (const part of set ? String(set).split(",") : []) {
      const [wid, v] = part.split(":"),
        n = Number(v);
      if (!v || !(n >= 0 && n <= 1))
        throw new BadRequestException(
          "Use set=WINDOW:probability with a value from 0 to 1",
        );
      p[find(wid)] = n;
    }
    if (bonus) {
      const [sid, v] = String(bonus).split(":"),
        target = m.sets.find((s) => s.id === sid);
      if (!target || !v || !(Number(v) >= 0))
        throw new BadRequestException("Use bonus=COLLECTION:points");
      target.bonus = Number(v);
    }
    if (remove) {
      const i = find(String(remove));
      m.windows.splice(i, 1);
      p.splice(i, 1);
    }
    if (transit)
      throw new BadRequestException(
        "Resolve the receipt or choose an earlier version before running a preview",
      );
    const other = planner(m, p),
      alt = other.advise(state);
    // Cost of acting on the official recommendation if the preview were the truth.
    const same = alt.choices.find((c) => c.packet === official.recommended);
    return {
      ...base,
      preview: {
        ...alt,
        forecast: p,
        changed: alt.recommended !== official.recommended,
        consequence: same ? alt.expected - same.expected : null,
        shift: alt.expected - official.expected,
        traceShift: alt.trace === null ? null : alt.trace - official.trace,
        ...plan.compare(other, state),
      },
    };
  }
  @Get("dive/:id/analysis") async analysis(
    @Param("id") id: string,
    @Query("at") at?: string,
    @Query("omit") omit?: string,
    @Query("scenario") scenario?: string,
  ) {
    const [s, f] = [
      await this.ledger.read(id, version(at), scenario),
      await this.ledger.frozen(id, scenario),
    ];
    return {
      ...reconstruct(
        s.copies.Ice.filter((p: string) => p !== omit),
        f.manifest,
      ),
      source: { dive: id, version: s.version },
      preview: !!omit,
    };
  }
  @Get("dive/:id") state(
    @Param("id") id: string,
    @Query("at") at?: string,
    @Query("scenario") scenario?: string,
  ) {
    return this.ledger.read(id, version(at), scenario);
  }
  @Get("dive/:id/events") events(@Param("id") id: string) {
    return this.ledger.events(id);
  }
  @Get("dive/:id/export") async export(
    @Param("id") id: string,
    @Query("at") at?: string,
  ) {
    const state = await this.ledger.read(id, version(at)),
      f = await this.ledger.frozen(id);
    return {
      format: "nereid-evidence-1",
      dive: id,
      version: state.version,
      release,
      scenario: f.scenario,
      manifestRevision: revision(f.manifest),
      modelRevision: revision(f.model),
      manifest: f.manifest,
      model: f.model,
      events: (await this.ledger.events(id)).filter(
        (e) => e.version <= state.version,
      ),
      result: state,
    };
  }
  @Post("dive/:id") async command(
    @Param("id") id: string,
    @Body() c: Command,
    @Req() req: Request & { actor: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    shape(c);
    const { state, fresh } = await this.ledger.apply(
      id,
      c,
      req.actor,
      res.locals.request,
    );
    res.setHeader("X-Replayed", String(!fresh));
    res.locals.outcome = {
      action: c.action,
      key: c.key,
      version: state.version,
      accepted: fresh ? "new" : "replayed",
    };
    return state;
  }
}
@Module({ controllers: [Public, ConsoleApi], providers: [Session, Ledger] })
class App {}
async function main() {
  await init();
  const app = await NestFactory.create(App, { logger: ["error", "warn"] });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalFilters(new Errors());
  app.use(trace);
  app.use(files("public"));
  app.enableShutdownHooks();
  await app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
  );
}
void main();
