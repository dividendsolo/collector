import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { bucketCounts, type Period } from "@/lib/history";
import {
  coverageNote,
  type DeployRow,
  deployCounts,
  deployRows,
  type MachineDeploy,
  readDeployHistory,
  repoCounts,
} from "@/lib/server/deploys";
import { isHistoryKind } from "@/lib/server/history";

const gh = vi.hoisted(() => ({ answer: (_path: string): [any, string | null] => [null, null] }));

vi.mock("@/lib/server/run", () => ({
  run: async (cmd: string[]) => gh.answer(cmd[2]),
}));

const NOW = new Date(2026, 10, 30, 23, 30);

const GITHUB: DeployRow[] = [
  { repo: "acme/site", sha: "a1", at: "2026-11-30T12:00:00Z" },
  { repo: "acme/site", sha: "a2", at: "2026-11-30T18:00:00Z" },
  { repo: "acme/site", sha: "a3", at: "2026-11-29T12:00:00Z" },
  { repo: "acme/api", sha: "b1", at: "2026-11-24T12:00:00Z" },
  { repo: "acme/api", sha: "b2", at: "2026-10-31T12:00:00Z" },
  { repo: "acme/api", sha: "b3", at: "2025-12-05T12:00:00Z" },
  { repo: "acme/old", sha: "c1", at: "2025-12-01T12:00:00Z" },
];

const MACHINE: MachineDeploy[] = [
  { app: "site", sha: "a2", at: "2026-11-30T10:00:00Z" },
  { app: "northwind", sha: "z1", at: "2026-11-25T12:00:00Z" },
];

const rows = deployRows(GITHUB, MACHINE);

const countAt = (period: Period, key: string) =>
  bucketCounts(
    period,
    rows.map((r) => r.at),
    NOW,
  ).find((b) => b.key === key)?.count;

const totalOf = (period: Period) =>
  bucketCounts(
    period,
    rows.map((r) => r.at),
    NOW,
  ).reduce((n, b) => n + b.count, 0);

describe("the deploy fold", () => {
  it("counts a commit deployed by GitHub and by a machine once, at the first moment it reached production", () => {
    expect(rows).toHaveLength(8);
    const a2 = rows.filter((r) => r.sha === "a2");
    expect(a2).toHaveLength(1);
    expect(a2[0]).toEqual({ repo: "site", sha: "a2", at: "2026-11-30T10:00:00Z" });
  });

  it("names a repo the way the Work panel's today count does", () => {
    expect(rows.map((r) => r.repo).sort()).toEqual(["api", "api", "api", "northwind", "old", "site", "site", "site"]);
  });

  it("counts per repo, the biggest first", () => {
    expect(deployCounts(rows)).toEqual([
      { repo: "api", n: 3 },
      { repo: "site", n: 3 },
      { repo: "northwind", n: 1 },
      { repo: "old", n: 1 },
    ]);
  });
});

describe("the deploys history counts", () => {
  it("counts the last 30 local days, an empty day 0", () => {
    expect(countAt("days", "2026-11-30")).toBe(2);
    expect(countAt("days", "2026-11-29")).toBe(1);
    expect(countAt("days", "2026-11-25")).toBe(1);
    expect(countAt("days", "2026-11-24")).toBe(1);
    expect(countAt("days", "2026-11-23")).toBe(0);
    expect(totalOf("days")).toBe(5);
  });

  it("counts the last 12 weeks from Monday", () => {
    expect(countAt("weeks", "2026-11-30")).toBe(2);
    expect(countAt("weeks", "2026-11-23")).toBe(3);
    expect(countAt("weeks", "2026-11-16")).toBe(0);
    expect(countAt("weeks", "2026-10-26")).toBe(1);
    expect(totalOf("weeks")).toBe(6);
  });

  it("counts the last 12 months, an empty month 0", () => {
    expect(countAt("months", "2025-12")).toBe(2);
    expect(countAt("months", "2026-01")).toBe(0);
    expect(countAt("months", "2026-10")).toBe(1);
    expect(countAt("months", "2026-11")).toBe(5);
    expect(totalOf("months")).toBe(8);
  });

  it("counts each repo over the selected period's own window", () => {
    expect(repoCounts(rows, "days", NOW)).toEqual([
      { repo: "site", n: 3 },
      { repo: "api", n: 1 },
      { repo: "northwind", n: 1 },
    ]);
    expect(repoCounts(rows, "weeks", NOW)).toEqual([
      { repo: "site", n: 3 },
      { repo: "api", n: 2 },
      { repo: "northwind", n: 1 },
    ]);
    expect(repoCounts(rows, "months", NOW)).toEqual([
      { repo: "api", n: 3 },
      { repo: "site", n: 3 },
      { repo: "northwind", n: 1 },
      { repo: "old", n: 1 },
    ]);
  });
});

describe("the coverage note", () => {
  it("says the first date the counts cover when GitHub gave less than 12 months", () => {
    expect(coverageNote("2026-09-03", null, [])).toBe("Counting from Sep 3: GitHub gives no older deploy history.");
  });

  it("says when the machines' own records start, before which the count is GitHub's alone", () => {
    expect(coverageNote(null, "2026-11-23", [])).toBe(
      "The machines keep a week of deploy records, so before Nov 23 the count is GitHub's alone.",
    );
  });

  it("names the repos it could not read, and says nothing when it read them all", () => {
    expect(coverageNote(null, null, ["acme/site"])).toBe("Could not read acme/site.");
    expect(coverageNote("2026-09-03", "2026-11-23", ["acme/site", "acme/api"])).toBe(
      "Counting from Sep 3: GitHub gives no older deploy history. The machines keep a week of deploy records, so before Nov 23 the count is GitHub's alone. Could not read acme/site, acme/api.",
    );
    expect(coverageNote(null, null, [])).toBe(null);
  });
});

describe("the Deploys page", () => {
  it("is a history kind, refused like any other when it is not one", () => {
    expect(isHistoryKind("deploys")).toBe(true);
    expect(isHistoryKind("deploy")).toBe(false);
  });

  it("opens at #/history/deploys under Work, named Deploys", async () => {
    const { historyPage, historyTitle } = await import("@/components/history");
    const { route } = await import("@/components/app");
    expect(historyPage("deploys")?.title).toBe("Deploys");
    expect(historyTitle("deploys")).toBe("Deploys");
    const r = route("#/history/deploys");
    expect(r.page).toBe("history");
    expect(r.history).toBe("deploys");
    expect(r.lit).toBe("work");
  });

  it("makes the Deploys today box a link to that page", () => {
    const src = readFileSync(path.join(process.cwd(), "components", "work-panel.tsx"), "utf8");
    expect(src).toMatch(/label="Deploys today"[^>]*href="#\/history\/deploys"/);
  });

  it("draws the per-repo counts and the coverage note", () => {
    const src = readFileSync(path.join(process.cwd(), "components", "history.tsx"), "utf8");
    expect(src).toMatch(/data\?\.repos/);
    expect(src).toMatch(/data\.note/);
  });
});

describe("a repo whose deploy read fails", () => {
  const deployment = { sha: "s1", environment: "production", created_at: "2026-11-30T12:00:00Z" };

  it("names the repo when its first page of production deployments fails, never a year of zeros", async () => {
    gh.answer = (p) => {
      if (p.endsWith("deployments?per_page=1")) return [[deployment], null];
      if (p.startsWith("repos/acme/api/deployments")) return [null, "HTTP 502"];
      return [[deployment], null];
    };
    const read = await readDeployHistory(["acme/site", "acme/api"], [], NOW);
    expect(read.note).toContain("Could not read acme/api.");
    expect(read.repos.months).toEqual([{ repo: "site", n: 1 }]);
  });

  it("names the repo when its first page of deploy workflow runs fails", async () => {
    gh.answer = (p) => {
      if (p.startsWith("repos/acme/site/deployments")) return [[deployment], null];
      if (p.endsWith("deployments?per_page=1")) return [[], null];
      if (p.endsWith("workflows?per_page=100"))
        return [{ workflows: [{ id: 7, name: "Deploy", path: "deploy.yml" }] }, null];
      return [null, "HTTP 502"];
    };
    const read = await readDeployHistory(["acme/site", "acme/api"], [], NOW);
    expect(read.note).toContain("Could not read acme/api.");
  });
});
