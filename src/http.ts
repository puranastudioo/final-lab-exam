// Cross-cutting HTTP concerns: identity, request identifiers, errors, logs, metrics.
import {
  ArgumentsHost,
  BadRequestException,
  CanActivate,
  Catch,
  ExceptionFilter,
  ExecutionContext,
  HttpException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { compare, hashSync } from "bcryptjs";
import { randomBytes, randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { collectDefaultMetrics, Histogram } from "prom-client";
export const instance = process.env.INSTANCE_ID || hostname();
export const release = process.env.RELEASE_ID || "local";
const secret = process.env.JWT_SECRET || randomBytes(48).toString("hex");
if (process.env.DATABASE_URL && (process.env.JWT_SECRET || "").length < 32)
  throw new Error("Set a shared signing key");
const credentials = new Map(
  ["pilot", "relay", "scientist"].map((role) => {
    const pass = process.env[role.toUpperCase() + "_PASSWORD"];
    if (process.env.DATABASE_URL && !pass)
      throw new Error("Configure role passwords");
    return [role, hashSync(pass || role + "-local", 10)];
  }),
);
const auth = { issuer: "nereid", audience: "console" };
export async function signIn(name: string, password: string) {
  if (!(await compare(password, credentials.get(name)!)))
    throw new UnauthorizedException("Wrong role or password");
  return {
    role: name,
    token: jwt.sign({}, secret, {
      ...auth,
      subject: name,
      expiresIn: (process.env.TOKEN_TTL || "45m") as any,
    }),
  };
}
@Injectable()
export class Session implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization || "")?.[1];
    if (!token) throw new UnauthorizedException("Sign in to continue");
    try {
      req.actor = jwt.verify(token, secret, {
        ...auth,
        algorithms: ["HS256"],
      }).sub;
    } catch (e) {
      throw new UnauthorizedException(
        e instanceof jwt.TokenExpiredError
          ? "Session expired. Sign in again"
          : "Invalid session",
      );
    }
    if (req.params.id !== undefined && !/^[a-z0-9-]{1,40}$/.test(req.params.id))
      throw new BadRequestException(
        "Dive names use 1 to 40 lowercase letters, digits or hyphens",
      );
    return true;
  }
}
const names: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  413: "Too Large",
  500: "Internal Error",
  503: "Unavailable",
};
@Catch()
export class Errors implements ExceptionFilter {
  catch(e: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const code = e?.driverError?.code ?? e?.code ?? "";
    let status =
      e instanceof HttpException
        ? e.getStatus()
        : e?.status >= 400 && e?.status < 500
          ? e.status
          : 500;
    let message: unknown =
      e instanceof HttpException
        ? ((e.getResponse() as any).message ?? e.message)
        : status < 500
          ? "Malformed request"
          : "Unexpected error";
    if (code === "23505") {
      status = 409;
      message = "Another decision was accepted first";
    } else if (code === "55P03") {
      status = 503;
      message = "This dive is busy. Retry the same command";
    } else if (
      /^(ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOST|57P|08|53)/.test(code) ||
      /timeout exceeded when trying to connect|Connection terminated|not connected|Driver not Connected/i.test(
        e?.message || "",
      )
    ) {
      status = 503;
      message =
        "The authoritative database is unavailable. No decision was recorded";
    }
    if (status >= 500) {
      res.setHeader("Retry-After", "2");
      res.locals.fault = code || e?.name;
    }
    if (Array.isArray(message)) message = message.join("; ");
    res.locals.error = message;
    res
      .status(status)
      .json({
        statusCode: status,
        error: names[status] ?? "Error",
        message,
        requestId: res.getHeader("X-Request-Id"),
      });
  }
}
const latency = new Histogram({
  name: "nereid_http_seconds",
  help: "HTTP latency",
  labelNames: ["method", "route", "status"],
  buckets: [0.005, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});
collectDefaultMetrics();
export function trace(
  req: Request & { actor?: string },
  res: Response,
  next: NextFunction,
) {
  const given = req.headers["x-request-id"];
  const request =
      typeof given === "string" && /^[A-Za-z0-9-]{8,64}$/.test(given)
        ? given
        : randomUUID(),
    stop = latency.startTimer();
  res.setHeader("X-Request-Id", request);
  res.setHeader("X-Node", instance);
  res.setHeader("X-Release", release);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.locals.request = request;
  res.on("finish", () => {
    const route = req.route?.path ? String(req.route.path) : "static"; // template, never the raw path
    const seconds = stop({
      method: req.method,
      route,
      status: String(res.statusCode),
    });
    if (route === "/metrics" || route === "/health") return;
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        request,
        node: instance,
        release,
        method: req.method,
        route,
        dive: req.params?.id,
        actor: req.actor,
        status: res.statusCode,
        seconds,
        ...res.locals.outcome,
        error: res.locals.error,
        fault: res.locals.fault,
      }),
    );
  });
  next();
}
