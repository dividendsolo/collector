import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-walk-brief-"));
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");

const OUR_BRIEFS = [
  { name: "Lead Watch" },
  { name: "What Changed" },
  { name: "Emil Watch", skill: "emil-watch" },
  { name: "Lockyer Watch", skill: "lockyer-watch" },
  { name: "Illyism Watch", skill: "illyism-watch" },
];

const BASE = {
  serve_devices: ["100.64.0.7"],
  briefs: [{ name: "Release Watch", skill: "release-watch" }],
};

let tick = Math.floor(Date.now() / 1000);
const writeConfig = (cfg: unknown) => {
  const file = process.env.COLLECTOR_CONFIG as string;
  fs.writeFileSync(file, JSON.stringify(cfg));
  tick += 2;
  fs.utimesSync(file, tick, tick);
};
writeConfig(BASE);

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

import { walkKey, walkPrompt, walkSkill } from "@/lib/briefs";

const panes = vi.hoisted(() => ({
  opened: [] as { key: string; prompt: string; name: string; title: string }[],
  open: {} as any,
}));
vi.mock("@/lib/server/debug-fix", async (real) => ({
  ...(await real<typeof import("@/lib/server/debug-fix")>()),
  openFixPane: async (key: string, prompt: string, name: string, title: string) => {
    panes.opened.push({ key, prompt, name, title });
    return { ok: true, pane: "%9" };
  },
  openFixes: async () => panes.open,
}));

const BRIEF = "2026-12-02T030104Z-release-watch-81742d.md";
const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const PHONE = {
  ...PAGE,
  host: "workmac.tail1234.ts.net",
  "tailscale-user-login": "test-user@example.com",
  "x-forwarded-for": "100.64.0.7",
};
let post: (req: Request) => Promise<Response>;

beforeAll(async () => {
  post = (await import("@/app/api/walk-brief/route")).POST;
});
beforeEach(() => {
  panes.opened = [];
  panes.open = {};
  writeConfig(BASE);
});

const send = (body: unknown, headers: Record<string, string> = PAGE) =>
  post(new Request(`http://${HOST}/api/walk-brief`, { method: "POST", headers, body: JSON.stringify(body) }));

describe("Walk it opens the brief's own skill on that brief (the owner, 2026-12-02)", () => {
  it("reads the skill of each Brief from config.json, and gives none when the config names none", () => {
    expect(walkSkill("Release Watch", [{ name: "Release Watch", skill: "release-watch" }])).toBe("release-watch");
    expect(walkSkill("Release Watch", undefined)).toBeNull();
    expect(walkSkill("Release Watch", [])).toBeNull();
    expect(walkSkill("Release Watch", [{ name: "Release Watch" }])).toBeNull();
    expect(walkSkill("Build Report", [{ name: "Release Watch", skill: "release-watch" }])).toBeNull();
    expect(walkSkill(null, [{ name: "Release Watch", skill: "release-watch" }])).toBeNull();
  });

  it("reads our five Briefs and three skills from a temp config", async () => {
    writeConfig({ briefs: OUR_BRIEFS });
    const { config } = await import("@/lib/server/config");
    expect(OUR_BRIEFS.map((entry) => walkSkill(entry.name, config().briefs))).toEqual([
      null,
      null,
      "emil-watch",
      "lockyer-watch",
      "illyism-watch",
    ]);
  });

  it("with no briefs key, gives no walk skill and refuses the walk with 400", async () => {
    writeConfig({ serve_devices: ["100.64.0.7"] });
    const { config } = await import("@/lib/server/config");
    expect(config().briefs).toBeUndefined();
    expect(walkSkill("Release Watch", config().briefs)).toBeNull();
    const r = await send({ brief: "Release Watch", machine: "buildbox", file: BRIEF });
    expect(r.status).toBe(400);
    expect(panes.opened).toEqual([]);
  });

  it("names the exact brief, so the skill walks the one the owner has open and not the oldest", () => {
    const p = walkPrompt("release-watch", "buildbox", BRIEF);
    expect(p.split("\n")).toHaveLength(1);
    expect(p.startsWith("/skill:release-watch ")).toBe(true);
    expect(p).toContain(`machine=buildbox&file=${BRIEF}`);
    expect(p).toContain("instead of the oldest");
  });

  it("types the skill the way the picked agent reads it: Claude Code takes /name", async () => {
    const setting = process.env.COLLECTOR_AGENT_SETTING as string;
    fs.mkdirSync(path.dirname(setting), { recursive: true });
    fs.writeFileSync(setting, JSON.stringify({ agent: "claude", where: "app:t3" }));
    try {
      expect((await send({ brief: "Release Watch", machine: "buildbox", file: BRIEF })).status).toBe(200);
    } finally {
      fs.rmSync(setting, { force: true });
    }
    expect(panes.opened).toHaveLength(1);
    expect(panes.opened[0].prompt.startsWith("/release-watch ")).toBe(true);
    expect(panes.opened[0].prompt).toContain(`machine=buildbox&file=${BRIEF}`);
    expect(walkPrompt("release-watch", "buildbox", BRIEF, "codex").startsWith("/skill:release-watch ")).toBe(true);
  });

  it("shortens YouTube to YT in the thread's title, so the date fits, and still finds the skill", async () => {
    writeConfig({ briefs: [{ name: "Weekly YouTube Review", skill: "release-watch" }] });
    const file = "2026-12-21T121218Z-weekly-youtube-review-66cfc7.md";
    expect((await send({ brief: "Weekly YouTube Review", machine: "buildbox", file })).status).toBe(200);
    expect(panes.opened[0].title).toBe("Weekly YT Review · Dec 21");
    expect(panes.opened[0].prompt).toContain(`file=${file}`);
  });

  it("dates the thread by the owner's clock, so an evening brief keeps the day in its title", async () => {
    vi.stubEnv("TZ", "America/New_York");
    try {
      await send({ brief: "Release Watch", machine: "buildbox", file: "2026-12-18T032157Z-release-watch-eb5d8e.md" });
      await send({ brief: "Release Watch", machine: "buildbox", file: "2026-12-18T140347Z-release-watch-0e114a.md" });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(panes.opened.map((p) => p.title)).toEqual(["Release Watch · Dec 17", "Release Watch · Dec 18"]);
  });

  it("opens one pane per brief, named for it", async () => {
    vi.stubEnv("TZ", "UTC");
    const r = await send({ brief: "Release Watch", machine: "buildbox", file: BRIEF });
    expect(r.status).toBe(200);
    expect(panes.opened).toEqual([
      {
        key: walkKey("buildbox", BRIEF),
        prompt: walkPrompt("release-watch", "buildbox", BRIEF),
        name: "Release Watch · Dec 2",
        title: "Release Watch · Dec 2",
      },
    ]);
    vi.unstubAllEnvs();
  });

  it("says the walk is already open instead of opening a second pane", async () => {
    panes.open = { [walkKey("buildbox", BRIEF)]: { pane: "%3" } };
    const r = await send({ brief: "Release Watch", machine: "buildbox", file: BRIEF });
    expect(r.status).toBe(409);
    expect(panes.opened).toEqual([]);
  });

  it("refuses a brief config.json gives no skill, a file that is a path, a machine with a space, and the phone", async () => {
    expect((await send({ brief: "Build Report", machine: "buildbox", file: BRIEF })).status).toBe(400);
    expect((await send({ brief: "Release Watch", machine: "buildbox", file: "../x.md" })).status).toBe(400);
    expect((await send({ brief: "Release Watch", machine: "e zio", file: BRIEF })).status).toBe(400);
    expect((await send({ brief: "Release Watch", machine: "buildbox", file: BRIEF }, PHONE)).status).toBe(403);
    expect(panes.opened).toEqual([]);
  });
});

describe("the Open button", () => {
  it("shows when the view says the brief has a walk skill, and on no other brief", async () => {
    const { WalkButton } = await import("@/components/briefs");
    const draw = (walk: boolean | undefined) =>
      renderToStaticMarkup(
        createElement(WalkButton, { walk, brief: "Release Watch", machine: "buildbox", file: BRIEF }),
      );
    expect(draw(true)).toContain(">Open</button>");
    expect(draw(false)).toBe("");
    expect(draw(undefined)).toBe("");
  });
});

describe("the note after Open is pressed", () => {
  it("says where the brief opened, and nothing for a tmux pane id", async () => {
    const { openedNote } = await import("@/components/fixes");
    expect(openedNote("thread")).toBe("Started a new thread in T3 Code");
    expect(openedNote("window")).toBe("Opened in a new window");
    expect(openedNote("%9")).toBe("");
  });
});
