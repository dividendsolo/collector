import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PriorityRowText } from "@/components/dashboard";
import { PROPOSALS_URL, weekWaitRows } from "@/lib/priority";

const NOW = Date.parse("2026-12-15T16:00:00Z") / 1000;
const OLD = "2026-12-07T00:00:00Z";

const blocker = (ref: string, open = true) => ({
  ref,
  url: `https://github.com/example-org/${ref.replace("#", "/issues/")}`,
  open,
});

const card = (number: number, lane: string, blockers: { ref: string; url: string; open: boolean }[] = []) => ({
  repo: "beacon",
  number,
  lane,
  title: `card ${number}`,
  url: `#/card/beacon/${number}`,
  created: OLD,
  blockers,
});

const rowFor = (cards: ReturnType<typeof card>[], number: number) =>
  weekWaitRows(cards, NOW).filter((r) => r.card.number === number)[0];

const html = (row: Parameters<typeof PriorityRowText>[0]["x"]) =>
  renderToStaticMarkup(createElement(PriorityRowText, { x: row }));

describe("a blocked card's Priority tasks row (the owner, 2026-12-15)", () => {
  it("names the card that blocks it, even when that card is not on the board", () => {
    const row = rowFor([card(1001, "blocked", [blocker("beacon#1002")])], 1001);
    expect(row.text).toBe("beacon#1001 blocked by beacon#1002, 8 days on the board");
    expect(html(row)).toContain("blocked by");
    expect(html(row)).toContain('data-card="1002"');
  });

  it("leaves out a card that waits on a client's proposal, until the client answers", () => {
    const proposal = (open: boolean) => ({ ref: "Ada's proposal (waiting)", url: PROPOSALS_URL, open });
    expect(rowFor([card(1001, "blocked", [proposal(true)])], 1001)).toBeUndefined();
    expect(rowFor([card(1001, "blocked", [proposal(false)])], 1001)).toBeDefined();
  });

  it("links the blocker to its own card page", () => {
    const row = rowFor([card(1001, "blocked", [blocker("beacon#1002")])], 1001);
    expect(html(row)).toContain('href="#/card/beacon/1002"');
  });

  it("names both of two open blockers as one bracketed group with commas", () => {
    const row = rowFor([card(1001, "blocked", [blocker("beacon#1002"), blocker("beacon#1003")])], 1001);
    expect(row.text).toBe("beacon#1001 blocked by (beacon#1002, beacon#1003), 8 days on the board");
    const marked = html(row);
    expect(marked).toContain('data-card="1002"');
    expect(marked).toContain('data-card="1003"');
    expect(marked).toContain("chain-group");
    expect(marked).toContain("(");
    expect(marked).toContain(")");
    expect(marked.match(/aria-label="blocked by"/g)).toEqual(['aria-label="blocked by"']);
    expect(marked.match(/→/g)).toEqual(["→"]);
  });

  it("caps a group of four at the first two and counts the rest instead of fading one", () => {
    const row = rowFor(
      [
        card(1001, "blocked", [
          blocker("beacon#1002"),
          blocker("beacon#1003"),
          blocker("beacon#1004"),
          blocker("beacon#1005"),
        ]),
      ],
      1001,
    );
    expect(row.text).toBe("beacon#1001 blocked by (beacon#1002, beacon#1003, +2), 8 days on the board");
    const marked = html(row);
    expect(marked).toContain('data-card="1002"');
    expect(marked).toContain('data-card="1003"');
    expect(marked).toContain("+2");
    expect(marked).not.toContain('data-card="1004"');
    expect(marked).not.toContain('data-card="1005"');
    expect(marked).not.toContain("chain-faded");
    expect(marked.match(/aria-label="blocked by"/g)).toEqual(['aria-label="blocked by"']);
  });

  it("puts each group member's status beside the card it belongs to", () => {
    const row = rowFor(
      [
        card(1001, "blocked", [blocker("beacon#1002"), blocker("beacon#1003")]),
        card(1002, "ready-for-human"),
        card(1003, "needs-info"),
      ],
      1001,
    );
    const marked = html(row);
    expect(marked).toMatch(
      /data-card="1002"[\s\S]*?<span class="sub">ready-for-human<\/span>[\s\S]*?data-card="1003"[\s\S]*?<span class="sub">needs-info<\/span>/,
    );
    expect(marked.match(/aria-label="blocked by"/g)).toEqual(['aria-label="blocked by"']);
  });

  it("puts PR before a pull request number it shows", () => {
    const pull = {
      ref: "analytics#4",
      url: "https://github.com/example-org/analytics/pull/4",
      open: true,
    };
    const row = rowFor([card(1001, "blocked", [pull])], 1001);
    expect(row?.text).toBe("beacon#1001 blocked by PR analytics#4, 8 days on the board");
    const marked = html(row);
    expect(marked).toContain("PR #4");
    expect(marked).toContain('href="https://github.com/example-org/analytics/pull/4"');
    expect(marked).toContain('aria-label="PR analytics#4"');
  });

  it("leaves a blocker that is already closed out", () => {
    const row = rowFor([card(1001, "blocked", [blocker("beacon#1000", false), blocker("beacon#1002")])], 1001);
    expect(row.text).toContain("blocked by beacon#1002");
    expect(row.text).not.toContain("1000");
    expect(html(row)).not.toContain('data-card="1000"');
  });

  it("names every card in a chain of three, with arrows, and the lane of the one that really holds it", () => {
    const row = rowFor(
      [
        card(1001, "blocked", [blocker("beacon#1002")]),
        card(1002, "blocked", [blocker("beacon#1003")]),
        card(1003, "needs-info"),
      ],
      1001,
    );
    expect(row.text).toBe("beacon#1001 blocked by beacon#1002 → beacon#1003 (needs-info), 8 days on the board");
    const marked = html(row);
    expect(marked).toContain('data-card="1002"');
    expect(marked).toContain('data-card="1003"');
    expect(marked).not.toContain("chain-group");
    expect(marked.match(/→/g)).toEqual(["→", "→"]);
    expect(marked.match(/aria-label="blocked by"/g)).toEqual(['aria-label="blocked by"', 'aria-label="blocked by"']);
  });

  it("caps a long chain at two links and fades the one before them into the start", () => {
    const row = rowFor(
      [
        card(1001, "blocked", [blocker("beacon#1002")]),
        card(1002, "blocked", [blocker("beacon#1003")]),
        card(1003, "blocked", [blocker("beacon#1004")]),
        card(1004, "blocked", [blocker("beacon#1005")]),
        card(1005, "needs-info"),
      ],
      1001,
    );
    const marked = html(row);
    expect(marked).toContain("chain-faded");
    expect(marked).toContain('data-card="1003"');
    expect(marked).toContain('data-card="1004"');
    expect(marked).toContain('data-card="1005"');
    expect(marked).not.toContain('data-card="1002"');
  });
});
