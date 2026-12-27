import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const SCRIPT = path.join(process.cwd(), "bin", "css-owners");
const roots: string[] = [];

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

const fixture = (files: Record<string, string>) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "css-owners-"));
  roots.push(root);
  write(root, files);
  execFileSync("git", ["-C", root, "init", "-q", "-b", "main"], { encoding: "utf8" });
  execFileSync("git", ["-C", root, "-c", "user.name=test", "-c", "user.email=test@example.com", "add", "-A"], {
    encoding: "utf8",
  });
  execFileSync(
    "git",
    ["-C", root, "-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "fixture"],
    { encoding: "utf8" },
  );
  return root;
};

const run = (root: string) => {
  try {
    const output = execFileSync(SCRIPT, [], {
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

describe("bin/css-owners", () => {
  it("passes when one sheet owns a class", () => {
    const root = fixture({
      "app/layout.tsx": 'import "./globals.css";\nimport "./panels/inbox.css";\n',
      "app/globals.css": ".btn {\n  color: red;\n}\n",
      "app/panels/inbox.css": ".inbox-panel {\n  color: blue;\n}\n",
    });

    const result = run(root);

    expect(result.status).toBe(0);
    expect(result.output).toContain("ok");
  });

  it("passes when a panel sheet carries a scoped override under its own name", () => {
    const root = fixture({
      "app/layout.tsx": 'import "./globals.css";\nimport "./panels/inbox.css";\n',
      "app/globals.css": ".btn {\n  color: red;\n}\n",
      "app/panels/inbox.css": ".inbox-panel .inbox-btn {\n  color: blue;\n}\n",
    });

    const result = run(root);

    expect(result.status).toBe(0);
  });

  it("fails and names the class and both sheets when a class is the subject in two sheets", () => {
    const root = fixture({
      "app/layout.tsx": 'import "./globals.css";\nimport "./panels/inbox.css";\nimport "./panels/running.css";\n',
      "app/globals.css": ".btn {\n  color: red;\n}\n",
      "app/panels/inbox.css": ".inbox-panel .sub {\n  color: blue;\n}\n",
      "app/panels/running.css": "table td.sub {\n  color: green;\n}\n",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.output).toContain(".sub");
    expect(result.output).toContain("app/panels/inbox.css");
    expect(result.output).toContain("app/panels/running.css");
  });

  it("ignores pseudo-classes and attribute selectors when reading the subject compound", () => {
    const root = fixture({
      "app/layout.tsx": 'import "./globals.css";\nimport "./panels/inbox.css";\n',
      "app/globals.css": '.pill[aria-pressed="true"]:hover {\n  color: red;\n}\n',
      "app/panels/inbox.css": ".pill {\n  color: blue;\n}\n",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.output).toContain(".pill");
  });

  it("exits non-zero when the layout imports a sheet missing on disk", () => {
    const root = fixture({
      "app/layout.tsx": 'import "./globals.css";\nimport "./panels/ghost.css";\n',
      "app/globals.css": ".btn {\n  color: red;\n}\n",
    });

    const result = run(root);

    expect(result.status).not.toBe(0);
    expect(result.output).toContain("app/panels/ghost.css");
  });
});
