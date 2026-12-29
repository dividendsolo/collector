import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runSteps, type VerifyStep, verifySteps } from "@/scripts/verify";

const ROOT = process.cwd();

function dir(): string {
  return mkdtempSync(join(tmpdir(), "verify-command-"));
}

function markerStep(name: string, file: string, ms: number, code = 0): VerifyStep {
  const script = [
    `const fs=require("node:fs");`,
    `fs.appendFileSync(${JSON.stringify(file)}, ${JSON.stringify(`${name} start `)}+Date.now()+"\\n");`,
    `setTimeout(()=>{`,
    `fs.appendFileSync(${JSON.stringify(file)}, ${JSON.stringify(`${name} end `)}+Date.now()+"\\n");`,
    `process.exit(${code});`,
    `}, ${ms});`,
  ].join("");
  return { name, command: process.execPath, args: ["-e", script] };
}

function stamps(file: string): { name: string; kind: string; at: number }[] {
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => {
      const [name, kind, at] = line.split(" ");
      return { name, kind, at: Number(at) };
    });
}

describe("the parallel verify runner", () => {
  it("exits ok when every step exits 0", async () => {
    const { results, ok } = await runSteps([
      { name: "a", command: process.execPath, args: ["-e", ""] },
      { name: "b", command: process.execPath, args: ["-e", ""] },
    ]);
    expect(ok).toBe(true);
    expect(results.map((r) => r.code)).toEqual([0, 0]);
  });

  it("reports the failing step and lets the others finish", async () => {
    const base = dir();
    const done = join(base, "done.log");
    const { results, ok } = await runSteps([
      markerStep("fail", join(base, "fail.log"), 10, 1),
      markerStep("slow", done, 250, 0),
      markerStep("also", join(base, "also.log"), 150, 0),
    ]);
    expect(ok).toBe(false);
    expect(results.find((r) => r.name === "fail")?.code).toBe(1);
    const marks = stamps(done);
    expect(marks.some((m) => m.name === "slow" && m.kind === "end")).toBe(true);
    expect(existsSync(join(base, "also.log"))).toBe(true);
  });

  it("starts every step before the first one ends", async () => {
    const base = dir();
    const log = join(base, "order.log");
    const started = Date.now();
    const { ok } = await runSteps([markerStep("a", log, 300), markerStep("b", log, 300), markerStep("c", log, 300)]);
    const wall = Date.now() - started;
    expect(ok).toBe(true);
    const marks = stamps(log);
    const starts = marks.filter((m) => m.kind === "start").map((m) => m.at);
    const ends = marks.filter((m) => m.kind === "end").map((m) => m.at);
    expect(starts).toHaveLength(3);
    expect(ends).toHaveLength(3);
    expect(Math.max(...starts)).toBeLessThan(Math.min(...ends));
    expect(wall).toBeLessThan(850);
  });

  it("skips vitest with no test files and runs them when named", () => {
    const skipped = verifySteps([], "/bin/bun");
    expect(skipped.find((s) => s.name === "vitest")?.skipped).toBe(true);
    expect(skipped.map((s) => s.name)).toEqual(["typecheck", "lint", "vitest", "build"]);

    const named = verifySteps(["tests/a.test.ts", "tests/b.test.ts"], "/bin/bun");
    const vitest = named.find((s) => s.name === "vitest");
    expect(vitest?.skipped).toBeFalsy();
    expect(vitest?.args).toEqual(["x", "vitest", "run", "tests/a.test.ts", "tests/b.test.ts"]);
  });

  it("builds into a directory the normal typecheck does not read", () => {
    const build = verifySteps([], "/bin/bun").find((s) => s.name === "build");
    const dist = build?.env?.COLLECTOR_DIST_DIR;
    expect(dist).toBe(".next-verify");
    const tsconfig = JSON.parse(readFileSync(join(ROOT, "tsconfig.json"), "utf8"));
    const includes: string[] = tsconfig.include ?? [];
    expect(includes.some((entry) => entry.startsWith(`${dist}/`))).toBe(false);
    const rebuild = JSON.parse(readFileSync(join(ROOT, "tsconfig.rebuild.json"), "utf8"));
    expect(rebuild.include).toContain(".next-verify/types/**/*.ts");
  });

  it("is wired as package.json scripts.verify and named in CONTEXT.md", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect(pkg.scripts.verify).toBe("bun scripts/verify.ts");
    expect(readFileSync(join(ROOT, "CONTEXT.md"), "utf8")).toContain("bun run verify");
  });
});
