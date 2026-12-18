import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8");

describe("agent-stack's token-lint runs here (collector#382)", () => {
  it("leaves the comment ban first and runs the checker after it", () => {
    expect(JSON.parse(read("package.json")).scripts.lint).toBe("biome check . && bin/no-comments && bin/token-lint");
  });

  it("runs it in CI, after the step that puts bun on the runner", () => {
    const lines = read(".github/workflows/ci.yml").split("\n");
    const bun = lines.findIndex((l) => /uses:\s*oven-sh\/setup-bun@/.test(l));
    const step = lines.findIndex((l) => /^\s+run:\s*bin\/token-lint\s*$/.test(l));
    expect(bun, "ci.yml has no bun setup").toBeGreaterThan(-1);
    expect(step, "ci.yml does not run bin/token-lint").toBeGreaterThan(bun);
  });

  it("ships a wrapper that execs the copy's own run.sh", () => {
    expect(read("bin/token-lint")).toContain("tools/token-lint/run.sh");
    expect(fs.statSync(path.join(process.cwd(), "bin/token-lint")).mode & 0o111).toBeGreaterThan(0);
  });

  it("checks this repo's own UI folders against this repo's own token file", () => {
    const config = JSON.parse(read("tools/token-lint/config.json"));
    expect(config.scope).toEqual(["app", "components"]);
    expect(config.tokens).toBe("app/theme.css");
    expect(fs.existsSync(path.join(process.cwd(), config.tokens))).toBe(true);
  });

  it("leaves the copy out of biome and tsconfig, the way tools/no-comments is", () => {
    expect(JSON.parse(read("biome.json")).files.includes).toContain("!tools/token-lint");
    expect(JSON.parse(read("tsconfig.json")).exclude).toContain("tools/token-lint");
  });
});
