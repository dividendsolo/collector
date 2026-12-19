import { spawn } from "node:child_process";
import path from "node:path";
import { commandEnv, githubOff } from "./gh";
import { attemptsFor, backoffDelay, type RetryOptions } from "./retry";

export interface RunResult {
  ok: boolean;
  stdout: string;
  error: string | null;
}

export interface RunOptions extends RetryOptions {
  timeout?: number;
  input?: string;
  env?: NodeJS.ProcessEnv;
}

export const GITHUB_OFF = "GitHub is off: the install's answer to the GitHub question was no";

function once(cmd: string[], opts: RunOptions): Promise<RunResult> {
  if (path.basename(cmd[0]) === "gh" && githubOff())
    return Promise.resolve({ ok: false, stdout: "", error: GITHUB_OFF });
  return new Promise<RunResult>((resolve) => {
    let out = "";
    let err = "";
    let done = false;
    const finish = (r: RunResult) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(r);
      }
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cmd[0], cmd.slice(1), {
        env: commandEnv(cmd[0], opts.env ?? process.env),
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (e) {
      resolve({ ok: false, stdout: "", error: String((e as Error).message).slice(0, 300) });
      return;
    }
    const timer = setTimeout(
      () => {
        child.kill("SIGKILL");
        finish({ ok: false, stdout: out, error: `timed out after ${opts.timeout ?? 20} s` });
      },
      (opts.timeout ?? 20) * 1000,
    );
    child.stdout?.setEncoding("utf8").on("data", (d: string) => {
      out += d;
    });
    child.stderr?.setEncoding("utf8").on("data", (d: string) => {
      err += d;
    });
    child.on("error", (e) => finish({ ok: false, stdout: "", error: String(e.message).slice(0, 300) }));
    child.on("close", (code) =>
      finish(
        code === 0
          ? { ok: true, stdout: out, error: null }
          : { ok: false, stdout: out, error: (err.trim() || `exit ${code}`).slice(0, 300) },
      ),
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(opts.input ?? "");
  });
}

export async function runText(cmd: string[], opts: RunOptions = {}): Promise<RunResult> {
  const attempts = attemptsFor(opts.attempts, 1);
  let last: RunResult = { ok: false, stdout: "", error: "no attempt made" };
  for (let attempt = 1; attempt <= attempts; attempt++) {
    last = await once(cmd, opts);
    if (last.ok) return last;
    if (attempt < attempts) await new Promise<void>((r) => setTimeout(r, backoffDelay(attempt + 1, opts)));
  }
  return last;
}

export async function run<T = any>(cmd: string[], opts: RunOptions = {}): Promise<[T | null, string | null]> {
  const r = await runText(cmd, { attempts: 2, ...opts });
  if (!r.ok) return [null, r.error];
  try {
    return [JSON.parse(r.stdout) as T, null];
  } catch (e) {
    return [null, String((e as Error).message).slice(0, 300)];
  }
}
