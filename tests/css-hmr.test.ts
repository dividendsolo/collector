import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("a CSS edit reloads itself in dev (collector#483)", () => {
  it("compiles CSS through PostCSS, which Turbopack watches", () => {
    expect(read("postcss.config.mjs")).toMatch(/"@tailwindcss\/postcss"/);
  });

  it("routes no CSS through a custom Turbopack loader", async () => {
    const config = (await import("@/next.config")).default;
    expect(config.turbopack?.rules?.["*.css"]).toBeUndefined();
    expect(read("next.config.ts")).not.toMatch(/@tailwindcss\/turbopack/);
  });

  it("keeps @tailwindcss/postcss as a dependency, since the build needs it", () => {
    const pkg = JSON.parse(read("package.json"));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(deps["@tailwindcss/postcss"]).toBeTruthy();
  });
});
