#!/usr/bin/env bun
import { spawn, spawnSync } from "node:child_process";

export type VerifyStep = {
  name: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  skipped?: boolean;
};

export type VerifyResult = {
  name: string;
  code: number;
  seconds: number;
  output: string;
  skipped: boolean;
};

export type VerifyOptions = {
  cwd?: string;
};

export function verifySteps(files: string[], bun: string): VerifyStep[] {
  return [
    { name: "typecheck", command: bun, args: ["run", "typecheck"] },
    { name: "lint", command: bun, args: ["run", "lint"] },
    files.length
      ? { name: "vitest", command: bun, args: ["x", "vitest", "run", ...files] }
      : { name: "vitest", command: bun, args: [], skipped: true },
    { name: "build", command: bun, args: ["run", "build"], env: { COLLECTOR_DIST_DIR: ".next-verify" } },
  ];
}

function runStep(step: VerifyStep, cwd: string): Promise<VerifyResult> {
  if (step.skipped) {
    return Promise.resolve({ name: step.name, code: 0, seconds: 0, output: "", skipped: true });
  }
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(step.command, step.args ?? [], {
      cwd,
      env: { ...process.env, ...step.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let settled = false;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      resolve({
        name: step.name,
        code,
        seconds: (Date.now() - started) / 1000,
        output,
        skipped: false,
      });
    };
    child.stdout?.on("data", (chunk) => {
      output += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      output += String(chunk);
    });
    child.on("error", (error) => {
      output += `${String(error)}\n`;
      finish(1);
    });
    child.on("close", (code) => finish(code ?? 1));
  });
}

export async function runSteps(
  steps: VerifyStep[],
  options: VerifyOptions = {},
): Promise<{ results: VerifyResult[]; ok: boolean }> {
  const cwd = options.cwd ?? process.cwd();
  const results = await Promise.all(steps.map((step) => runStep(step, cwd)));
  return { results, ok: results.every((result) => result.code === 0) };
}

export function tail(output: string, lines = 40, chars = 4000): string {
  const rows = output.trimEnd().split("\n");
  return rows.slice(-lines).join("\n").slice(-chars);
}

export function reportLines(results: VerifyResult[]): string[] {
  return results.map((result) =>
    result.skipped
      ? `${result.name}: skipped 0.00s`
      : `${result.name}: exit ${result.code} ${result.seconds.toFixed(2)}s`,
  );
}

if (import.meta.main) {
  const bun = process.execPath;
  const cwd = process.cwd();
  const sync = spawnSync(bun, ["scripts/motion-css.ts"], { cwd, encoding: "utf8" });
  if (sync.status !== 0) {
    console.error(tail(`${sync.stdout ?? ""}${sync.stderr ?? ""}`));
    process.exit(1);
  }
  const { results, ok } = await runSteps(verifySteps(process.argv.slice(2), bun), { cwd });
  for (const line of reportLines(results)) console.log(line);
  for (const result of results) {
    if (!result.skipped && result.code !== 0) console.error(`--- ${result.name} output ---\n${tail(result.output)}`);
  }
  process.exit(ok ? 0 : 1);
}
