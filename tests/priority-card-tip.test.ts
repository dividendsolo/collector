import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PriorityRowText } from "@/components/dashboard";
import { PAGE_CSS } from "./page-css";

const row = (x: Record<string, unknown>) => renderToStaticMarkup(createElement(PriorityRowText, { x }));

describe("a card on a Priority tasks row", () => {
  const x = {
    card: { repo: "example-org/beacon", number: 733 },
    lane: "needs-triage",
    title: "Ask an anonymous importer for an email as they leave",
  };

  it("carries the same tooltip Current work and Waiting use", () => {
    const html = row(x);
    expect(html).toContain("card-tip");
    expect(html).toContain('data-repo="beacon"');
    expect(html).toContain('data-card="733"');
  });

  it("never falls back to the browser's own tiny tooltip", () => {
    expect(row(x)).not.toMatch(/\stitle="/);
  });

  it("still smooth scrolls to the card", () => {
    expect(row(x)).toContain("to=");
  });
});

describe("every card in a blocked row", () => {
  it("gets the tooltip too, not just the first", () => {
    const html = row({
      card: { repo: "example-org/collector", number: 144 },
      lane: "blocked",
      blockers: [
        { repo: "example-org/collector", number: 146, lane: "blocked" },
        { repo: "example-org/situation", number: 959, lane: "scheduled" },
      ],
    });
    expect(html).toContain('data-card="146"');
    expect(html).toContain('data-card="959"');
    expect(html.match(/card-tip/g)?.length).toBe(3);
  });
});

describe("a chain of blockers", () => {
  const chained = {
    view: "row-chain",
    level: "warn",
    text: "agent-stack#1003 blocked by agent-stack#1460 → situation#2000",
    card: { repo: "example-org/agent-stack", number: 1003 },
    lane: "blocked",
    chained: true,
    blockers: [
      { repo: "example-org/agent-stack", number: 1460, lane: "needs-info" },
      { repo: "example-org/situation", number: 2000, lane: "needs-info" },
    ],
  };

  it("gives the tooltip to the last card only, the one that blocks the rest", async () => {
    const { PriorityTasksPanel } = await import("@/components/priority-tasks");
    const html = renderToStaticMarkup(
      createElement(PriorityTasksPanel, { rows: [chained] as never, acknowledged: [], ready: true }),
    );
    expect(html).toMatch(/class="row-copy card-tip priority-tasks-card-tip crew-card-tip running-card-tip"[^>]*data-repo="situation"[^>]*data-card="2000"/);
    expect(html.match(/card-jump card-tip/g)).toBeNull();
  });
});

describe("a card referenced in a row's text", () => {
  it("carries the tooltip as well", () => {
    const html = row({
      text: "has a stale branch",
      cardRef: { repo: "example-org/abide", number: 42, lane: "ready" },
    });
    expect(html).toContain('data-card="42"');
    expect(html).toContain("card-tip");
  });
});

describe("a Priority tasks card, which is also a jump link", () => {
  it("keeps the link cursor instead of the tooltip's help cursor", async () => {
    const css = PAGE_CSS;
    expect(css).toMatch(/\.card-jump\.priority-tasks-card-tip \{\s*cursor: pointer;\s*border-bottom: 0;/);
  });
});

describe("the repo the tooltip asks the card API for", () => {
  it("is the short name, which is all /api/card accepts", () => {
    const html = row({ card: { repo: "example-org/beacon", number: 733 }, lane: "needs-triage" });
    expect(html).toContain('data-repo="beacon"');
    expect(html).not.toContain('data-repo="example-org/beacon"');
  });
});

describe("a P0 card's row", () => {
  it("opens the card's tooltip from anywhere on its text, and keeps the row's words as they are", async () => {
    const { PriorityTasksPanel } = await import("@/components/priority-tasks");
    const p0 = {
      view: "row-p0",
      level: "error",
      group: "p0",
      text: "P0: beacon: main fails its checks",
      cardRef: { repo: "beacon", number: 178, lane: "needs-info" },
    };
    const html = renderToStaticMarkup(
      createElement(PriorityTasksPanel, { rows: [p0] as never, acknowledged: [], ready: true }),
    );
    expect(html).toMatch(/class="row-copy card-tip priority-tasks-card-tip crew-card-tip running-card-tip"[^>]*data-repo="beacon"[^>]*data-card="178"/);
    expect(html).toContain("P0: beacon: main fails its checks");
  });
});
