import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const SCRIPT = path.join(process.cwd(), "bin", "css-cascade-order");
const roots: string[] = [];

const BASE_LAYOUT = 'import "./globals.css";\n';
const MOVING_LAYOUT = 'import "./globals.css";\nimport "./panels/card.css";\n';
const CARD = ".card {\n  color: red;\n}\n";
const TONE = ".card.tone-go {\n  border-color: green;\n}\n";
const LIVE = ".card.live {\n  border-color: blue;\n}\n";

afterAll(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

const write = (root: string, files: Record<string, string>) => {
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
};

const git = (root: string, ...args: string[]) =>
  execFileSync("git", ["-C", root, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
    encoding: "utf8",
  });

const fixture = (base: Record<string, string>, head: Record<string, string>) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "css-cascade-order-"));
  roots.push(root);
  write(root, base);
  git(root, "init", "-q", "-b", "main");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "base");
  write(root, head);
  return root;
};

const run = (root: string) => {
  try {
    const output = execFileSync(SCRIPT, ["--base", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, output };
  } catch (error) {
    const failed = error as { status: number; stdout: string; stderr: string };
    return { status: failed.status, output: `${failed.stdout}${failed.stderr}` };
  }
};

describe("bin/css-cascade-order", () => {
  it("passes when a rule moves into a later sheet and keeps its order", () => {
    const root = fixture(
      { "app/layout.tsx": BASE_LAYOUT, "app/globals.css": `${CARD}${TONE}` },
      { "app/layout.tsx": MOVING_LAYOUT, "app/globals.css": CARD, "app/panels/card.css": TONE },
    );

    const result = run(root);

    expect(result.status).toBe(0);
    expect(result.output).toContain("order flips (0)");
  });

  it("fails and names the flip when the moved rule now loads after one it used to beat", () => {
    const root = fixture(
      { "app/layout.tsx": BASE_LAYOUT, "app/globals.css": `${CARD}${TONE}${LIVE}` },
      {
        "app/layout.tsx": MOVING_LAYOUT,
        "app/globals.css": `${CARD}${LIVE}`,
        "app/panels/card.css": TONE,
      },
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.output).toContain("order flips (1)");
    expect(result.output).toContain('".card.live" [] now loads before');
    expect(result.output).toContain('".card.tone-go"');
    expect(result.output).toContain("shared properties: border-color");
    expect(result.output).toContain("only in base (0)");
    expect(result.output).toContain("only in head (0)");
  });

  it("passes on the repo's own tree and counts every sheet the layout imports", () => {
    const result = execFileSync(SCRIPT, ["--base", "HEAD"], {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });

    expect(result).toContain("order flips (0)");
    expect(result).toContain("in 45 sheets");
  });

  it("names a flip between a rule in a media block and a rule outside it", () => {
    const NARROW = "@media (max-width: 600px) {\n  .card.tone-go {\n    border-color: green;\n  }\n}\n";
    const root = fixture(
      { "app/layout.tsx": BASE_LAYOUT, "app/globals.css": `${CARD}${LIVE}${NARROW}` },
      {
        "app/layout.tsx": MOVING_LAYOUT,
        "app/globals.css": `${CARD}${NARROW}`,
        "app/panels/card.css": LIVE,
      },
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.output).toContain("order flips (1)");
    expect(result.output).toContain(`".card.tone-go" ['@media (max-width: 600px)'] now loads before`);
  });
});
