import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activeLease,
  forOwner,
  type InboxMessage,
  inboxRows,
  inboxTime,
  isAgent,
  isInboxId,
  isNote,
  keyOf,
  leaseMinutes,
  unhandled,
} from "@/lib/inbox";

import { OWNER } from "@/lib/messages";
import { textsOf } from "./ask";

const ROOT = process.cwd();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-inbox-"));
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
const STATE = path.join(dir, "inbox.json");
fs.writeFileSync(
  process.env.COLLECTOR_CONFIG,
  JSON.stringify({ machines: [{ name: "workmac" }], serve_devices: ["100.64.0.7"] }),
);

const fake = vi.hoisted(() => ({ machines: [] as any[] }));

vi.mock("@/lib/server/machines", () => ({
  snapshot: { get: async () => ({ at: 1_763_000_000, machines: fake.machines }) },
}));

type Handler = (req: Request) => Response | Promise<Response>;
let list: Handler;
let save: Handler;

beforeAll(async () => {
  const route = await import("@/app/api/inbox/route");
  list = route.GET;
  save = route.POST;
});

beforeEach(() => {
  fs.rmSync(STATE, { force: true });
  fake.machines = [];
});

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };

const get = (headers: Record<string, string> = { host: HOST }) =>
  list(new Request(`http://${HOST}/api/inbox`, { headers }));
const post = (body: unknown, headers: Record<string, string> = PAGE) =>
  save(new Request(`http://${HOST}/api/inbox`, { method: "POST", headers, body: JSON.stringify(body) }));

interface Row {
  id: string;
  source: string;
  to: string;
  text: string;
  href: string | null;
  at: number | null;
}

function read(files: Record<string, { content: string }>, env?: NodeJS.ProcessEnv): Row[] {
  const owner = (env?.COLLECTOR_OWNER ?? "owner").trim().toLowerCase() || "owner";
  return JSON.parse(
    execFileSync(
      "python3",
      [path.join(ROOT, "tests", "snapshot-readers.driver.py")],
      {
        cwd: ROOT,
        input: JSON.stringify({ reader: "inbox", args: [textsOf(files), owner] }),
        encoding: "utf8",
      },
    ),
  ).value as Row[];
}

const line = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    at: "2026-11-25T13:16:00Z",
    id: "signal:1",
    source: "deploy-watch",
    text: "deployed situation 4f2a1c",
    href: "https://github.com/example-org/situation/pull/9",
    ...over,
  });
const file = (...lines: string[]) => ({ "inbox/signal.jsonl": { content: `${lines.join("\n")}\n` } });

const at = (iso: string) => Date.parse(iso) / 1000;

describe("collect.py's inbox read", () => {
  it("reads one line as one message, with its id, source, text, link and time", () => {
    expect(read(file(line()))).toEqual([
      {
        id: "signal:1",
        source: "deploy-watch",
        to: "owner",
        text: "deployed situation 4f2a1c",
        href: "https://github.com/example-org/situation/pull/9",
        at: at("2026-11-25T13:16:00Z"),
      },
    ]);
  });

  it("carries the line's own recipient, and reads a line with none as the owner (collector#577)", () => {
    expect(read(file(line({ to: "deploy-watch" })))[0].to).toBe("deploy-watch");
    expect(read(file(line({ to: "build-1" })))[0].to).toBe("build-1");
    expect(read(file(line()))[0].to).toBe("owner");
    expect(read(file(line({ to: "" })))[0].to).toBe("owner");
    expect(read(file(line({ to: 9 })))[0].to).toBe("owner");
  });

  it("reads a line with none as the name the install saved (collector#22)", () => {
    const named = { ...process.env, COLLECTOR_OWNER: "Ada" };
    expect(read(file(line()), named)[0].to).toBe("ada");
    expect(read(file(line({ to: "" })), named)[0].to).toBe("ada");
    expect(read(file(line({ to: "deploy-watch" })), named)[0].to).toBe("deploy-watch");
  });

  it("reads every inbox file, oldest first", () => {
    const other = {
      "inbox/lead-watch.jsonl": {
        content: `${line({ at: "2026-11-25T14:00:00Z", id: "signal:2", text: "4 leads" })}\n`,
      },
    };
    expect(read({ ...file(line()), ...other }).map((r) => r.id)).toEqual(["signal:1", "signal:2"]);
  });

  it("gives a line with no id of its own the same id every read", () => {
    const [first] = read(file(line({ id: undefined })));
    const [again] = read(file(line({ id: undefined })));
    expect(first.id).toBe(again.id);
    expect(first.id).toHaveLength(16);
    const [other] = read(file(line({ id: undefined, text: "something else" })));
    expect(other.id).not.toBe(first.id);
  });

  it("skips a line it cannot read, rather than taking the machine's read down with it", () => {
    const rows = read(file("# a note the writer left", "{ not json", "[1,2]", '{"id":"no-text"}', line()));
    expect(rows.map((r) => r.text)).toEqual(["deployed situation 4f2a1c"]);
  });

  it("keeps only a web address as the link, since the page puts it in an href", () => {
    for (const href of ["javascript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd", "//example.com/x"]) {
      expect(read(file(line({ href })))[0].href).toBeNull();
    }
    expect(read(file(line({ href: "http://example.com/a" })))[0].href).toBe("http://example.com/a");
    expect(read(file(line({ href: undefined })))[0].href).toBeNull();
  });

  it("keeps a line with no readable `at`, and one with no source", () => {
    expect(read(file(line({ at: undefined })))[0]).toMatchObject({ at: null, source: "deploy-watch" });
    expect(read(file(line({ source: undefined })))[0]).toMatchObject({ source: "", at: at("2026-11-25T13:16:00Z") });
  });

  it("keeps the machine's key on a read with no inbox folder at all", () => {
    const out = JSON.parse(execFileSync("python3", ["collect.py"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
    expect(Array.isArray(out.inbox)).toBe(true);
  });
});

describe("the inbox's own rules", () => {
  const row = (over: Partial<InboxMessage> = {}): InboxMessage => ({
    machine: "workmac",
    id: "signal:1",
    source: "deploy-watch",
    to: "owner",
    text: "a message",
    href: null,
    at: 1_763_000_000,
    handled: false,
    by: null,
    note: null,
    handledAt: null,
    lease: null,
    ...over,
  });

  it("puts the unhandled first and the newest first", () => {
    const rows = [
      row({ id: "old", at: 100 }),
      row({ id: "handled-new", at: 400, handled: true }),
      row({ id: "new", at: 300 }),
      row({ id: "handled-old", at: 200, handled: true }),
    ];
    expect(inboxRows(rows).map((r) => r.id)).toEqual(["new", "old", "handled-new", "handled-old"]);
  });

  it("counts what nobody handled yet", () => {
    expect(unhandled([row(), row({ id: "b", handled: true })])).toHaveLength(1);
  });

  it("names one row by its machine and its id", () => {
    expect(keyOf({ machine: "buildbox", id: "signal:9" })).toBe("buildbox/signal:9");
    expect(isInboxId("signal:9")).toBe(true);
    expect(isInboxId("")).toBe(false);
    expect(isInboxId("a\nb")).toBe(false);
    expect(isInboxId("trailing\n")).toBe(false);
    expect(isInboxId("x".repeat(201))).toBe(false);
    expect(isInboxId("signal:café")).toBe(true);
    expect(isInboxId("x".repeat(200))).toBe(true);
    expect(isInboxId(9)).toBe(false);
    expect(isInboxId(undefined)).toBe(false);
  });

  it("shows a time in the viewer's own zone, with the day in front when it was not today", () => {
    expect(inboxTime(null)).toBe("—");
    expect(inboxTime(Math.floor(Date.now() / 1000))).toMatch(/^\d{2}:\d{2}/);
    expect(inboxTime(0)).toMatch(/^[A-Z][a-z]{2} \d/);
  });
});

describe("a message on the page", () => {
  it("shows a line as one unhandled row, and Handled moves it out of unhandled", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    const before = await (await get()).json();
    expect(before.unhandled).toBe(1);
    expect(before.rows.map((r: InboxMessage) => [r.machine, r.id, r.text, r.handled])).toEqual([
      ["workmac", "signal:1", "deployed situation 4f2a1c", false],
    ]);

    const moved = await (await post({ machine: "workmac", id: "signal:1", handled: true })).json();
    expect(moved.unhandled).toBe(0);
    expect(moved.rows.map((r: InboxMessage) => [r.id, r.handled])).toEqual([["signal:1", true]]);
    expect(JSON.parse(fs.readFileSync(STATE, "utf8")).handled["workmac/signal:1"]).toMatchObject({
      by: "You",
      note: "",
    });

    const after = await (await get()).json();
    expect(after.unhandled).toBe(0);
    expect(after.rows[0].handled).toBe(true);
  });

  it("counts only the rows addressed to the owner, and keeps the agents' own rows on the page (collector#577)", async () => {
    fake.machines = [
      {
        name: "workmac",
        inbox: read({
          "inbox/a.jsonl": {
            content: `${line({ id: "signal:1" })}\n${line({
              id: "signal:2",
              at: "2026-11-25T14:00:00Z",
              source: "build-1",
              to: "build-1",
              text: "step 3 of 5",
            })}\n`,
          },
        }),
      },
    ];
    const view = await (await get()).json();
    expect(view.unhandled).toBe(1);
    expect(view.rows.map((r: InboxMessage) => [r.id, r.to])).toEqual([
      ["signal:2", "build-1"],
      ["signal:1", "owner"],
    ]);
  });

  it("keeps Handled per row id, so one row's Handled leaves the other unhandled", async () => {
    fake.machines = [
      {
        name: "workmac",
        inbox: read(file(line(), line({ at: "2026-11-25T14:00:00Z", id: "signal:2", text: "second" }))),
      },
    ];
    await post({ machine: "workmac", id: "signal:1", handled: true });
    const view = await (await get()).json();
    expect(view.rows.map((r: InboxMessage) => [r.id, r.handled])).toEqual([
      ["signal:2", false],
      ["signal:1", true],
    ]);
    expect(view.unhandled).toBe(1);
  });

  it("lets the phone mark a row Handled, the way opening a brief marks it read", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    const phone = {
      host: "workmac.example.ts.net",
      "tailscale-user-login": "owner@example.com",
      "x-forwarded-for": "100.64.0.7",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    };
    const answer = await post({ machine: "workmac", id: "signal:1", handled: true }, phone);
    expect(answer.status).toBe(200);
    expect((await answer.json()).unhandled).toBe(0);
  });

  it("puts a row back in the inbox on Undo", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    await post({ machine: "workmac", id: "signal:1", handled: true });
    const back = await (await post({ machine: "workmac", id: "signal:1", handled: false })).json();
    expect(back.unhandled).toBe(1);
    expect(JSON.parse(fs.readFileSync(STATE, "utf8"))).toEqual({ handled: {}, leases: {} });
  });

  it("reads the same row from another machine as a row of its own", async () => {
    fake.machines = [
      { name: "workmac", inbox: read(file(line())) },
      { name: "buildbox", inbox: read(file(line())) },
    ];
    await post({ machine: "workmac", id: "signal:1", handled: true });
    const view = await (await get()).json();
    expect(view.unhandled).toBe(1);
    expect(view.rows.map((r: InboxMessage) => [r.machine, r.handled])).toEqual([
      ["buildbox", false],
      ["workmac", true],
    ]);
  });

  it("refuses a write that is not one row, and a broken state file rather than overwriting it", async () => {
    expect((await post({ machine: "", id: "signal:1", handled: true })).status).toBe(400);
    expect((await post({ machine: "workmac", id: "signal:1" })).status).toBe(400);
    expect((await post({ machine: "workmac", id: "a\u0000b", handled: true })).status).toBe(400);
    expect((await post({ machine: "workmac", id: "x".repeat(201), handled: true })).status).toBe(400);
    expect((await post({ machine: "workmac", id: "signal:1", handled: "yes" })).status).toBe(400);

    fs.writeFileSync(STATE, "{ not json");
    const refused = await post({ machine: "workmac", id: "signal:1", handled: true });
    expect(refused.status).toBe(409);
    expect((await refused.json()).why).toContain(STATE);
    expect(fs.readFileSync(STATE, "utf8")).toBe("{ not json");
  });

  it("forgets a Handled row once its machine no longer holds it, and keeps one from a machine it could not read", async () => {
    fs.writeFileSync(STATE, JSON.stringify({ handled: ["workmac/gone", "buildbox/signal:7"] }));
    fake.machines = [
      { name: "workmac", inbox: read(file(line())) },
      {
        name: "buildbox",
        local: false,
        error: "ssh: connect to host buildbox port 22: timed out",
        read_at: null,
        stale: true,
      },
    ];
    await post({ machine: "workmac", id: "signal:1", handled: true });
    expect(Object.keys(JSON.parse(fs.readFileSync(STATE, "utf8")).handled)).toEqual([
      "buildbox/signal:7",
      "workmac/signal:1",
    ]);
  });

  it("says so when a machine could not be read, rather than showing an empty inbox", async () => {
    fake.machines = [
      {
        name: "buildbox",
        local: false,
        error: "ssh: connect to host buildbox port 22: timed out",
        read_at: null,
        stale: true,
      },
    ];
    expect((await (await get()).json()).why).toContain("buildbox could not be read");
  });
});

describe("a lease on a row (collector#360)", () => {
  const claim = (over: Record<string, unknown>) => post({ machine: "workmac", id: "signal:1", claim: true, ...over });
  const leased = async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    return JSON.parse(fs.readFileSync(STATE, "utf8"));
  };
  const now = () => Math.floor(Date.now() / 1000);

  it("holds the row for the agent that took it, and refuses another agent's claim and handle", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    const taken = await claim({ agent: "build-1" });
    expect(taken.status).toBe(200);
    const view = await taken.json();
    expect(view.rows[0]).toMatchObject({ machine: "workmac", id: "signal:1", handled: false });
    expect(view.rows[0].lease.agent).toBe("build-1");
    expect(view.rows[0].lease.until).toBeGreaterThan(now());

    const other = await claim({ agent: "build-2" });
    expect(other.status).toBe(409);
    expect((await other.json()).why).toContain("build-1");

    const refused = await post({ machine: "workmac", id: "signal:1", handled: true, agent: "build-2", note: "done" });
    expect(refused.status).toBe(409);
    expect((await refused.json()).why).toContain("build-1");

    const still = await (await get()).json();
    expect(still.rows[0]).toMatchObject({ handled: false, by: null, note: null });
    expect(still.rows[0].lease.agent).toBe("build-1");
  });

  it("renews the lease for the agent that already holds it", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    await claim({ agent: "build-1", minutes: 10 });
    const again = await (await claim({ agent: "build-1", minutes: 60 })).json();
    expect(again.rows[0].lease.agent).toBe("build-1");
    expect(again.rows[0].lease.until - now()).toBeGreaterThan(50 * 60);
  });

  it("marks the row handled by the holder with the note, and drops the lease", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    await claim({ agent: "build-1" });
    const done = await post({
      machine: "workmac",
      id: "signal:1",
      handled: true,
      agent: "build-1",
      note: "deployed situation 4f2a1c",
    });
    expect(done.status).toBe(200);
    const row = (await done.json()).rows[0];
    expect(row).toMatchObject({ handled: true, by: "build-1", note: "deployed situation 4f2a1c", lease: null });
    expect(typeof row.handledAt).toBe("number");
    const state = await leased();
    expect(state.leases).toEqual({});
    expect(state.handled["workmac/signal:1"]).toMatchObject({ by: "build-1", note: "deployed situation 4f2a1c" });
  });

  it("frees the row when a lease is past its until, and reads null", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    fs.writeFileSync(
      STATE,
      JSON.stringify({ handled: {}, leases: { "workmac/signal:1": { agent: "build-1", until: now() - 60 } } }),
    );
    const view = await (await get()).json();
    expect(view.rows[0]).toMatchObject({ handled: false, lease: null });

    const taken = await claim({ agent: "build-2" });
    expect(taken.status).toBe(200);
    expect((await taken.json()).rows[0].lease.agent).toBe("build-2");
    expect((await leased()).leases["workmac/signal:1"].agent).toBe("build-2");
  });

  it("refuses a claim on a row somebody already handled, and names who", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    await post({ machine: "workmac", id: "signal:1", handled: true, agent: "build-1", note: "done" });
    const late = await claim({ agent: "build-2" });
    expect(late.status).toBe(409);
    expect((await late.json()).why).toContain("build-1");
  });

  it("defaults a lease to 30 minutes and caps it at 120", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    const until = async (over: Record<string, unknown>) => {
      const answer = await claim({ agent: "build-1", ...over });
      expect(answer.status).toBe(200);
      return (await answer.json()).rows[0].lease.until - now();
    };
    expect(await until({})).toBeLessThanOrEqual(30 * 60 + 2);
    expect(await until({})).toBeGreaterThan(30 * 60 - 2);
    expect(await until({ minutes: 600 })).toBeLessThanOrEqual(120 * 60 + 2);
    expect(await until({ minutes: 5 })).toBeLessThanOrEqual(5 * 60 + 2);
  });

  it("refuses a claim with no agent, a bad agent, and bad minutes", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    expect((await claim({})).status).toBe(400);
    expect((await claim({ agent: "" })).status).toBe(400);
    expect((await claim({ agent: "x".repeat(65) })).status).toBe(400);
    expect((await claim({ agent: "build\n1" })).status).toBe(400);
    expect((await claim({ agent: "build-1", minutes: 0 })).status).toBe(400);
    expect((await claim({ agent: "build-1", minutes: "30" })).status).toBe(400);
    expect(fs.existsSync(STATE)).toBe(false);
  });

  it("lets one of two agents claiming the same row in the same instant through, and refuses the other", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    const [a, b] = await Promise.all([claim({ agent: "build-1" }), claim({ agent: "build-2" })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const view = await (await get()).json();
    expect(["build-1", "build-2"]).toContain(view.rows[0].lease.agent);
    expect(Object.keys((await leased()).leases)).toEqual(["workmac/signal:1"]);
  });

  it("drops a lease for a row its machine no longer holds, on the next write", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    fs.writeFileSync(
      STATE,
      JSON.stringify({
        handled: {},
        leases: {
          "workmac/gone": { agent: "build-1", until: now() + 600 },
          "workmac/signal:1": { agent: "build-1", until: now() + 600 },
        },
      }),
    );
    await post({ machine: "workmac", id: "signal:1", handled: true, agent: "build-1", note: "done" });
    expect((await leased()).leases).toEqual({});
  });
});

describe("who handled a row (collector#360)", () => {
  it("reads an old file, a list of handled keys, as handled by the owner with no note and no time", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    fs.writeFileSync(STATE, JSON.stringify({ handled: ["workmac/signal:1"] }));
    const view = await (await get()).json();
    expect(view.unhandled).toBe(0);
    expect(view.rows[0]).toMatchObject({ handled: true, by: "You", note: null, handledAt: null, lease: null });
  });

  it("marks a row handled as the owner — the page's own button — and keeps who and when on the wire", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    const view = await (await post({ machine: "workmac", id: "signal:1", handled: true })).json();
    expect(view.rows[0]).toMatchObject({ handled: true, by: "You", note: null });
    expect(typeof view.rows[0].handledAt).toBe("number");
    expect(JSON.parse(fs.readFileSync(STATE, "utf8")).handled["workmac/signal:1"]).toMatchObject({
      by: "You",
      note: "",
    });
  });

  it("refuses a bad note and a bad agent on a handled write", async () => {
    fake.machines = [{ name: "workmac", inbox: read(file(line())) }];
    const write = (over: Record<string, unknown>) =>
      post({ machine: "workmac", id: "signal:1", handled: true, ...over });
    expect((await write({ note: "x".repeat(501) })).status).toBe(400);
    expect((await write({ note: "a\nb" })).status).toBe(400);
    expect((await write({ note: 9 })).status).toBe(400);
    expect((await write({ agent: "x".repeat(65), note: "ok" })).status).toBe(400);
    expect((await write({ agent: "build-1", note: "x".repeat(500) })).status).toBe(200);
  });
});

describe("the lease and the agent name, as rules", () => {
  it("refuses an empty agent, a control character and anything past 64 characters", () => {
    expect(isAgent("build-1")).toBe(true);
    expect(isAgent("x".repeat(64))).toBe(true);
    expect(isAgent("x".repeat(65))).toBe(false);
    expect(isAgent("  ")).toBe(false);
    expect(isAgent("build\u00001")).toBe(false);
    expect(isAgent(9)).toBe(false);
    expect(isAgent(undefined)).toBe(false);
  });

  it("refuses a control character in a note and anything past 500 characters", () => {
    expect(isNote("")).toBe(true);
    expect(isNote("x".repeat(500))).toBe(true);
    expect(isNote("x".repeat(501))).toBe(false);
    expect(isNote("a\nb")).toBe(false);
    expect(isNote("café")).toBe(true);
    expect(isNote(9)).toBe(false);
  });

  it("gives a lease 30 minutes unless the caller says otherwise, and never more than 120", () => {
    expect(leaseMinutes(undefined)).toBe(30);
    expect(leaseMinutes(10)).toBe(10);
    expect(leaseMinutes(120)).toBe(120);
    expect(leaseMinutes(600)).toBe(120);
    expect(leaseMinutes(0)).toBeNull();
    expect(leaseMinutes(-5)).toBeNull();
    expect(leaseMinutes("30")).toBeNull();
    expect(leaseMinutes(Number.NaN)).toBeNull();
  });

  it("reads an expired lease as null", () => {
    expect(activeLease({ agent: "build-1", until: 100 }, 100)).toBeNull();
    expect(activeLease({ agent: "build-1", until: 101 }, 100)).toMatchObject({ agent: "build-1" });
    expect(activeLease(null, 100)).toBeNull();
  });
});

describe("the Inbox counts a row as mine by the owner the page was served (collector#22)", () => {
  it("matches a row's recipient against the name it is given, not the build's own", () => {
    expect(forOwner({ to: "ada" }, "ada")).toBe(true);
    expect(forOwner({ to: "ada" }, "grace")).toBe(false);
    expect(forOwner({ to: "deploy-watch" }, "ada")).toBe(false);
  });

  it("falls back to the owner this process resolved when it is given no name", () => {
    expect(forOwner({ to: OWNER })).toBe(true);
    expect(forOwner({ to: "deploy-watch" })).toBe(false);
  });
});
