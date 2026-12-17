import fs from "node:fs";
import path from "node:path";

export const FIX_SESSIONS = path.join(".pi", "agent", "sessions", "collector");
export const STALL_SECONDS = 1200;
const TAIL_BYTES = 65536;
const STEP_CHARS = 80;

export type FixState = "working" | "waiting" | "stalled";

export interface FixStep {
  step: string;
  state: FixState;
  since: number;
}

export const fixSessionDir = (home: string, pane: string) =>
  path.join(home, FIX_SESSIONS, `pane-${pane.replace(/^%/, "")}`);

const base = (p: unknown) => (typeof p === "string" ? path.basename(p) : "a file");

export function stepWords(name: string, args: Record<string, unknown> = {}): string {
  if (name === "read") return `reading ${base(args.path)}`;
  if (name === "edit") return `editing ${base(args.path)}`;
  if (name === "write") return `writing ${base(args.path)}`;
  if (name === "bash") {
    const command = String(args.command ?? "")
      .replace(/\s+/g, " ")
      .trim();
    return `running ${command.length > STEP_CHARS ? `${command.slice(0, STEP_CHARS - 1)}…` : command}`;
  }
  if (name === "codemode") return "running a script";
  return `using ${name}`;
}

function newestSession(dir: string): string | null {
  try {
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".jsonl"))
      .map((f) => path.join(dir, f));
    return files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] ?? null;
  } catch {
    return null;
  }
}

function tail(file: string): string {
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, "r");
  try {
    const length = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, size - length);
    return buf.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

export function fixStep(dir: string, nowMs = Date.now()): FixStep | null {
  const file = newestSession(dir);
  if (!file) return null;
  const entries = tail(file)
    .split("\n")
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((e) => e?.type === "message" && e.message?.role === "assistant" && e.timestamp);
  const last = entries.at(-1);
  if (!last) return null;
  const since = Date.parse(last.timestamp) / 1000;
  if (last.message.stopReason !== "toolUse") return { step: "waiting for you", state: "waiting", since };
  const calls = (last.message.content ?? []).filter((c: any) => c?.type === "toolCall");
  const named = calls.at(-1);
  const step = named ? stepWords(named.name, named.arguments ?? {}) : "thinking";
  const state: FixState = nowMs / 1000 - since > STALL_SECONDS ? "stalled" : "working";
  return { step, state, since };
}

export function withSteps<F extends { pane: string }>(
  fixes: Record<string, F>,
  home: string,
  nowMs = Date.now(),
): Record<string, F & Partial<FixStep>> {
  return Object.fromEntries(
    Object.entries(fixes).map(([key, fix]) => {
      const step = fixStep(fixSessionDir(home, fix.pane), nowMs);
      return [key, step ? { ...fix, ...step } : fix];
    }),
  );
}
