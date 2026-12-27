import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CardRef } from "@/components/card-link";
import { KindFilter } from "@/components/kind-filter";
import { KINDS, kindOf, kindOfCard, kindsByCard } from "@/lib/kinds";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

describe("each card's area, from its area field or its area: label", () => {
  it("knows the seven areas, each with its name and its colour token", () => {
    expect(KINDS.map((k) => k.key)).toEqual(["seo", "growth", "ui", "security", "infra", "agents", "idea"]);
    for (const k of KINDS) expect(k.name.length).toBeGreaterThan(1);
  });

  it("reads the area from an area: label, and nothing from a card without one", () => {
    expect(kindOf(["P1", "area:seo", "type:enhancement"])).toBe("seo");
    expect(kindOf(["area:bug"])).toBeNull();
    expect(kindOf(["kind:seo"])).toBeNull();
  });

  it("reads the area from the card's own field before its labels", () => {
    expect(kindOfCard({ area: "growth", labels: [] })).toBe("growth");
    expect(kindOfCard({ area: "ui", labels: ["area:growth"] })).toBe("ui");
    expect(kindOfCard({ area: "feature", labels: [] })).toBeNull();
  });

  it("maps a card to its area, from its field or from a label", () => {
    const map = kindsByCard([
      { repo: "example-org/situation", number: 7, area: "growth", labels: [] },
      { repo: "omarchy4mac/omarchy4mac", number: 9, area: null, labels: ["area:agents"] },
      { repo: "example-org/collector", number: 11, area: null, labels: ["P2"] },
    ]);
    expect(map).toEqual({ "situation#7": "growth", "omarchy4mac#9": "agents" });
  });
});

describe("every card row is tinted with its kind's colour", () => {
  it("draws no dot next to a card number", () => {
    const html = renderToStaticMarkup(createElement(CardRef, { repo: "situation", number: 7, kind: "seo" }));
    expect(html).not.toContain("kind-dot");
    expect(html).toContain(">#7<");
  });

  it("colours each kind from a token, and draws the kind's word from the same token", () => {
    for (const k of KINDS) {
      expect(css).toMatch(new RegExp(`\\.kind-${k.key} \\{\\s*--kind: var\\(--[a-z]+\\);`));
    }
    expect(css).toMatch(
      /content: var\(--kind-word\);[^}]*color: color-mix\(in oklch, var\(--kind\) \d+%, transparent\);/,
    );
  });

  it("gives a row no background tint, only the kind's word behind it (the owner, 2026-12-02: the colours are too much)", () => {
    const rules = css.split("}").filter((block) => /\[class\*="kind-"\]/.test(block));
    for (const rule of rules) expect(rule).not.toMatch(/(^|\s|;)background:/);
  });
});

describe("the board feed carries the kinds", () => {
  const board = readFileSync(path.join(process.cwd(), "lib", "server", "board.ts"), "utf8");
  const data = readFileSync(path.join(process.cwd(), "components", "data.tsx"), "utf8");
  it("sends a kind for every card in the board view, and the client keeps it", () => {
    expect(board).toMatch(/kinds: kindsByCard\(/);
    expect(data).toMatch(/kinds: v\.kinds/);
  });
});

describe("pick one kind to work on", () => {
  const cards = [
    { url: "a", kind: "seo" },
    { url: "b", kind: "ui" },
    { url: "c", kind: "seo" },
    { url: "d", kind: null },
  ];
  it("counts the cards of each kind, in the kinds' own order, and leaves out kinds with none", async () => {
    const { kindCounts } = await import("@/lib/kinds");
    expect(kindCounts(cards)).toEqual([
      { key: "seo", name: "SEO and AI answers", short: "SEO", n: 2 },
      { key: "ui", name: "UI and polish", short: "UI", n: 1 },
    ]);
  });
  it("shows only the picked kind, and every card when none is picked", async () => {
    const { byKind } = await import("@/lib/kinds");
    expect(byKind(cards, "seo").map((c) => c.url)).toEqual(["a", "c"]);
    expect(byKind(cards, null)).toHaveLength(4);
  });
});

describe("every card row and P0 row carries its kind", () => {
  const read = (f: string) => readFileSync(path.join(process.cwd(), "components", f), "utf8");
  it("colours the row's left edge on the Tickets table and the Open cards page", () => {
    expect(read("waiting.tsx")).toMatch(
      /<tr\s+key=\{t\.url\}\s+id=\{cardRowId\(fullRepo\(t\), t\.number \?\? 0\)\}\s+className=\{kindClass\(t\.kind\)\}/,
    );
    expect(read("pages.tsx")).toMatch(/<tr key=\{t\.url\} className=\{kindClass\(t\.kind\)\}>/);
  });
  it("offers the kind filter on both tables", () => {
    expect(read("waiting.tsx")).toContain("<KindFilter");
    expect(read("pages.tsx")).toContain("<KindFilter");
  });
  it("tints a P0 row in Priority tasks", async () => {
    const { p0Rows } = await import("@/lib/priority");
    const [row] = p0Rows([
      { priority: "P0", lane: "ready-for-agent", repo: "x", number: 1, title: "t", url: "u", kind: "ui" } as never,
    ]);
    expect((row as { kind?: string }).kind).toBe("ui");
    expect(read("priority-tasks.tsx")).toMatch(
      /className=\{`alert \$\{x\.level\}\$\{x\.kind \? ` kind-\$\{x\.kind\}` : ""\}/,
    );
  });
});

describe("the kind filter is also the colour key", () => {
  it("names each kind on its button, next to its count", () => {
    const html = renderToStaticMarkup(
      createElement(KindFilter, { cards: [{ kind: "seo" }, { kind: "seo" }], kind: null, setKind: () => {} }),
    );
    expect(html).toMatch(/<span class="kind-swatch"[^>]*><\/span>SEO <span class="sub running-sub analytics-sub inbox-sub pages-sub roast-sub services-sub waiting-sub">2<\/span>/);
  });

  it("carries an idea card like every other kind, so the board draws its chip (collector#472)", async () => {
    const { kindClass, kindName } = await import("@/lib/kinds");
    expect(kindName("idea")).toBe("Ideas");
    expect(kindClass("idea")).toBe("kind-idea");
    const html = renderToStaticMarkup(
      createElement(KindFilter, { cards: [{ kind: "idea" }], kind: null, setKind: () => {} }),
    );
    expect(html).toMatch(/<span class="kind-swatch"[^>]*><\/span>Ideas <span class="sub running-sub analytics-sub inbox-sub pages-sub roast-sub services-sub waiting-sub">1<\/span>/);
  });

  it("tints the rows of Current work, Running and Crew by the card they work on", () => {
    const read = (f: string) => readFileSync(path.join(process.cwd(), "components", f), "utf8");
    expect(read("running.tsx").match(/kindClass\(kinds\[/g)?.length).toBe(2);
    expect(read("crew.tsx")).toContain("kindClass(kinds[");
  });
});

describe("each tinted row names its kind in a large faint word", () => {
  const words: Record<string, string> = {
    seo: "SEO",
    growth: "GROWTH",
    ui: "UI",
    security: "SECURITY",
    infra: "INFRA",
    agents: "AGENTS",
    idea: "IDEA",
  };
  it("gives every kind its word", () => {
    for (const [key, word] of Object.entries(words)) {
      expect(css).toMatch(new RegExp(`\\.kind-${key} \\{[^}]*--kind-word: "${word}";`));
    }
  });
  it("draws the word behind the text of the row's main cell, never catching a click; a Priority tasks row draws it in its kind slot", () => {
    const rule = css.match(/tr\[class\*="kind-"\] > td\.wide::after,[^{]*\{([^}]*)\}/);
    expect(rule, "a ::after rule on the main cell").not.toBeNull();
    const body = rule?.[1] ?? "";
    expect(body).toMatch(/content: var\(--kind-word\);/);
    expect(body).toMatch(/text-transform: uppercase;/);
    expect(body).toMatch(/pointer-events: none;/);
    expect(body).toMatch(/z-index: -1;/);
    expect(css).toMatch(/\[class\*="kind-"\] \.kind-col::after \{[^}]*pointer-events: none;/);
  });
});

describe("Current work names the kind in its Status column", () => {
  it("draws the word behind the Status cell, not the task cell", () => {
    expect(css).toMatch(/#current-work tr\[class\*="kind-"\] > td\.status::after/);
    expect(css).toMatch(/#current-work tr\[class\*="kind-"\] > td\.task::after \{\s*content: none;/);
  });
});
