import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cardFailed, checkTicket, newTicket, notMoved, notRanked, TICKET_LISTS, ticketRequest } from "@/lib/ticket";

const ROSTER = ["example-org/collector", "example-org/situation"];
const URL_OF = "https://github.com/example-org/collector/issues/240";

const dir = mkdtempSync(join(tmpdir(), "collector-ticket-"));
const configPath = join(dir, "config.json");
writeFileSync(configPath, "{}");
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = configPath;

const calls = vi.hoisted(() => ({
  runText: vi.fn(async (_cmd: string[], _o?: unknown) => ({ ok: true, stdout: "", error: null as string | null })),
  poll: vi.fn(async (_why?: string) => {}),
  roster: vi.fn(async () => ["example-org/collector", "example-org/situation"] as string[] | null),
  rows: [] as { url: string; lane: string; labels?: string[] }[],
}));
vi.mock("@/lib/server/run", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/run")>("@/lib/server/run");
  return { ...actual, runText: calls.runText };
});
vi.mock("@/lib/server/board", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/board")>("@/lib/server/board");
  return { ...actual, poll: calls.poll, readStatusRepos: calls.roster };
});

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  rmSync(dir, { recursive: true, force: true });
});

const ok = (stdout = "") => ({ ok: true, stdout, error: null });
const fail = (error: string) => ({ ok: false, stdout: "", error });

const answer = (cmd: string[]) => {
  if (cmd[0] === "gh") return ok(`${URL_OF}\n`);
  return ok("collector#240 -> needs-triage");
};

const post = async (body: unknown, headers: Record<string, string> = {}) => {
  const { POST } = await import("@/app/api/ticket/route");
  return POST(
    new Request("http://127.0.0.1:4000/api/ticket", {
      method: "POST",
      headers: {
        host: "127.0.0.1:4000",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
};

const good = {
  repo: "example-org/collector",
  title: "Add a card from Collector",
  body: "A button under Waiting on you.",
  type: "enhancement",
  priority: "none",
  status: "needs-triage",
};

describe("the New card form", () => {
  it("defaults to needs-triage and no priority with nothing chosen, on a GitHub repo", () => {
    const d = newTicket();
    expect(d.status).toBe("needs-triage");
    expect(d.priority).toBe("none");
    expect(d.title).toBe("");
    expect(d.area).toBe("");
  });

  it("starts a store card with the priority the store needs and its own lists", () => {
    const d = newTicket("store");
    expect(d.priority).toBe("P2");
    expect(TICKET_LISTS.store).toEqual({
      types: ["bug", "feature", "enhancement", "tech-debt", "chore"],
      priorities: ["P0", "P1", "P2", "P3"],
      areas: ["seo", "growth", "ui", "security", "infra", "agents", "idea"],
    });
    expect(TICKET_LISTS.github).toEqual({
      types: ["bug", "feature", "enhancement", "tech-debt", "chore"],
      priorities: ["none", "P0", "P1", "P2"],
      areas: [],
    });
  });

  it("sends exactly the chosen repo, title, body, type, priority, status and area", () => {
    const sent = ticketRequest({
      repo: "example-org/situation",
      title: "  Map pins drift  ",
      body: "Seen on 3D.",
      type: "feature",
      priority: "P1",
      status: "ready-for-agent",
      area: "ui",
    });
    expect(JSON.parse(sent)).toEqual({
      repo: "example-org/situation",
      title: "Map pins drift",
      body: "Seen on 3D.",
      type: "feature",
      priority: "P1",
      status: "ready-for-agent",
      area: "ui",
    });
  });

  it("names the priority gate on the form before anything is sent", () => {
    const r = checkTicket({ ...good, status: "ready-for-agent" }, ROSTER, "github");
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.why).toMatch(/priority/i);
  });

  it("refuses a type or an area that is not on the list", () => {
    expect(checkTicket({ ...good, type: "security" }, ROSTER, "github")).toMatchObject({
      ok: false,
      why: "The type is one of bug, feature, enhancement, tech-debt, chore.",
    });
    expect(checkTicket({ ...good, type: "tea", area: "ui" }, ROSTER, "store")).toMatchObject({
      ok: false,
      why: "The type is one of bug, feature, enhancement, tech-debt, chore.",
    });
    expect(checkTicket({ ...good, type: "feature", priority: "P2", area: "nowhere" }, ROSTER, "store")).toMatchObject({
      ok: false,
      why: "The area is one of seo, growth, ui, security, infra, agents, idea.",
    });
  });

  it("keeps no area on a GitHub card, whatever the form held", () => {
    const r = checkTicket({ ...good, area: "ui" }, ROSTER, "github");
    expect(r.ok && r.ticket.area).toBe("");
  });
});

describe("a failure is one sentence", () => {
  it("names the store or GitHub step and its reason, never a tool line", () => {
    expect(cardFailed("store", "the card store refused the key (401)")).toBe(
      "The card store did not make the card: the card store refused the key (401).",
    );
    expect(cardFailed("github", "the 'example-org/one' repository has disabled issues")).toBe(
      "GitHub did not make the issue: the 'example-org/one' repository has disabled issues.",
    );
    expect(notMoved("collector#240", "priority gate: set a priority first")).toBe(
      "GitHub made collector#240 but did not move it: priority gate: set a priority first.",
    );
    expect(notRanked("collector#240", "gh refused")).toBe(
      "GitHub made collector#240 but gave it no priority: gh refused.",
    );
  });
});

describe("POST /api/ticket", () => {
  beforeEach(() => {
    calls.runText.mockReset();
    calls.runText.mockImplementation(async (cmd: string[]) => answer(cmd));
    calls.poll.mockClear();
    calls.roster.mockClear();
  });

  it("creates the issue with its type label, moves it, and polls the board", async () => {
    const r = await post({ ...good, priority: "P2", status: "ready-for-agent" });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({ ok: true, url: URL_OF, number: 240 });
    const cmds = calls.runText.mock.calls.map((c) => c[0]);
    expect(cmds[0]).toEqual([
      "gh",
      "issue",
      "create",
      "-R",
      "example-org/collector",
      "--title",
      good.title,
      "--label",
      "type:enhancement",
      "--body-file",
      "-",
    ]);
    expect(calls.runText.mock.calls[0][1]).toMatchObject({ input: good.body });
    expect(cmds[1].slice(-3)).toEqual(["set", "example-org/collector#240", "ready-for-agent"]);
    expect(cmds[2].slice(-3)).toEqual(["priority", "example-org/collector#240", "P2"]);
    expect(calls.poll).toHaveBeenCalledWith("new-ticket");
  });

  it("sets no priority when none was chosen", async () => {
    await post(good);
    const cmds = calls.runText.mock.calls.map((c) => c[0]);
    expect(cmds).toHaveLength(2);
    expect(cmds[1].slice(-3)).toEqual(["set", "example-org/collector#240", "needs-triage"]);
  });

  it.each([
    ["a repo outside the roster", { repo: "someone/else" }],
    ["a type outside the card types", { type: "idea" }],
    ["a status outside the agent-stack statuses", { status: "done-ish" }],
    ["a priority outside P0, P1, P2 and none", { priority: "P3" }],
    ["an empty title", { title: "   " }],
  ])("refuses %s before any command", async (_name, change) => {
    const r = await post({ ...good, ...change });
    expect(r.status).toBe(400);
    expect((await r.json()).ok).toBe(false);
    expect(calls.runText).not.toHaveBeenCalled();
  });

  it("refuses a status past triage with no priority, naming the priority gate, before any gh call", async () => {
    const r = await post({ ...good, status: "ready-for-agent", priority: "none" });
    expect(r.status).toBe(400);
    expect((await r.json()).why).toMatch(/priority/i);
    expect(calls.runText).not.toHaveBeenCalled();
  });

  it("says in one sentence when GitHub cannot make the issue, and makes no card", async () => {
    calls.runText.mockImplementationOnce(async () => fail("could not add label: 'enhancement' not found"));
    const r = await post(good);
    expect(r.status).toBe(502);
    const body = await r.json();
    expect(body.ok).toBe(false);
    expect(body.why).toBe("GitHub did not make the issue: could not add label: 'enhancement' not found.");
    expect(body.url).toBeUndefined();
    expect(calls.runText).toHaveBeenCalledTimes(1);
    expect(calls.poll).not.toHaveBeenCalled();
  });

  it("says the card was made but not moved, with its link, when status set fails", async () => {
    calls.runText.mockImplementation(async (cmd: string[]) =>
      cmd[0] === "gh" ? ok(`${URL_OF}\n`) : fail("priority gate: set a priority first"),
    );
    const r = await post(good);
    expect(r.status).toBe(502);
    const body = await r.json();
    expect(body).toMatchObject({ ok: false, url: URL_OF, number: 240 });
    expect(body.why).toBe(
      "GitHub made example-org/collector#240 but did not move it: priority gate: set a priority first.",
    );
    expect(calls.poll).toHaveBeenCalledWith("new-ticket");
  });

  it("refuses a post from another site", async () => {
    const r = await post(good, { "sec-fetch-site": "cross-site" });
    expect(r.status).toBe(403);
    expect(calls.runText).not.toHaveBeenCalled();
  });

  it("answers the live roster, and no store repos with no store set, on GET", async () => {
    const { GET } = await import("@/app/api/ticket/route");
    const r = await GET(new Request("http://127.0.0.1:4000/api/ticket", { headers: { host: "127.0.0.1:4000" } }));
    expect(await r.json()).toEqual({ repos: ROSTER, storeRepos: [] });
  });
});

describe("the new card in Waiting on you", () => {
  it("is held back for the crew after the poll the route runs, and listed once the crew has read it", async () => {
    const { waitingList, heldBackList, AGENT_STACK_STATUSES, CREW_CHECKED_LABEL } = await import("@/lib/statuses");
    const before = waitingList(calls.rows as any, AGENT_STACK_STATUSES.waiting);
    expect(before.some((t: any) => t.url === URL_OF)).toBe(false);
    calls.poll.mockImplementationOnce(async () => {
      calls.rows.push({ url: URL_OF, lane: "needs-triage" });
    });
    calls.runText.mockImplementation(async (cmd: string[]) => answer(cmd));
    await post(good);
    expect(waitingList(calls.rows as any, AGENT_STACK_STATUSES.waiting).map((t: any) => t.url)).not.toContain(URL_OF);
    expect(heldBackList(calls.rows as any).map((t: any) => t.url)).toContain(URL_OF);
    (calls.rows.find((r) => r.url === URL_OF) as { labels?: string[] }).labels = [CREW_CHECKED_LABEL];
    expect(waitingList(calls.rows as any, AGENT_STACK_STATUSES.waiting).map((t: any) => t.url)).toContain(URL_OF);
  });
});
