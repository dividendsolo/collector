import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_FOCUS, type Focus, focusCaption, focusCards, focusEmptyText, focusLabel } from "@/lib/focus";

const card = (repo: string, kind: string | null, priority: string | null, number = 1) => ({
  repo,
  number,
  kind,
  priority,
  url: `${repo}#${number}`,
});

const focus = (kind: string | null, product: string | null): Focus => ({
  kind,
  product,
  setAt: kind || product ? "2026-12-16T00:00:00.000Z" : null,
});

const cards = [
  card("example-org/one", "ui", "P1", 1),
  card("example-org/one", "seo", "P1", 2),
  card("example-org/two", "seo", "P1", 3),
  card("example-org/two", "ui", "P1", 4),
  card("acme/three", "ui", "P0", 5),
];

describe("the board filters to the focus", () => {
  it("shows every card when no focus is set", () => {
    const view = focusCards(cards, EMPTY_FOCUS());
    expect(view.active).toBe(false);
    expect(view.shown).toEqual(cards);
    expect(view.outside).toEqual([]);
    expect(focusCards(cards, null).shown).toEqual(cards);
  });

  it("shows only cards of the focused kind, with no product filter", () => {
    const view = focusCards(cards, focus("ui", null));
    expect(view.active).toBe(true);
    expect(view.label).toBe("UI and polish");
    expect(view.shown.map((c) => c.number)).toEqual([1, 4, 5]);
    expect(view.outside.map((c) => c.number)).toEqual([2, 3]);
  });

  it("shows only cards of the focused product, with no kind filter", () => {
    const view = focusCards(cards, focus(null, "two"));
    expect(view.label).toBe("two");
    expect(view.shown.map((c) => c.number)).toEqual([3, 4, 5]);
    expect(view.outside.map((c) => c.number)).toEqual([1, 2]);
  });

  it("matches both kind and product when both are set", () => {
    const view = focusCards(cards, focus("seo", "two"));
    expect(view.label).toBe("SEO and AI answers · two");
    expect(view.shown.map((c) => c.number)).toEqual([3, 5]);
    expect(view.outside.map((c) => c.number)).toEqual([1, 2, 4]);
  });

  it("keeps a P0 card outside the focus visible at its position", () => {
    const ranked = [card("acme/three", "ui", "P0", 5), ...cards.slice(0, 4)];
    const view = focusCards(ranked, focus("seo", "two"));
    expect(view.shown.map((c) => c.number)).toEqual([5, 3]);
    expect(view.shown[0].priority).toBe("P0");
    expect(view.outside.map((c) => c.number)).toEqual([1, 2, 4]);
  });

  it("restores the full board when the focus is cleared", () => {
    const focused = focusCards(cards, focus("seo", "two"));
    expect(focused.shown).toHaveLength(2);
    const cleared = focusCards(cards, EMPTY_FOCUS());
    expect(cleared.active).toBe(false);
    expect(cleared.shown).toEqual(cards);
  });

  it("names the active focus and counts the cards waiting outside it when focused work is done", () => {
    const done = cards.slice(0, 4);
    const view = focusCards(done, focus("growth", "two"));
    expect(view.shown).toEqual([]);
    expect(view.outside).toHaveLength(4);
    const text = focusEmptyText(view.label, view.outside.length);
    expect(text).toContain("Growth");
    expect(text).toContain("4 cards wait outside this focus");
    expect(focusEmptyText(focusLabel(focus("seo", null)), 1)).toContain("1 card waits");
  });

  it("says in the panel head that the board is one focus, and how many cards it leaves out", () => {
    expect(focusCaption("Growth · two", 7)).toBe("Only Growth · two · 7 cards outside this focus");
    expect(focusCaption("SEO and AI answers", 1)).toBe("Only SEO and AI answers · 1 card outside this focus");
  });
});

describe("the board component reads the one focus value", () => {
  const source = readFileSync(path.join(process.cwd(), "components", "pages.tsx"), "utf8");

  it("reads /api/focus and filters the open-card board through focusCards", () => {
    expect(source).toMatch(/useApi<Focus>\("\/api\/focus"\)/);
    expect(source).toMatch(/focusCards\(all, focus\)/);
  });

  it("renders the focused empty state with focusEmptyText, and its head caption with focusCaption", () => {
    expect(source).toMatch(/focusEmptyText\(/);
    expect(source).toMatch(/focusCaption\(/);
  });
});
