import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { warnings } from "@/lib/server/warnings";

const read = (files: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-stuck-reviews-"));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  const code = `import json,sys; sys.path.insert(0, ${JSON.stringify(process.cwd())}); import collect; print(json.dumps(collect.stuck_reviews(${JSON.stringify(dir)})))`;
  return JSON.parse(execFileSync("python3", ["-S", "-c", code], { encoding: "utf8" }));
};

const base = {
  github: {},
  services: [],
  domains: [],
  ticketsError: null,
  x: null,
  ai: [],
  cfg: { projects: ["example-org/collector"] },
} as any;
const NOW = 1_800_000_000;
const at = (rows: any[], name = "workmac") =>
  warnings({ ...base, now: NOW * 1000, machines: [{ name, stuck_reviews: rows }] });

describe("collect.py's stuck-review reader", () => {
  it("reads the foreman's list of released review cards", () => {
    const row = { repo: "collector", number: 250, title: "Inbox", released_at: 1_000 };
    expect(read({ "stuck-reviews.json": JSON.stringify([row]) })).toEqual([row]);
  });

  it("is empty with no file or a broken file", () => {
    expect(read({})).toEqual([]);
    expect(read({ "stuck-reviews.json": "{" })).toEqual([]);
  });
});

describe("the Priority tasks row for a review the foreman could not release", () => {
  const card = { repo: "collector", number: 250, title: "Inbox", released_at: NOW - 2 * 3600 };

  it("shows a card still in code-review an hour after the foreman released it", () => {
    const [row] = at([card]);
    expect(row.text).toBe(
      "has waited in code-review for 2 h since the foreman released its stale review claim on workmac. No reviewer has taken it.",
    );
    expect(row.cardRef).toEqual({ repo: "collector", number: 250 });
    expect(row.level).toBe("warn");
  });

  it("shows nothing for a card released less than an hour ago", () => {
    expect(at([{ ...card, released_at: NOW - 30 * 60 }])).toEqual([]);
  });
});
