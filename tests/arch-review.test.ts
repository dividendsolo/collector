import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isReviewDay, isReviewRepo } from "@/lib/arch-reviews";
import { ask, folder } from "./ask";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-arch-reviews-"));
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
fs.writeFileSync(
  process.env.COLLECTOR_CONFIG,
  JSON.stringify({ machines: [{ name: "workmac" }, { name: "buildbox", ssh: "buildbox" }] }),
);

const REPORT = "<!doctype html><html><body><h1>The collector architecture, this week</h1></body></html>";

const fake = vi.hoisted(() => ({
  reports: {} as Record<string, string>,
  error: null as string | null,
  asked: [] as { machine: string; ssh?: string; read: string[] }[],
}));

vi.mock("@/lib/server/machines", () => ({
  collect: async (machine: { name: string; ssh?: string }, _cfg: unknown, read: string[]) => {
    fake.asked.push({ machine: machine.name, ssh: machine.ssh, read });
    if (fake.error) return [null, fake.error];
    const [, repo, day] = read;
    const html = fake.reports[`${machine.name}/${repo}/${day}`];
    return [html === undefined ? null : { html }, null];
  },
}));

type Handler = (req: Request) => Promise<Response>;
let review: Handler;

const page = (machine: string, repo: string, day: string, host = "127.0.0.1") =>
  review(
    new Request(
      `http://${host}/api/arch-review?machine=${encodeURIComponent(machine)}&repo=${encodeURIComponent(repo)}&day=${encodeURIComponent(day)}`,
    ),
  );

beforeAll(async () => {
  review = (await import("@/app/api/arch-review/route")).GET;
});

beforeEach(() => {
  fake.reports = { "buildbox/collector/2026-12-14": REPORT };
  fake.error = null;
  fake.asked = [];
});

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("the names a report has", () => {
  it("takes a repo and a day the way a brief's file name is taken", () => {
    expect(isReviewRepo("collector")).toBe(true);
    expect(isReviewRepo("dividend-solo")).toBe(true);
    expect(isReviewDay("2026-12-08")).toBe(true);

    for (const bad of ["..", "../collector", "/etc", "a/b", "collector\\..\\..", "", null, 7, ["collector"]])
      expect(isReviewRepo(bad), String(bad)).toBe(false);

    for (const bad of [
      "2026-12-08.html",
      "../../2026-12-08",
      "2026-13-01",
      "2026-02-31",
      "26-12-08",
      "",
      null,
      20261208,
    ])
      expect(isReviewDay(bad), String(bad)).toBe(false);
  });
});

describe("the report route, on the machine that wrote the report", () => {
  it("reads the report on the named machine over its ssh read, and answers it as a web page", async () => {
    const res = await page("buildbox", "collector", "2026-12-14");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("content-security-policy")).toBe("sandbox allow-scripts");
    expect(await res.text()).toBe(REPORT);
    expect(fake.asked).toEqual([
      { machine: "buildbox", ssh: "buildbox", read: ["arch-review", "collector", "2026-12-14"] },
    ]);
  });

  it("answers 404 for a machine config.json does not name, and reads nowhere", async () => {
    const res = await page("nowhere", "collector", "2026-12-14");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ why: "config.json has no machine named nowhere" });
    expect(fake.asked).toEqual([]);
  });

  it("answers 404, not a blank page, when that machine has no such report", async () => {
    const res = await page("workmac", "collector", "2026-12-14");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ why: "workmac has no architecture report of collector on 2026-12-14" });
  });

  it("says why when the machine could not be read", async () => {
    fake.error = "ssh: connect to host buildbox port 22: Connection refused";
    const res = await page("buildbox", "collector", "2026-12-14");
    expect(res.status).toBe(502);
    expect((await res.json()).why).toBe(
      "buildbox could not be read: ssh: connect to host buildbox port 22: Connection refused",
    );
  });

  it("refuses a request the guard refuses, like every other route", async () => {
    expect((await page("buildbox", "collector", "2026-12-14", "192.0.2.1")).status).toBe(403);
    expect(fake.asked).toEqual([]);
  });

  it("never asks the machine for a repo or a day that is a path", async () => {
    for (const [repo, day] of [
      ["..", "2026-12-14"],
      ["../collector", "2026-12-14"],
      ["/etc", "2026-12-14"],
      ["collector\\x", "2026-12-14"],
      ["collector", "../../2026-12-14"],
      ["collector", "2026-12-14.html"],
      ["collector", "/etc/passwd"],
    ]) {
      expect((await page("buildbox", repo, day)).status, `${repo} ${day}`).toBe(404);
      expect(fake.asked, `${repo} ${day}`).toEqual([]);
    }
  });
});

describe("the architecture report reader on the machine", () => {
  const read = (spec: {
    files: Record<string, { content?: string; link?: string }>;
    reads: [string, string][];
  }): unknown[] => {
    const dir = folder(spec.files, "arch-reviews");
    return spec.reads.map(([repo, day]) => ask("arch_review", { args: [repo, day, dir] }).value);
  };

  it("reads the one report a repo and a day name", () => {
    expect(
      read({ files: { "collector/2026-12-14.html": { content: REPORT } }, reads: [["collector", "2026-12-14"]] }),
    ).toEqual([{ html: REPORT }]);
  });

  it("refuses an escaping repo or day before it builds a path, even with a file there to find", () => {
    const out = read({
      files: {
        "../2026-12-14.html": { content: "outside the reports folder" },
        "../collector/2026-12-14.html": { content: "outside the reports folder" },
        "collector/2026-12-14.html.html": { content: "not a day" },
      },
      reads: [
        ["..", "2026-12-14"],
        ["../collector", "2026-12-14"],
        ["collector", "2026-12-14.html"],
        ["collector", "2026-02-31"],
        ["collector", "2026-1-5"],
        ["collector\\..", "2026-12-14"],
        ["", "2026-12-14"],
      ],
    });
    expect(out).toEqual([null, null, null, null, null, null, null]);
  });

  it("answers nothing for a report that is not there, or a link to a file outside", () => {
    const out = read({
      files: { "collector/2026-12-07.html": { link: "a file the link points at" } },
      reads: [
        ["collector", "2026-12-14"],
        ["collector", "2026-12-07"],
      ],
    });
    expect(out).toEqual([null, null]);
  });
});
