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
const PROMPT = path.join(dir, "full.md");
const before = {
  config: process.env.COLLECTOR_CONFIG,
  state: process.env.COLLECTOR_STATE_DIR,
  prompt: process.env.COLLECTOR_FULL_PROMPT,
  key: process.env.ANTHROPIC_API_KEY,
};

process.env.COLLECTOR_CONFIG = CONFIG;
process.env.COLLECTOR_STATE_DIR = dir;
process.env.COLLECTOR_FULL_PROMPT = PROMPT;

const calls: { url: string; key: string; system: string }[] = [];
const run = vi.hoisted(() => ({
  active: 0,
  max: 0,
  failUrl: "",
  calls: [] as string[],
}));

vi.mock("@/lib/server/env", async (original) => {
  const actual = await original<typeof import("@/lib/server/env")>();
  return { ...actual, hermesEnv: () => ({}) };
});

vi.mock("@/lib/server/full-roast", async (original) => {
  const actual = await original<typeof import("@/lib/server/full-roast")>();
  return {
    ...actual,
    runFullRoast: vi.fn(async (_cfg: unknown, url: string, key: string, system: string) => {
      run.active++;
      run.max = Math.max(run.max, run.active);
      run.calls.push(url);
      calls.push({ url, key, system });
      await new Promise((resolve) =>
        setTimeout(
          resolve,
          1000 * timingException(0.005, "fake slow program", "runs that overlap show only if each takes time"),
        ),
      );
      run.active--;
      if (url === run.failUrl) throw new Error("model refused");
      return { usage: {} };
    }),
  };
});

type ReroastModule = typeof import("@/lib/server/reroast");

let mod: ReroastModule;

beforeAll(async () => {
  fs.writeFileSync(PROMPT, "# Full teardown prompt");
  mod = await import("@/lib/server/reroast");
});

beforeEach(() => {
  fs.writeFileSync(CONFIG, JSON.stringify({ services: [{ name: "ZeroPhase", url: "https://zero.example" }] }));
  fs.writeFileSync(PROMPT, "# Full teardown prompt");
  process.env.ANTHROPIC_API_KEY = "test-key";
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
    ["COLLECTOR_FULL_PROMPT", before.prompt],
    ["ANTHROPIC_API_KEY", before.key],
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

describe("the runner", () => {
  const first = service("ZeroPhase", "https://zero.example");
  const second = service("Analytics", "https://analytics.example");

  it("roasts one service at a time with the checkout's key and prompt", async () => {
    await mod.runDueRoasts([first, second]);
    expect(run.calls).toEqual([first.url, second.url]);
    expect(run.max).toBe(1);
    expect(calls.every((c) => c.key === "test-key")).toBe(true);
    expect(calls.every((c) => c.system === "# Full teardown prompt")).toBe(true);
  });

  it("continues the pass when one roast throws", async () => {
    run.failUrl = first.url;
    await expect(mod.runDueRoasts([first, second])).resolves.toBeUndefined();
    expect(run.calls).toEqual([first.url, second.url]);
  });

  it("logs one line and skips when there is no key", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(mod.runDueRoasts([first])).resolves.toBeUndefined();
    expect(run.calls).toEqual([]);
    expect(log.mock.calls.flat().join("\n")).toMatch(/\[reroast\].*ANTHROPIC_API_KEY/);
  });

  it("logs one line and skips when nothing names the prompt", async () => {
    delete process.env.COLLECTOR_FULL_PROMPT;
    try {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      await expect(mod.runDueRoasts([first])).resolves.toBeUndefined();
      expect(run.calls).toEqual([]);
      expect(log.mock.calls.flat().join("\n")).toMatch(/\[reroast\].*COLLECTOR_FULL_ROAST_REPO/);
    } finally {
      process.env.COLLECTOR_FULL_PROMPT = PROMPT;
    }
  });
});
