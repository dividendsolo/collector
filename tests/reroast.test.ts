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

const box = vi.hoisted(() => ({
  roster: [] as string[],
  cards: [] as { title: string }[],
  creates: [] as { repo: string; title: string; body: string; label: string }[],
  comments: [] as { repo: string; number: string; body: string }[],
  statusCalls: [] as string[][],
  next: 100,
}));

vi.mock("@/lib/server/board", () => ({
  readStatusRepos: async () => box.roster,
}));

vi.mock("@/lib/server/gh", () => ({
  ghCli: vi.fn(async (args: string[], opts?: { input?: string }) => {
    if (args[0] === "issue" && args[1] === "create") {
      const repo = args[args.indexOf("-R") + 1];
      const title = args[args.indexOf("--title") + 1];
      const label = args[args.indexOf("--label") + 1];
      box.next++;
      box.creates.push({ repo, title, body: opts?.input ?? "", label });
      return { ok: true, kind: "ok", data: `https://github.com/${repo}/issues/${box.next}`, error: null };
    }
    if (args[0] === "issue" && args[1] === "comment") {
      const at = args.indexOf("-R");
      box.comments.push({ repo: args[at + 1], number: args[at + 2], body: opts?.input ?? "" });
      return { ok: true, kind: "ok", data: "", error: null };
    }
    return { ok: false, kind: "error", data: null, error: `unexpected gh call: ${args.join(" ")}` };
  }),
}));

vi.mock("@/lib/server/run", () => ({
  runText: vi.fn(async (cmd: string[]) => {
    box.statusCalls.push(cmd);
    if (cmd[1] === "list") return { ok: true, stdout: JSON.stringify(box.cards), error: null };
    return { ok: true, stdout: "", error: null };
  }),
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
  box.roster = [];
  box.cards = [];
  box.creates = [];
  box.comments = [];
  box.statusCalls = [];
  box.next = 100;
  fs.rmSync(path.join(dir, "full-roasts.json"), { force: true });
  fs.rmSync(path.join(dir, "roast-tries.json"), { force: true });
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
      {},
      roastAt + 60 * 60_000,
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

  it("returns a service whose last roast is seven days old with no deploy since", () => {
    const now = roastAt + 7 * 24 * 60 * 60_000;
    const due = mod.dueRoasts(
      [service("ZeroPhase", page)],
      [],
      { [page]: { at: roastAt, model: "m", text: "t" } },
      {},
      now,
    );
    expect(due.map((s) => s.name)).toEqual(["ZeroPhase"]);
  });

  it("skips a service whose last roast is six days old with no deploy since", () => {
    const now = roastAt + 6 * 24 * 60 * 60_000;
    const due = mod.dueRoasts(
      [service("ZeroPhase", page)],
      [deploy("dividendsolo/zero-phase", "2026-11-01T10:00:00Z")],
      { [page]: { at: roastAt, model: "m", text: "t" } },
      {},
      now,
    );
    expect(due).toEqual([]);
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

describe("filing cards when a roast scores under 80", () => {
  const page = "https://zero.example";
  const zero = service("ZeroPhase", page);
  const REPO = "dividendsolo/zero-phase";
  const at = Date.parse("2026-12-29T14:00:00Z");
  const report = (score: number) =>
    [
      "## Summary",
      "",
      `**Score: ${score}/100.**`,
      "",
      "Score after the top 3 fixes: 74/100",
      "",
      "## Words to cut",
      "You can cut 4 of this page's 120 words (3%).",
      "",
      '- Cut: "One phrase that can go"',
      "",
      "## Prioritized fix list",
      "",
      "1. **[High] [~30 min]** Rewrite the hero.",
      "2. **[High] [~10 min]** Add the line under the button.",
      "3. **[Med] [~15 min]** Cut the extra button.",
      "4. **[Low] [~5 min]** Do a fourth thing.",
      "",
      "## Fix it with an AI coding agent",
      "",
      "Paste this.",
    ].join("\n");
  const writeEntry = (score: number) =>
    fs.writeFileSync(
      path.join(dir, "full-roasts.json"),
      JSON.stringify({ [page]: { at, model: "pageroast", text: report(score) } }),
    );
  const deploys = [deploy(REPO, "2026-12-01T10:00:00Z")];

  it("files both cards, P1, linked, when a new roast scores under 80", async () => {
    box.roster = [REPO];
    writeEntry(62);
    await mod.runDueRoasts([zero], deploys);
    expect(box.creates.map((c) => c.title)).toEqual([
      "Get the ZeroPhase landing page to 80 or higher on PageRoast (now 62)",
      "Re-roast the ZeroPhase landing page after its roast fixes (was 62)",
    ]);
    const [fix, re] = box.creates;
    expect(fix.repo).toBe(REPO);
    expect(fix.label).toBe("type:enhancement");
    expect(re.repo).toBe(REPO);
    expect(re.label).toBe("type:chore");
    expect(fix.body).toContain("1. **[High] [~30 min]** Rewrite the hero.");
    expect(fix.body).toContain("2. **[High] [~10 min]** Add the line under the button.");
    expect(fix.body).toContain("3. **[Med] [~15 min]** Cut the extra button.");
    expect(fix.body).not.toContain("Do a fourth thing.");
    expect(fix.body).toContain("You can cut 4 of this page's 120 words (3%).");
    expect(fix.body).toContain('- Cut: "One phrase that can go"');
    expect(fix.body).toContain("in the first comment");
    expect(re.body).toContain("No repo change: expected");
    expect(re.body).toContain("Blocked by zero-phase#101");
    expect(re.body).toContain("It was 62/100 on 2026-12-29");
    expect(box.comments).toEqual([
      { repo: REPO, number: "101", body: expect.stringContaining(`PageRoast's full report on ${page} (62/100):`) },
    ]);
    expect(box.comments[0].body).toContain("## Prioritized fix list");
    const moved = box.statusCalls.map((c) => c.slice(1).join(" "));
    expect(moved).toContain(`set ${REPO}#101 ready-for-agent`);
    expect(moved).toContain(`priority ${REPO}#101 P1`);
    expect(moved).toContain(`priority ${REPO}#102 P1`);
    expect(moved).toContain(`set ${REPO}#102 ready-for-agent`);
    expect(moved).toContain(`block ${REPO}#102 --by ${REPO}#101`);
  });

  it("files nothing when the new roast scores 80 or higher", async () => {
    box.roster = [REPO];
    writeEntry(80);
    await mod.runDueRoasts([zero], deploys);
    expect(box.creates).toEqual([]);
    expect(box.comments).toEqual([]);
  });

  it("files nothing when the repo already has an open roast card", async () => {
    box.roster = [REPO];
    box.cards = [{ title: "Get the ZeroPhase landing page to 80 or higher on PageRoast (now 70)" }];
    writeEntry(62);
    await mod.runDueRoasts([zero], deploys);
    expect(box.creates).toEqual([]);
    expect(box.cards.length).toBe(1);
    box.cards = [{ title: "Re-roast the ZeroPhase landing page after its roast fixes (was 70)" }];
    await mod.runDueRoasts([zero], deploys);
    expect(box.creates).toEqual([]);
  });

  it("files nothing when the roast fails", async () => {
    box.roster = [REPO];
    writeEntry(62);
    run.failUrl = zero.url;
    await mod.runDueRoasts([zero], deploys);
    expect(box.creates).toEqual([]);
    expect(box.comments).toEqual([]);
  });

  it("files nothing when the page has no card repo on the roster", async () => {
    box.roster = ["someone/else"];
    writeEntry(62);
    await mod.runDueRoasts([zero], deploys);
    expect(box.creates).toEqual([]);
    box.roster = [REPO];
    await mod.runDueRoasts([service("NoRepo", "https://norepo.example")], []);
    expect(box.creates).toEqual([]);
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
