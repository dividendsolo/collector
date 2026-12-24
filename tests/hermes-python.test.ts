import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hermesPython, pythonOf } from "@/lib/server/hermes-python";

const answer = (r: object) => (async () => r) as any;

describe("the Python that Hermes runs on", () => {
  it("is the one Hermes names, because an update moves it (2026-12-22)", async () => {
    const calls: string[][] = [];
    const run = (async (cmd: string[]) => {
      calls.push(cmd);
      return [{ ok: 1 }, null];
    }) as any;
    const read = answer({ ok: true, stdout: '["/tools/python-9/bin/python3", "-I", "-c", "x"]\n', error: null });
    expect(await hermesPython("print(1)", run, read)).toEqual([{ ok: 1 }, null]);
    expect(calls[0].slice(0, 2)).toEqual(["/tools/python-9/bin/python3", "-c"]);
    expect(calls[0][2]).toContain("import hermes_bootstrap");
    expect(calls[0][2].endsWith("print(1)")).toBe(true);
  });

  it("is the old venv for a Hermes that cannot name one", () => {
    for (const said of ["", "usage: hermes", "[]", "{}"])
      expect(pythonOf(said)).toMatch(/hermes-agent\/venv\/bin\/python$/);
  });
});

describe("the hover card", () => {
  const css = readFileSync(path.join(process.cwd(), "app/panels/card-tip.css"), "utf8");
  it("breaks a long word in its title and draws no line under a title that stands alone", () => {
    expect(css).toMatch(/\.tip-title-text \{[^}]*overflow-wrap: anywhere/);
    expect(css).toMatch(/\.tip-title:last-child \.tip-title-text \{[^}]*border-bottom: 0/);
  });
});
