import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Service } from "@/lib/server/config";
import type { DeployRow } from "@/lib/server/deploys";
import type { FullRoasts } from "@/lib/server/full-roast";
import { timingException } from "./timing-exception";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-reroast-"));
const CONFIG = path.join(dir, "config.json");
const before = {
  config: process.env.COLLECTOR_CONFIG,
  state: process.env.COLLECTOR_STATE_DIR,
  key: process.env.PAGEROAST_ADMIN,
};

process.env.COLLECTOR_CONFIG = CONFIG;
process.env.COLLECTOR_STATE_DIR = dir;

const calls: { url: string; key: string }[] = [];
const run = vi.hoisted(() => ({
  active: 0,
  max: 0,
  failUrl: "",
  calls: [] as string[],
}));

vi.mock("@/lib/server/full-roast", async (original) => {
  const actual = await original<typeof import("@/lib/server/full-roast")>();
  return {
    ...actual,
    runFullRoast: vi.fn(async (_cfg: unknown, url: string, key: string) => {
      run.active++;
      run.max = Math.max(run.max, run.active);
      run.calls.push(url);
      calls.push({ url, key });
      await new Promise((resolve) =>
        setTimeout(
          resolve,
          1000 * timingException(0.005, "fake slow program", "runs that overlap show only if each takes time"),
        ),
      );
      run.active--;
      if (url === run.failUrl) throw new Error("model refused");
    }),
  };
});

type ReroastModule = typeof import("@/lib/server/reroast");

let mod: ReroastModule;

beforeAll(async () => {
  mod = await import("@/lib/server/reroast");
});

beforeEach(() => {
  fs.writeFileSync(CONFIG, JSON.stringify({ services: [{ name: "ZeroPhase", url: "https://zero.example" }] }));
  process.env.PAGEROAST_ADMIN = "test-key";
  calls.length = 0;
  run.calls.length = 0;
  run.active = 0;
  run.max = 0;
  run.failUrl = "";
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  for (const [key, value] of [
    ["COLLECTOR_CONFIG", before.config],
    ["COLLECTOR_STATE_DIR", before.state],
    ["PAGEROAST_ADMIN", before.key],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

const service = (name: string, url: string, repo?: string): Service => ({
  name,
  url,
  ...(repo ? { repo } : {}),
});

const deploy = (repo: string, at: string): DeployRow => ({ repo, sha: "abc", at });

describe("which services are due a re-roast", () => {
  const page = "https://zero.example";
  const roastAt = Date.parse("2026-12-01T09:00:00Z");

  it("returns a service whose deploy is newer than its roast", () => {
    const due = mod.dueRoasts(
      [service("ZeroPhase", page)],
      [deploy("dividendsolo/zero-phase", "2026-12-01T10:00:00Z")],
      { [page]: { at: roastAt, model: "m", text: "t" } },
    );
    expect(due.map((s) => s.name)).toEqual(["ZeroPhase"]);
  });

  it("skips one whose roast is newer than its deploy", () => {
    const due = mod.dueRoasts(
      [service("ZeroPhase", page)],
      [deploy("dividendsolo/zero-phase", "2026-12-01T08:00:00Z")],
      { [page]: { at: roastAt, model: "m", text: "t" } },
    );
    expect(due).toEqual([]);
  });

  it("picks a never-roasted deployed service", () => {
    const due = mod.dueRoasts(
      [service("ZeroPhase", page)],
      [deploy("dividendsolo/zero-phase", "2026-11-01T10:00:00Z")],
      {} as FullRoasts,
    );
    expect(due.map((s) => s.name)).toEqual(["ZeroPhase"]);
  });

  it("skips a never-roasted service with no deploy", () => {
    const due = mod.dueRoasts([service("ZeroPhase", page)], [], {} as FullRoasts);
    expect(due).toEqual([]);
  });

  it("matches ZeroPhase to dividendsolo/zero-phase by normalized name", () => {
    const due = mod.dueRoasts(
      [service("Zero Phase", page)],
      [deploy("dividendsolo/zero-phase", "2026-12-01T10:00:00Z")],
      {} as FullRoasts,
    );
    expect(due.map((s) => s.name)).toEqual(["Zero Phase"]);
  });

  it("honors an explicit repo over the service name", () => {
    const explicit = service("ZeroPhase", page, "acme/site");
    expect(
      mod.dueRoasts([explicit], [deploy("other/site", "2026-12-01T10:00:00Z")], {} as FullRoasts).map((s) => s.name),
    ).toEqual([]);
    expect(
      mod.dueRoasts([explicit], [deploy("site", "2026-12-01T10:00:00Z")], {} as FullRoasts).map((s) => s.name),
    ).toEqual(["ZeroPhase"]);
  });

  it("uses the latest deploy when several match", () => {
    const due = mod.dueRoasts(
      [service("ZeroPhase", page)],
      [
        deploy("dividendsolo/zero-phase", "2026-12-01T08:00:00Z"),
        deploy("dividendsolo/zero-phase", "2026-12-01T10:00:00Z"),
      ],
      { [page]: { at: roastAt, model: "m", text: "t" } },
    );
    expect(due.map((s) => s.name)).toEqual(["ZeroPhase"]);
  });
});

describe("a page is roasted at most once a day", () => {
  const page = "https://zero.example";
  const now = Date.parse("2026-12-02T12:00:00Z");
  const hour = 60 * 60_000;
  const due = (tries: Record<string, { at: number; why: string | null }>) =>
    mod.dueRoasts([service("ZeroPhase", page)], [deploy("zero-phase", "2026-12-02T11:00:00Z")], {}, tries, now).length;

  it("waits a day after the last try, whether it worked or failed", () => {
    expect(due({ [page]: { at: now - 23 * hour, why: null } })).toBe(0);
    expect(due({ [page]: { at: now - 23 * hour, why: "it broke" } })).toBe(0);
    expect(due({ [page]: { at: now - 25 * hour, why: "it broke" } })).toBe(1);
    expect(due({})).toBe(1);
  });
});

describe("the runner", () => {
  const first = service("ZeroPhase", "https://zero.example");
  const second = service("Analytics", "https://analytics.example");

  it("roasts one service at a time with PageRoast's key", async () => {
    await mod.runDueRoasts([first, second]);
    expect(run.calls).toEqual([first.url, second.url]);
    expect(run.max).toBe(1);
    expect(calls.every((c) => c.key === "test-key")).toBe(true);
  });

  it("continues the pass when one roast throws", async () => {
    run.failUrl = first.url;
    await expect(mod.runDueRoasts([first, second])).resolves.toBeUndefined();
    expect(run.calls).toEqual([first.url, second.url]);
  });

  it("roasts nothing and says nothing on an install with no key", async () => {
    delete process.env.PAGEROAST_ADMIN;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await mod.runDueRoasts([first]);
    expect(run.calls).toEqual([]);
    expect(log).not.toHaveBeenCalled();
  });
});
