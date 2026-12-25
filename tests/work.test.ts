import { describe, expect, it } from "vitest";
import { type Diff, keepClosed, type Row } from "@/lib/server/board";
import { parseHold } from "@/lib/server/board-source";
import {
  cardState,
  currentWork,
  holdLacksReason,
  holdText,
  holdTip,
  isSession,
  runMachine,
  runName,
  runTime,
  SESSION_MACHINE,
  SESSION_TIME,
  SESSION_TMUX,
  STALE_SECONDS,
  staleness,
  type WorkCard,
  type WorkRun,
} from "@/lib/work";

const WAITING = ["needs-triage", "needs-info", "ready-for-human", "needs-manual-qa"];
const card = (repo: string, number: number, lane: string, extra: Partial<WorkCard> = {}): WorkCard => ({
  repo,
  number,
  title: `T${number}`,
  url: `https://github.com/acme/${repo}/issues/${number}`,
  lane,
  priority: null,
  created: "2026-10-01T00:00:00Z",
  ...extra,
});
const run = (repo: string, n: number, seconds: number): WorkRun => ({
  type: "agent",
  name: "builder",
  kind: "build",
  machine: "m1",
  card: n,
  repo,
  seconds,
});
const hold = (refs: string[]): WorkCard["hold"] => ({
  after: refs.map((ref) => {
    const [repo, number] = ref.startsWith("#") ? ["app", ref.slice(1)] : (ref.split("#") as [string, string]);
    return { ref, url: `https://github.com/acme/${repo}/issues/${number}` };
  }),
  from: null,
  why: null,
});

describe("currentWork", () => {
  it("puts every open card not waiting on the owner on exactly one row", () => {
    const cards = [
      card("app", 1, "scheduled"),
      card("app", 2, "needs-triage"),
      card("app", 3, "code-review"),
      card("app", 4, "ready-for-agent"),
    ];
    const rows = currentWork(cards, [], [], WAITING, 0);
    expect(rows.map((r) => r.card?.number)).toEqual([3, 4, 1]);
  });
  it("drops every card an agent is running, and shows no run of its own (the owner, 2026-12-09)", () => {
    const cards = [card("app", 1, "agent-in-progress"), card("app", 2, "code-review"), card("app", 3, "scheduled")];
    const rows = currentWork(cards, [], [run("app", 1, 60), run("web", 9, 600)], WAITING, 0);
    expect(rows.map((r) => r.card?.number)).toEqual([2, 3]);
    expect(rows.every((r) => r.run === null)).toBe(true);
  });
  it("keeps each status together, in the order the foreman takes them, then priority, then oldest (2026-11-23)", () => {
    const cards = [
      card("quarry", 36, "changes-requested", { priority: "P2" }),
      card("docket", 35, "code-review", { priority: "P1" }),
      card("pointy", 15, "changes-requested", { priority: "P2", created: "2026-09-01T00:00:00Z" }),
      card("app", 7, "agent-in-progress", { priority: "P0" }),
      card("app", 8, "ready-to-merge", { priority: "P2" }),
      card("app", 9, "merging", { priority: "P2" }),
      card("app", 10, "code-review", { priority: "P2" }),
    ];
    expect(currentWork(cards, [], [], WAITING, 0).map((r) => `${r.card?.lane} ${r.card?.number}`)).toEqual([
      "merging 9",
      "ready-to-merge 8",
      "code-review 35",
      "code-review 10",
      "changes-requested 15",
      "changes-requested 36",
      "agent-in-progress 7",
    ]);
  });
  it("orders a group by priority, then oldest", () => {
    const cards = [
      card("app", 1, "scheduled", { created: "2026-10-02T00:00:00Z" }),
      card("app", 2, "scheduled", { priority: "P0", created: "2026-10-03T00:00:00Z" }),
      card("app", 3, "scheduled", { created: "2026-10-01T00:00:00Z" }),
    ];
    expect(currentWork(cards, [], [], WAITING, 0).map((r) => r.card?.number)).toEqual([2, 3, 1]);
  });
  it("marks a card labelled local as worked in a session and puts it with the live work", () => {
    const cards = [card("app", 1, "scheduled"), card("app", 2, "agent-in-progress", { labels: ["local"] })];
    const rows = currentWork(cards, [], [], WAITING, 0);
    expect(rows.map((r) => [r.card?.number, r.local])).toEqual([
      [2, true],
      [1, false],
    ]);
  });
  it("a session card reads session, a claim with no run reads its lane", () => {
    const cards = [
      card("app", 1, "agent-in-progress", { labels: ["local"] }),
      card("app", 2, "agent-in-progress"),
      card("app", 3, "verify-in-progress"),
      card("app", 4, "code-review"),
    ];
    const rows = currentWork(cards, [], [], WAITING, 0);
    expect(rows.map((r) => [r.card?.number, cardState(r)])).toEqual([
      [1, "session"],
      [4, "code-review"],
      [2, "agent-in-progress"],
      [3, "verify-in-progress"],
    ]);
  });
  it("shows stale run data instead of the lane: a page snapshot past its interval, or a machine whose read failed", () => {
    const now = 10_000;
    const cards = [
      card("app", 1, "agent-in-progress", { labels: ["buildbox"] }),
      card("app", 2, "agent-in-progress", { labels: ["workmac"] }),
      card("app", 3, "verify-in-progress"),
      card("app", 4, "code-review", { labels: ["buildbox"] }),
    ];
    const rows = currentWork(cards, [], [], WAITING, 0);
    const fresh = staleness({ at: now - 5, machines: [{ name: "workmac" }, { name: "buildbox" }] }, now);
    expect(rows.map((r) => cardState(r, fresh))).toEqual([
      "code-review",
      "agent-in-progress",
      "agent-in-progress",
      "verify-in-progress",
    ]);

    const page = staleness({ at: now - 180, machines: [{ name: "workmac" }, { name: "buildbox" }] }, now);
    expect(page.page).toBe(180);
    expect(rows.map((r) => cardState(r, page))).toEqual(["code-review", "stale 3 min", "stale 3 min", "stale 3 min"]);

    const buildbox = staleness(
      { at: now - 5, machines: [{ name: "workmac" }, { name: "buildbox", stale: true, read_at: now - 240 }] },
      now,
    );
    expect(buildbox.page).toBeNull();
    expect(rows.map((r) => cardState(r, buildbox))).toEqual([
      "code-review",
      "buildbox stale 4 min",
      "agent-in-progress",
      "buildbox stale 4 min",
    ]);

    const never = staleness({ at: now - 5, machines: [{ name: "buildbox", stale: true, read_at: null }] }, now);
    expect(cardState(rows[1], never)).toBe("buildbox unread");
  });
  it("reads the state of a custom set's statuses too: the working set is a setting now (collector#53)", () => {
    const rows = currentWork(
      [card("app", 1, "review-me"), card("app", 2, "agent-in-progress")],
      [],
      [],
      ["blocked-on-me"],
      0,
    );
    const page = staleness({ at: 10_000 - 180, machines: [] }, 10_000);
    expect(rows.map((r) => cardState(r, page, ["review-me"]))).toEqual(["agent-in-progress", "stale 3 min"]);
    expect(rows.map((r) => cardState(r, page, ["agent-in-progress"]))).toEqual(["stale 3 min", "review-me"]);
  });
  it("calls the page stale only past its interval", () => {
    expect(staleness({ at: 100 }, 100 + STALE_SECONDS).page).toBeNull();
    expect(staleness({ at: 100 }, 101 + STALE_SECONDS).page).toBe(STALE_SECONDS + 1);
    expect(staleness(null, 100).page).toBeNull();
  });
  it("shows a card closed in the last hour as closed, and drops it after the hour", () => {
    const closed = [card("app", 5, "code-review", { closed_at: 1000 })];
    expect(currentWork([], closed, [], WAITING, 1000 + 3599).map((r) => r.state)).toEqual(["closed"]);
    expect(currentWork([], closed, [], WAITING, 1000 + 3601)).toEqual([]);
  });
  it("puts a scheduled card whose blocker is being worked on first in the group, flagged on deck", () => {
    const cards = [
      card("app", 2, "scheduled", { priority: "P0" }),
      card("app", 1, "scheduled", { hold: hold(["#9"]) }),
      card("app", 9, "agent-in-progress"),
    ];
    const rows = currentWork(cards, [], [], WAITING, 0);
    expect(rows.map((r) => r.card?.number)).toEqual([9, 1, 2]);
    expect(rows[1].onDeck).toEqual(["#9"]);
    expect(rows[2].onDeck).toBeUndefined();
  });
  it("puts the cards closed in the last hour between blocked and scheduled (the owner, 2026-12-02)", () => {
    const cards = [card("app", 1, "scheduled"), card("app", 2, "blocked"), card("app", 3, "ready-for-agent")];
    const closed = [card("app", 4, "code-review", { closed_at: 1000 })];
    const rows = currentWork(cards, closed, [], WAITING, 1000);
    expect(rows.map((r) => r.state)).toEqual(["ready-for-agent", "blocked", "closed", "scheduled"]);
  });

  it("shows a blocked card in the waiting group, on deck while its blocker is worked on (2026-11-04)", () => {
    const blockers = [{ ref: "app#9", url: "https://github.com/acme/app/issues/9" }];
    const cards = [
      card("app", 2, "scheduled", { priority: "P0" }),
      card("app", 1, "blocked", { blockers }),
      card("app", 9, "agent-in-progress"),
    ];
    const rows = currentWork(cards, [], [], WAITING, 0);
    expect(rows.map((r) => r.card?.number)).toEqual([9, 1, 2]);
    expect(rows[1].onDeck).toEqual(["app#9"]);
  });
  it("leaves a blocked card off deck when its blocker is not being worked on", () => {
    const blockers = [{ ref: "app#9", url: "https://github.com/acme/app/issues/9" }];
    const cards = [card("app", 1, "blocked", { blockers }), card("app", 9, "ready-for-agent")];
    const rows = currentWork(cards, [], [], WAITING, 0);
    expect(rows.find((r) => r.card?.number === 1)?.onDeck).toBeUndefined();
    expect(rows.map((r) => r.card?.number)).toEqual([9, 1]);
  });
  it("leaves a scheduled card off deck when its blocker is not being worked on", () => {
    const cards = [
      card("app", 2, "scheduled", { priority: "P0" }),
      card("app", 1, "scheduled", { hold: hold(["#9"]) }),
      card("app", 9, "ready-for-agent"),
    ];
    const rows = currentWork(cards, [], [], WAITING, 0);
    expect(rows.filter((r) => r.state === "scheduled").map((r) => r.card?.number)).toEqual([1, 2]);
    expect(rows.every((r) => r.onDeck === undefined)).toBe(true);
  });
  it("orders the scheduled group: waiting on a card first, then dated soonest first, then the rest", () => {
    const from = (day: string): WorkCard["hold"] => ({ after: [], from: day, why: null });
    const cards = [
      card("app", 1, "scheduled", { priority: "P0" }),
      card("app", 2, "scheduled", { hold: from("2026-11-20") }),
      card("app", 3, "scheduled", { hold: from("2026-11-02") }),
      card("app", 4, "scheduled", { hold: hold(["#9"]) }),
      card("app", 5, "scheduled", { hold: from("2026-11-06"), priority: "P0" }),
      card("app", 9, "ready-for-agent"),
    ];
    const rows = currentWork(cards, [], [], WAITING, 0);
    expect(rows.filter((r) => r.state === "scheduled").map((r) => r.card?.number)).toEqual([4, 3, 5, 2, 1]);
  });
  it("counts a live run, a review lane, a session, and another repo's card as a moving blocker", () => {
    const cards = [
      card("app", 1, "scheduled", { hold: hold(["#91"]) }),
      card("app", 2, "scheduled", { hold: hold(["#92"]) }),
      card("app", 3, "scheduled", { hold: hold(["#93"]) }),
      card("app", 4, "scheduled", { hold: hold(["web#94"]) }),
      card("app", 5, "scheduled", { hold: hold(["#95"]) }),
      card("app", 6, "scheduled", { hold: hold(["#96"]) }),
      card("app", 91, "code-review"),
      card("app", 92, "scheduled"),
      card("app", 93, "scheduled", { labels: ["local"] }),
      card("web", 94, "merging"),
      card("app", 96, "scheduled"),
    ];
    const closed = [card("app", 95, "code-review", { closed_at: 1000 })];
    const rows = currentWork(cards, closed, [run("app", 92, 60)], WAITING, 1000);
    const onDeck = rows
      .filter((r) => r.onDeck)
      .sort((a, b) => (a.card?.number ?? 0) - (b.card?.number ?? 0))
      .map((r) => [r.card?.number, r.onDeck]);
    expect(onDeck).toEqual([
      [1, ["#91"]],
      [2, ["#92"]],
      [3, ["#93"]],
      [4, ["web#94"]],
    ]);
    expect(rows.filter((r) => [5, 6].includes(r.card?.number ?? 0)).every((r) => !r.onDeck)).toBe(true);
  });
  it("keeps a card whose blocker an agent is running on deck, though the blocker itself is gone", () => {
    const cards = [
      card("app", 1, "scheduled", { hold: hold(["#9"]) }),
      card("app", 2, "scheduled", { hold: hold(["#9"]), labels: ["local"] }),
      card("app", 3, "scheduled", { hold: hold(["#9"]) }),
      card("app", 9, "agent-in-progress"),
    ];
    const rows = currentWork(cards, [], [run("app", 1, 60), run("app", 9, 600)], WAITING, 0);
    expect(rows.map((r) => r.card?.number)).toEqual([2, 3]);
    expect(rows.filter((r) => r.onDeck).map((r) => r.card?.number)).toEqual([3]);
  });
  it("marks only the ref being worked on when a card waits on several", () => {
    const cards = [
      card("app", 1, "scheduled", { hold: hold(["#9", "web#7"]) }),
      card("app", 9, "scheduled"),
      card("web", 7, "agent-in-progress"),
    ];
    expect(currentWork(cards, [], [], WAITING, 0).find((r) => r.card?.number === 1)?.onDeck).toEqual(["web#7"]);
  });
});

describe("runName", () => {
  it("leaves every run its own name, and an unnamed one unknown", () => {
    expect(runName({ name: "builder", repo: "collector", kind: "build" })).toBe("builder");
    expect(runName({ name: null, repo: "collector", kind: "build" })).toBe("unknown");
  });
  it("names a leftover process after its program and its port, never the work script", () => {
    const leftover: WorkRun = {
      type: "leftover",
      name: "bun start",
      kind: "leftover",
      repo: "collector",
      card: 25,
      machine: "buildbox",
      seconds: 12420,
      port: 4123,
    };
    expect(runName(leftover)).toBe("bun start :4123");
    expect(runName({ name: "next-server", repo: "collector", kind: "leftover" })).toBe("next-server");
    expect(runName(leftover)).not.toContain("foreman");
  });
});

describe("a session row", () => {
  const session: WorkRun = {
    type: "agent",
    name: "Claude Code",
    kind: "session",
    machine: "workmac",
    card: null,
    repo: null,
    seconds: 5400,
  };

  it("reads Machine local, never the machine the session runs on", () => {
    expect(isSession(session)).toBe(true);
    expect(SESSION_MACHINE).toBe("local");
    expect(runMachine(session)).toBe("local");
    expect(runMachine(run("app", 1, 60))).toBe("m1");
  });
  it("reads Running for interactive, not a length that looks like a stuck run", () => {
    expect(SESSION_TIME).toBe("interactive");
    expect(runTime(session)).toBe("interactive");
    expect(runTime(run("app", 1, 5400))).toBe("1 h 30 min");
    expect(runTime({ kind: "build", seconds: 60 })).toBe("1 min");
  });
  it("reads tmux for a session that runs inside tmux (card #37)", () => {
    expect(SESSION_TMUX).toBe("tmux");
    expect(runTime({ ...session, tmux: true })).toBe("tmux");
    expect(runTime({ ...session, tmux: false })).toBe("interactive");
    expect(runTime({ ...session, tmux: null })).toBe("interactive");
  });
  it("keeps its own length for a run that is not a session, tmux marker or not", () => {
    expect(runTime({ kind: "build", seconds: 60, tmux: true })).toBe("1 min");
    expect(runTime(run("app", 1, 60))).toBe("1 min");
  });
});

describe("parseHold", () => {
  const url = "https://github.com/acme/app/issues/7";
  it("reads the Waiting on cards, same repo short and other repos named", () => {
    const h = parseHold("**Waiting on:** #146, acme/web#149 -> ready-for-agent\n\nbody", url);
    expect(h?.after).toEqual([
      { ref: "#146", url: "https://github.com/acme/app/issues/146" },
      { ref: "web#149", url: "https://github.com/acme/web/issues/149" },
    ]);
    expect(holdText(h)).toBe("after #146, web#149");
  });
  it("reads the Not before date", () => {
    const h = parseHold("Not before: 2026-11-01 -> ready-for-human", url);
    expect(h).toEqual({ after: [], from: "2026-11-01", why: null, to: "ready-for-human", time: null });
    expect(holdText(h)).toBe("Nov 1, 2026");
  });
  it("reads the Not before time when the line has one, and the row shows it (collector#271)", () => {
    const h = parseHold("Not before: 2026-11-25 14:05 ET -> ready-for-agent", url);
    expect(h).toEqual({ after: [], from: "2026-11-25", why: null, to: "ready-for-agent", time: "14:05" });
    expect(holdText(h)).toBe("Nov 25, 2026 14:05 ET");
    expect(parseHold("**Not before:** 2026-12-01 09:05 ET", url)?.time).toBe("09:05");
  });
  it("reads a line with no time as none, and the row stays the date alone (collector#271)", () => {
    expect(parseHold("Not before: 2026-11-01 -> ready-for-human", url)?.time).toBeNull();
    expect(parseHold("Not before: soon", url)).toBeNull();
  });
  it("is null with neither line", () => {
    expect(parseHold("just a card", url)).toBeNull();
  });
  it("reads the reason off the same line (collector#50), agent-stack#272's own", () => {
    const h = parseHold(
      "Not before: 2026-11-16 -> ready-for-human (why: the earliest date the proof log can show two weeks green, counted from 2026-11-02)\n\nbody",
      url,
    );
    expect(h).toEqual({
      after: [],
      from: "2026-11-16",
      why: "the earliest date the proof log can show two weeks green, counted from 2026-11-02",
      to: "ready-for-human",
      time: null,
    });
    expect(holdText(h)).toBe("Nov 16, 2026");
  });
  it("reads no reason as none: an older line, and one that only says the status", () => {
    expect(parseHold("Not before: 2026-11-03 -> ready-for-agent", url)?.why).toBeNull();
    expect(parseHold("**Not before:** 2026-11-03 -> ready-for-agent", url)?.why).toBeNull();
    expect(parseHold("**Not before:** 2026-11-03 -> ready-for-agent (why: the owner chose tomorrow)", url)?.why).toBe(
      "the owner chose tomorrow",
    );
  });
});

describe("holdTip", () => {
  const url = "https://github.com/acme/app/issues/7";
  it("carries the reason a scheduled card's date shows on hover", () => {
    const h = parseHold(
      "Not before: 2026-11-03 -> ready-for-human (why: the owner chose to do it in tomorrow's session, 2026-11-02)",
      url,
    );
    expect(holdTip(h)).toEqual({
      title: "Scheduled for Nov 3, 2026",
      text: "the owner chose to do it in tomorrow's session, 2026-11-02",
    });
  });
  it("reads a bare parenthesis on the line as the reason too", () => {
    const h = parseHold("Not before: 2026-11-05 -> ready-for-agent (the owner, 2026-10-29: hold the Show HN)", url);
    expect(holdTip(h)?.text).toBe("the owner, 2026-10-29: hold the Show HN");
  });
  it("says what a card waits for when the card gives no reason", () => {
    expect(holdTip(parseHold("Not before: 2026-11-01 -> ready-for-human", url))?.text).toBe(
      "This card does not say why it waits, so it belongs in needs-info. It waits until Nov 1, 2026, then moves to ready-for-human.",
    );
    expect(holdTip(parseHold("**Waiting on:** #146", url))?.text).toBe("It waits until #146 closes.");
    expect(holdTip(null)).toBeNull();
  });
  it("names the time in the no-reason tip too (collector#271)", () => {
    expect(holdTip(parseHold("Not before: 2026-11-25 14:05 ET -> ready-for-human", url))?.text).toBe(
      "This card does not say why it waits, so it belongs in needs-info. It waits until Nov 25, 2026 14:05 ET, then moves to ready-for-human.",
    );
  });
  it("flags only a dated card with no reason", () => {
    expect(holdLacksReason(parseHold("Not before: 2026-11-01 -> ready-for-human", url))).toBe(true);
    expect(holdLacksReason(parseHold("Not before: 2026-11-01 -> ready-for-human (why: data first)", url))).toBe(false);
    expect(holdLacksReason(parseHold("**Waiting on:** #146", url))).toBe(false);
    expect(holdLacksReason(null)).toBe(false);
  });
});

describe("keepClosed", () => {
  const row = (n: number, lane: string): Row => ({
    repo: "app",
    number: n,
    title: "T",
    url: `https://github.com/acme/app/issues/${n}`,
    lane,
    priority: null,
    created: "2026-10-01T00:00:00Z",
    labels: [],
  });
  const diff = (d: Partial<Diff>): Diff => ({ added: [], removed: [], moved: [], changed: [], ...d });
  it("keeps work cards that leave, not waiting ones, and forgets them after an hour or on return", () => {
    const m = new Map();
    keepClosed(m, diff({ removed: [row(1, "code-review"), row(2, "needs-triage")] }), WAITING, 0);
    expect([...m.keys()]).toEqual(["https://github.com/acme/app/issues/1"]);
    keepClosed(m, diff({ added: [row(1, "code-review")] }), WAITING, 10);
    expect(m.size).toBe(0);
    keepClosed(m, diff({ removed: [row(3, "merging")] }), WAITING, 0);
    keepClosed(m, diff({}), WAITING, 3_600_001);
    expect(m.size).toBe(0);
  });
});

describe("closed today (the owner, 2026-11-10)", () => {
  it("labels a closed row in Current work 'closed in the last hour'", () => {
    expect(cardState({ state: "closed", local: false, run: null })).toBe("closed in the last hour");
  });

  it("turns GitHub's search hits into rows, newest first", async () => {
    const { closedRows } = await import("@/lib/work");
    const items = [
      { html_url: "https://github.com/o/a/issues/3", number: 3, title: "Three", closed_at: "2026-11-10T09:00:00Z" },
      { html_url: "https://github.com/o/b/issues/7", number: 7, title: "Seven", closed_at: "2026-11-10T15:00:00Z" },
      { html_url: "https://github.com/o/a/pull/9", number: 9, title: "A PR", closed_at: "2026-11-10T16:00:00Z" },
    ];
    expect(closedRows(items)).toEqual([
      {
        repo: "o/b",
        number: 7,
        title: "Seven",
        url: "https://github.com/o/b/issues/7",
        closed_at: "2026-11-10T15:00:00Z",
      },
      {
        repo: "o/a",
        number: 3,
        title: "Three",
        url: "https://github.com/o/a/issues/3",
        closed_at: "2026-11-10T09:00:00Z",
      },
    ]);
  });
});
