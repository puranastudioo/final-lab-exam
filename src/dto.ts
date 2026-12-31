// Transport validation only.
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Min,
} from "class-validator";
import { BadRequestException } from "@nestjs/common";
export class Login {
  @IsIn(["pilot", "relay", "scientist"]) name!: string;
  @IsString() @Length(8, 120) password!: string;
}
export class Command {
  @Matches(/^[A-Za-z0-9_-]{1,80}$/) key!: string;
  @IsInt() @Min(0) version!: number;
  @IsIn(["launch", "send", "resolve", "wait", "publish"]) action!: string;
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{1,24}$/) packet?: string;
  @IsOptional() @IsIn(["received", "lost"]) outcome?: string;
  @IsOptional() @Matches(/^[a-z0-9-]{1,40}$/) scenario?: string;
}
const owner: Record<string, string> = {
  packet: "send",
  outcome: "resolve",
  scenario: "launch",
};
export function shape(c: Command) {
  for (const k of ["packet", "outcome", "scenario"] as const) {
    if (c[k] !== undefined && owner[k] !== c.action)
      throw new BadRequestException(`${k} does not belong to ${c.action}`);
    if (c[k] === null) throw new BadRequestException(`${k} must not be null`);
  }
  if (c.action === "send" && !c.packet)
    throw new BadRequestException("send needs a packet");
  if (c.action === "resolve" && !c.outcome)
    throw new BadRequestException("resolve needs an outcome");
}
export function version(at?: unknown): number | undefined {
  if (at === undefined) return undefined;
  if (typeof at !== "string" || !/^\d{1,6}$/.test(at))
    throw new BadRequestException("Version must be a whole number");
  return Number(at);
}
