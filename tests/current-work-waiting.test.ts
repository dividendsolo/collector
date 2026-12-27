import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LiveBoard } from "@/components/data";
import type { Running } from "@/lib/snapshot";
import { currentWork } from "@/lib/work";
import { type BoardCard, boardCard, type LiveStateFixture, liveBoard, liveState } from "./fixtures/live-state";
import { machine, runningRow } from "./fixtures/machine-snapshot";
import { PAGE_CSS } from "./page-css";

type LiveData = { state: LiveStateFixture; board: LiveBoard };
const live = vi.hoisted(() => ({ data: null as LiveData | null }));
vi.mock("@/components/data", () => ({ useLive: () => live.data }));

const { CurrentWork } = await import("@/components/running");

const future = Date.now() / 1000 + 600;
const run = (repo: string, card: number, seconds: number, wait = false): Running =>
  runningRow({
    type: wait ? "script" : "agent",
    name: wait ? "foreman.py" : `${repo}-builder`,
    kind: "build",
    repo,
    card,
    seconds,
    ...(wait ? { wait: { on: "GitHub", why: "rate limit", until: future } } : {}),
  });

describe("a waiting run in Current work", () => {
  it("is not a Current work row at all: every run belongs to the Crew panel", () => {
    const rows = currentWork([], [], [run("a", 1, 900), run("b", 2, 30, true), run("c", 3, 600)] as never, []);
    expect(rows).toHaveLength(0);
  });

  const draw = (runs: Running[]) => {
    live.data = {
      state: liveState({ at: 0, machines: [machine({ name: "buildbox", running: runs })] }),
      board: liveBoard({ work: { cards: [] }, tickets: { each: [] } }),
    };
    return renderToStaticMarkup(createElement(CurrentWork));
  };

  it("puts an amber count of the waiting runs in the panel head", () => {
    const html = draw([run("a", 1, 900), run("b", 2, 30, true)]);
    expect(html).toMatch(/<span class="count running-count inbox-count waiting running-waiting"[^>]*>1 waiting<\/span>/);
  });

  it("shows no waiting count while nothing waits", () => {
    expect(draw([run("a", 1, 900)])).not.toContain("waiting</span>");
  });
});

describe("the waiting count's colour", () => {
  const css = PAGE_CSS;

  it("is its own rule, amber, and shares no selector list with another rule", () => {
    const at = css.indexOf("  .running-count.running-waiting {");
    expect(at).toBeGreaterThan(-1);
    expect(css.slice(css.lastIndexOf("\n", at - 2), at).trim()).toMatch(/[{}]$/);
    expect(css.slice(at, css.indexOf("}", at))).toMatch(/color:\s*var\(--amber\)/);
  });
});

describe("an interactive session is not Current work", () => {
  const tmux = (seconds: number): Running =>
    runningRow({ type: "agent", kind: "session", tmux: true, name: "pi", seconds });

  it("is left out entirely, and so is every builder beside it", () => {
    const rows = currentWork([], [], [run("a", 1, 900), run("b", 2, 30, true), tmux(5), run("c", 3, 600)] as never, []);
    expect(rows).toHaveLength(0);
  });

  it("is left out whether or not it runs under tmux", () => {
    const plain = {
      ...runningRow({ type: "agent", kind: "session", name: "pi", seconds: 5 }),
      tmux: false,
    } as unknown as Running;
    const rows = currentWork([], [], [plain, tmux(3)] as never, []);
    expect(rows).toHaveLength(0);
  });
});

describe("a card nobody runs, in Running for", () => {
  const card = (lane: string, since: string) =>
    boardCard({
      repo: "northwind",
      number: 77,
      title: "t",
      url: "https://github.com/example-org/northwind/issues/77",
      lane,
      priority: "P2",
      created: "2026-11-01T00:00:00Z",
      since,
    });
  const drawCards = (cards: BoardCard[]) => {
    live.data = {
      state: liveState({ at: 0, machines: [machine({ name: "buildbox", running: [] })] }),
      board: liveBoard({ work: { cards }, tickets: { each: [] } }),
    };
    return renderToStaticMarkup(createElement(CurrentWork));
  };

  it("says how long it has waited in its status", () => {
    const since = new Date(Date.now() - 90 * 60_000).toISOString();
    const html = drawCards([card("ready-for-agent", since)]);
    expect(html).toMatch(/<td class="num mono running-mono inbox-mono network-mono settings-mono waited long"[^>]*>1 h 30 min<\/td>/);
  });

  it("counts a wait over a day in days and hours", () => {
    const since = new Date(Date.now() - (8 * 24 + 3) * 3600_000 - 20 * 60_000).toISOString();
    expect(drawCards([card("ready-for-agent", since)])).toContain(">8 d 3 h<");
  });

  it("names the status and the time it entered it on hover", () => {
    const since = new Date(Date.now() - 5 * 60_000).toISOString();
    const html = drawCards([card("code-review", since)]);
    expect(html).toMatch(/title="In code-review since [^"]+"/);
  });

  it("leaves agent-in-progress and verify-in-progress to the Crew panel", () => {
    const since = new Date(Date.now() - 5 * 60_000).toISOString();
    for (const lane of ["agent-in-progress", "verify-in-progress"])
      expect(drawCards([card(lane, since)]), lane).not.toContain('class="num mono running-mono inbox-mono network-mono settings-mono waited'); }); }); describe("how a card's wait is coloured and sorted", () => {
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const card = (number: number, lane: string, min: number) =>
    boardCard({
      repo: "northwind",
      number,
      title: "t",
      url: `https://github.com/example-org/northwind/issues/${number}`,
      lane,
      priority: "P2",
      created: "2026-11-01T00:00:00Z",
      since: ago(min),
    });
  const cell = (lane: string, min: number) => {
    live.data = {
      state: liveState({ at: 0, machines: [machine({ name: "buildbox", running: [] })] }),
      board: liveBoard({ work: { cards: [card(1, lane, min)] }, tickets: { each: [] } }),
    };
    return renderToStaticMarkup(createElement(CurrentWork)).match(/<td class="num mono running-mono inbox-mono network-mono settings-mono waited[^"]*"/)?.[0] ?? "";
  };

  it("turns amber past an hour and red past two, where an agent should act", () => {
    for (const lane of ["ready-for-agent", "code-review", "changes-requested"]) {
      expect(cell(lane, 30), lane).toBe('<td class="num mono running-mono inbox-mono network-mono settings-mono waited"');
      expect(cell(lane, 61), lane).toBe('<td class="num mono running-mono inbox-mono network-mono settings-mono waited long"');
      expect(cell(lane, 121), lane).toBe('<td class="num mono running-mono inbox-mono network-mono settings-mono waited stuck"');
    }
  });

  it("turns a blocked card amber past three days and red past seven, so it is not forgotten", () => {
    const day = 24 * 60;
    expect(cell("blocked", 2 * day)).toBe('<td class="num mono running-mono inbox-mono network-mono settings-mono waited"');
    expect(cell("blocked", 3 * day + 1)).toBe('<td class="num mono running-mono inbox-mono network-mono settings-mono waited long"');
    expect(cell("blocked", 7 * day + 1)).toBe('<td class="num mono running-mono inbox-mono network-mono settings-mono waited stuck"');
  });

  it("stays grey however long a card waits where waiting is normal", () => {
    for (const lane of ["scheduled", "needs-info", "ready-for-human", "needs-triage", "needs-manual-qa"])
      expect(cell(lane, 600), lane).toBe('<td class="num mono running-mono inbox-mono network-mono settings-mono waited"');
  });

  it("puts the longest wait first inside a group", () => {
    const rows = currentWork(
      [card(1, "ready-for-agent", 30), card(2, "ready-for-agent", 300), card(3, "ready-for-agent", 90)] as never,
      [],
      [],
      [],
    );
    expect(rows.map((r) => r.card?.number)).toEqual([2, 3, 1]);
  });

  it("puts the longest wait first across the statuses of one group", () => {
    const rows = currentWork([card(1, "code-review", 30), card(2, "needs-manual-qa", 300)] as never, [], [], []);
    expect(rows.map((r) => r.card?.number)).toEqual([2, 1]);
  });
});

describe("the card a blocked card waits on", () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000 - 60_000).toISOString();
  const card = (number: number, lane: string, days: number, extra: Partial<BoardCard> = {}) =>
    boardCard({
      repo: "dividend-solo",
      number,
      title: `card ${number}`,
      url: `https://github.com/example-org/dividend-solo/issues/${number}`,
      lane,
      priority: "P2",
      created: "2026-11-01T00:00:00Z",
      since: ago(days),
      ...extra,
    });
  const draw = (cards: BoardCard[]) => {
    live.data = {
      state: liveState({ at: 0, machines: [machine({ name: "buildbox", running: [] })] }),
      board: liveBoard({ work: { cards }, tickets: { each: [] } }),
    };
    return renderToStaticMarkup(createElement(CurrentWork));
  };
  const blocked = card(144, "blocked", 22, {
    blockers: [
      { ref: "dividend-solo#146", url: "https://github.com/example-org/dividend-solo/issues/146", open: true },
    ],
  });

  it("is a hover, not a link, with its status and how long it has waited", () => {
    const html = draw([blocked, card(146, "ready-for-human", 9)]);
    const by = html.slice(html.indexOf("by\u00a0"), html.indexOf("#146</span>") + 30);
    expect(by).not.toContain("<a ");
    expect(by).toContain('class="repo-mark running-repo-mark analytics-repo-mark card-tip-repo-mark"');
    expect(by).not.toContain(">dividend-solo#146<");
    expect(by).toContain('data-tip-title="dividend-solo#146: card 146"');
    expect(by).toContain(
      `data-tip-facts="${JSON.stringify([
        ["Status", "ready-for-human"],
        ["Waiting", "9 d 0 h"],
      ]).replace(/"/g, "&quot;")}"`,
    );
  });

  it("names the cards that card waits on in turn, when it is blocked too", () => {
    const other = card(146, "blocked", 2, {
      blockers: [{ ref: "analytics#74", url: "https://github.com/example-org/analytics/issues/74", open: true }],
    });
    const html = draw([blocked, other]);
    expect(html).toContain(
      `data-tip-facts="${JSON.stringify([
        ["Status", "blocked"],
        ["Waiting", "2 d 0 h"],
        ["Waits on", "analytics#74"],
      ]).replace(/"/g, "&quot;")}"`,
    );
  });

  it("says when the card it waits on is closed or not on the board", () => {
    const html = draw([blocked]);
    expect(html).toContain(
      `data-tip-facts="${JSON.stringify([["Status", "closed or not on the board"]]).replace(/"/g, "&quot;")}"`,
    );
  });

  it("shows a pull request blocker with PR before its number", () => {
    const pr = card(144, "blocked", 22, {
      blockers: [
        {
          ref: "analytics#4",
          url: "https://github.com/example-org/analytics/pull/4",
          open: true,
        },
      ],
    });
    const html = draw([pr]);
    const start = html.indexOf("by\u00a0");
    const by = html.slice(start, html.indexOf("</a>", start) + 4);
    expect(by).toContain('href="https://github.com/example-org/analytics/pull/4"');
    expect(by).toContain("PR #4");
    expect(by).toContain('aria-label="PR analytics#4"');
  });
});
