import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { statusText, TipTitle } from "@/components/card-tip";
import { WaitedTime } from "@/components/running";
import { storeHold } from "@/lib/server/card-store";
import { holdText, scheduledHold, type WorkCard } from "@/lib/work";
import { boardCard, liveBoard } from "./fixtures/live-state";

const url = (number: number) => `#/card/scratch/beacon/${number}`;
const dated = (at: string) => storeHold({ at, status: "ready-for-agent", reason: "the API is not out yet" });
const card = (number: number, lane: string, extra: Partial<WorkCard> = {}): WorkCard => ({
  repo: "beacon",
  number,
  title: `card ${number}`,
  url: url(number),
  lane,
  priority: "P2",
  created: "2026-01-01T00:00:00Z",
  since: "2026-01-01T00:00:00Z",
  ...extra,
});
const by = (...numbers: number[]) => ({ blockers: numbers.map((n) => ({ ref: `beacon#${n}`, url: url(n) })) });
const cell = (one: WorkCard, cards: WorkCard[]) =>
  renderToStaticMarkup(createElement(WaitedTime, { card: one, cards: [one, ...cards] }));

describe("the date a store card is scheduled for", () => {
  it("reads the day, the time, the reason and the next status, and nothing from a card with none", () => {
    expect(dated("2027-03-16T14:05")).toEqual({
      after: [],
      from: "2027-03-16",
      time: "14:05",
      why: "the API is not out yet",
      to: "ready-for-agent",
    });
    expect(holdText(dated("2027-03-16"))).toBe("Mar 16, 2027");
    expect(storeHold(null)).toBeNull();
  });
});

describe("Waiting for, on a scheduled card and the cards it blocks", () => {
  const march = card(1, "scheduled", { hold: dated("2027-03-16") });
  const april = card(2, "scheduled", { hold: dated("2027-04-02") });

  it("shows the date with no day count and no color", () => {
    for (const one of [march, card(3, "blocked", by(1))]) {
      expect(cell(one, [march])).toBe('<td class="num mono running-mono inbox-mono network-mono settings-mono waited">Mar 16, 2027</td>');
    }
  });

  it("shows the latest date of several scheduled blockers, in either order", () => {
    expect(cell(card(3, "blocked", by(1, 2)), [march, april])).toContain("Apr 2, 2027");
    expect(cell(card(3, "blocked", by(2, 1)), [march, april])).toContain("Apr 2, 2027");
  });

  it("follows a chain of blocked cards to the scheduled one", () => {
    expect(cell(card(4, "blocked", by(3)), [card(3, "blocked", by(1)), march])).toContain("Mar 16, 2027");
  });

  it("keeps the day count and the color when anything else blocks the card too", () => {
    const html = cell(card(3, "blocked", by(1, 5)), [march, card(5, "needs-info")]);
    expect(html).toContain("stuck");
    expect(html).not.toContain("2027");
  });

  it("says no date set for a scheduled card with none", () => {
    expect(cell(card(6, "scheduled", { hold: null }), [])).toContain("no date set");
  });

  it("does not loop on two cards that block each other", () => {
    const one = card(7, "blocked", by(8));
    expect(scheduledHold(one, [one, card(8, "blocked", by(7))])).toBeNull();
  });
});

describe("a scheduled card's tooltip", () => {
  const board = liveBoard({
    work: { cards: [boardCard({ repo: "beacon", number: 1, lane: "scheduled", hold: dated("2027-03-16") })] },
  });

  it("puts the date beside the status, in the scheduled pill", () => {
    const label = statusText(board, "scheduled", "scratch/beacon", 1);
    expect(label).toBe("scheduled · Mar 16, 2027");
    const html = renderToStaticMarkup(
      createElement(TipTitle, { title: "Wait", repo: "beacon", status: "scheduled", label }),
    );
    expect(html).toContain(">scheduled · Mar 16, 2027<");
  });

  it("leaves every other status as it is", () => {
    expect(statusText(board, "blocked", "scratch/beacon", 1)).toBe("blocked");
    expect(statusText(board, "scheduled", "scratch/beacon", 99)).toBe("scheduled");
  });
});
