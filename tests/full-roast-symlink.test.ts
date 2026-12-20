import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-roast-link-"));
const real = path.join(dir, "real");
const work = path.join(dir, "worktree");
fs.mkdirSync(real);
fs.mkdirSync(work);
fs.writeFileSync(path.join(real, "full-roasts.json"), "{}\n");
fs.symlinkSync(path.join(real, "full-roasts.json"), path.join(work, "full-roasts.json"));
fs.writeFileSync(path.join(work, "config.json"), "{}\n");

const before = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(work, "config.json");

afterAll(() => {
  if (before === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = before;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("a teardown saved through a linked full-roasts.json (2026-12-01, six teardowns lost with a worktree)", () => {
  it("writes into the file the link points to, and keeps the link", async () => {
    const { writeFullRoast } = await import("@/lib/server/full-roast");
    writeFullRoast("https://northwind.example", { at: 1, model: "m", text: "Score: 68/100" });
    expect(fs.lstatSync(path.join(work, "full-roasts.json")).isSymbolicLink()).toBe(true);
    const saved = JSON.parse(fs.readFileSync(path.join(real, "full-roasts.json"), "utf8"));
    expect(saved["https://northwind.example"].text).toBe("Score: 68/100");
  });
});

describe("every JSON store writes through its link", () => {
  it("leaves no store writing a temp file over its own path", () => {
    for (const f of ["full-roast", "proposals-file", "inbox", "config"]) {
      const src = fs.readFileSync(path.join(process.cwd(), "lib", "server", `${f}.ts`), "utf8");
      expect(src, f).not.toMatch(/renameSync\(tmp, [A-Z_]+_PATH\)/);
      expect(src, f).toContain("saveStateFile(");
    }
  });
});
