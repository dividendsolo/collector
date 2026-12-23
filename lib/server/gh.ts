import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { type RefusalLimit, refusalKind } from "../github-limit";
import { agentStackDirOf, type Config, config, enabled } from "./config";
import { expandHome } from "./paths";
import { run, runText } from "./run";

export const GH_CALLER = "collector";

export const GITHUB_OFF_MESSAGE = "GitHub is off: the install's answer to the GitHub question was no";

const DEFAULT_TIMEOUT_S = 20;
const DEFAULT_ATTEMPTS = 2;

export type GhFailureKind = "off" | "rate-limited" | "error";

export interface GhOk<T> {
  ok: true;
  kind: "ok";
  data: T;
  error: null;
}

export interface GhFail {
  ok: false;
  kind: GhFailureKind;
  data: null;
  error: string;
  limit?: RefusalLimit;
  output?: string;
}

export type GhResult<T> = GhOk<T> | GhFail;

export interface GhOptions {
  timeout?: number;
  attempts?: number;
  input?: string;
  env?: NodeJS.ProcessEnv;
}

export interface GhApiOptions extends GhOptions {
  method?: "GET" | "POST";
  fields?: Record<string, string | number>;
  headers?: Record<string, string>;
}

export interface GhGraphqlOptions extends GhOptions {
  vars?: Record<string, string>;
}

export interface GhCliOptions extends GhOptions {
  json?: boolean;
}

export const githubOff = (cfg: Config = config()): boolean => !enabled(cfg, "github");

export const shimDir = (base: NodeJS.ProcessEnv = process.env, cfg: Config = config()): string => {
  if (base.COLLECTOR_GH_BIN) return base.COLLECTOR_GH_BIN;
  const dir = agentStackDirOf(cfg);
  return dir ? path.join(expandHome(dir), "vps", "bin") : "";
};

export function commandEnv(cmd: string, base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const dir = shimDir(base);
  if (!dir || path.basename(cmd) !== "gh" || !base.PATH || !fs.existsSync(path.join(dir, "gh"))) return base;
  const rest = base.PATH.split(path.delimiter).filter((d) => d && d !== dir);
  return { ...base, PATH: [dir, ...rest].join(path.delimiter), GH_CALLER };
}

export const isRateLimited = (error: string | null | undefined) => /rate limit|RATE_LIMITED/i.test(error ?? "");

function limitOf(text: string): RefusalLimit {
  const remaining = /x-ratelimit-remaining:\s*0\b/i.test(text) ? 0 : null;
  return refusalKind(text, remaining);
}

function classify(error: string, output = ""): GhFail {
  if (error === GITHUB_OFF_MESSAGE) return { ok: false, kind: "off", data: null, error };
  const text = `${error}\n${output}`;
  if (isRateLimited(text)) return { ok: false, kind: "rate-limited", data: null, error, limit: limitOf(text), output };
  return { ok: false, kind: "error", data: null, error, output };
}

const off = (): GhFail => ({ ok: false, kind: "off", data: null, error: GITHUB_OFF_MESSAGE });

const timeoutOf = (opts: GhOptions) => opts.timeout ?? DEFAULT_TIMEOUT_S;

async function jsonExec<T>(args: string[], opts: GhOptions): Promise<GhResult<T>> {
  if (githubOff()) return off();
  const [data, error] = await run<T>(["gh", ...args], {
    timeout: timeoutOf(opts),
    attempts: opts.attempts ?? DEFAULT_ATTEMPTS,
    input: opts.input,
    env: opts.env,
  });
  if (!error) return { ok: true, kind: "ok", data: data as T, error: null };
  return classify(error);
}

async function textExec(args: string[], opts: GhOptions): Promise<GhResult<string>> {
  if (githubOff()) return off();
  const r = await runText(["gh", ...args], {
    timeout: timeoutOf(opts),
    attempts: opts.attempts ?? 1,
    input: opts.input,
    env: opts.env,
  });
  if (r.ok) return { ok: true, kind: "ok", data: r.stdout, error: null };
  return classify(r.error ?? "gh failed", r.stdout);
}

function apiArgs(apiPath: string, opts: GhApiOptions): string[] {
  const args = ["api"];
  if (opts.method) args.push("-X", opts.method);
  args.push(apiPath);
  for (const [k, v] of Object.entries(opts.headers ?? {})) args.push("-H", `${k}: ${v}`);
  for (const [k, v] of Object.entries(opts.fields ?? {})) args.push("-f", `${k}=${v}`);
  return args;
}

export function ghApi<T>(apiPath: string, opts: GhApiOptions = {}): Promise<GhResult<T>> {
  return jsonExec<T>(apiArgs(apiPath, opts), opts);
}

export function ghGraphql<T>(query: string, opts: GhGraphqlOptions = {}): Promise<GhResult<T>> {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [k, v] of Object.entries(opts.vars ?? {})) args.push("-f", `${k}=${v}`);
  return jsonExec<T>(args, opts);
}

export function ghCli(args: string[], opts: GhCliOptions & { json?: false }): Promise<GhResult<string>>;
export function ghCli<T>(args: string[], opts: GhCliOptions & { json: true }): Promise<GhResult<T>>;
export function ghCli<T>(args: string[], opts: GhCliOptions = {}): Promise<GhResult<T | string>> {
  return opts.json ? jsonExec<T>(args, opts) : textExec(args, opts);
}

export function ghCliSync(args: string[], opts: GhOptions = {}): GhResult<string> {
  if (githubOff()) return off();
  const timeout = timeoutOf(opts);
  const r = spawnSync("gh", args, {
    encoding: "utf8",
    timeout: timeout * 1000,
    killSignal: "SIGKILL",
    env: commandEnv("gh", opts.env ?? process.env),
    input: opts.input,
  });
  if (r.error) {
    const message = r.error.message.slice(0, 300);
    const error = /timed out|ETIMEDOUT/i.test(message) ? `timed out after ${timeout} s` : message;
    return classify(error, r.stdout ?? "");
  }
  if (r.status === 0) return { ok: true, kind: "ok", data: r.stdout ?? "", error: null };
  const error = (r.stderr ?? "").trim() || `exit ${r.status}`;
  return classify(error.slice(0, 300), r.stdout ?? "");
}
