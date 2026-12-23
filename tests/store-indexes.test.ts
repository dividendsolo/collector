import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CHECK = join(process.cwd(), "store", "check-indexes.ts");

const QUERIES = [
  "list every card",
  "list one repo",
  "find one number",
  "list one status",
  "list one status and priority",
  "list one repo and status",
  "view one card",
  "read one card by its old name",
  "read one card's history",
  "read one card's comments",
  "read the comment feed",
  "read one card's attachments",
  "claim one card",
  "renew one card",
  "read one card's blockers",
  "read the cards one card blocks",
  "read one card's parent",
  "read the cards one card is a parent of",
  "read one card's labels",
  "read the cards due by a date",
  "search cards",
  "search one repo",
];

describe("the store's frequent queries", () => {
  it("reads no table whole, and the check sees a scan when the indexes go", () => {
    const run = spawnSync("bun", [CHECK], { encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);

    const lines = run.stdout
      .split("\n")
      .filter((line) => line.startsWith("query "))
      .map((line) => line.slice("query ".length));
    expect(lines).toHaveLength(QUERIES.length);

    for (const name of QUERIES) {
      const plan = lines.find((line) => line.startsWith(`${name}: `));
      expect(plan, `no plan for ${name}`).toBeDefined();
      expect(plan).toMatch(/SEARCH|USING INDEX|VIRTUAL TABLE INDEX/);
    }

    expect(run.stdout).toContain("no full scan");
    expect(run.stdout).toMatch(/with the \d+ indexes dropped, [1-9]\d* of them read the whole table/);
  }, 30_000);
});
