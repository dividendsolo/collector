import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FLOW_STATUSES } from "@/lib/flow";
import { statusMeaning, waitingTip } from "@/lib/waiting-tip";
import { PAGE_CSS } from "./page-css";

const live = vi.hoisted(() => ({ data: null as any }));
vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return { ...actual, useLive: () => live.data, useApi: () => ({ data: undefined, mutate: async () => {} }) };
});

const { Waiting } = await import("@/components/dashboard");

const ticket = (over: Record<string, unknown> = {}) => ({
  repo: "situation",
  number: 802,
  title: "a card title",
  url: "https://github.com/example-org/situation/issues/802",
  lane: "ready-for-human",
  priority: "P2",
  type: "bug",
  labels: [],
  created: "2026-12-01T00:00:00Z",
  reason: { text: "account: Grant Zone Cache Rules Edit to the token, for all zones", url: "https://x.test/802" },
  ...over,
});

const draw = (tickets: unknown[]) => {
  live.data = {
    state: { at: 0, machines: [] },
    board: {
      tickets: { loaded: true, each: ["ready-for-human", "needs-info"], count: [], working: [], done: [], tickets },
      work: null,
    },
  };
  return renderToStaticMarkup(createElement(Waiting));
};

describe("what a status means", () => {
  it("reads its meaning from the one place the flow page already defines it", () => {
    for (const s of FLOW_STATUSES) expect(statusMeaning(s.id)).toBe(s.tip);
  });

  it("says a human is in the loop for ready-for-human", () => {
    expect(statusMeaning("ready-for-human")).toBe("Requires a human in the loop (HITL)");
  });

  it("has no meaning for a status the flow does not define, rather than inventing one", () => {
    expect(statusMeaning("not-a-status")).toBe("");
  });
});

describe("the hover on a waiting card's status", () => {
  it("carries the meaning of the status and the card's own reason", () => {
    const tip = waitingTip(ticket());
    expect(tip.title).toBe("ready-for-human");
    expect(tip.text).toBe("Requires a human in the loop (HITL)");
    expect(tip.facts).toEqual([["Why", "account: Grant Zone Cache Rules Edit to the token, for all zones"]]);
  });

  it("falls back to the card's title when it carries no reason", () => {
    const tip = waitingTip(ticket({ reason: null, title: "fix the thing" }));
    expect(tip.facts).toEqual([["Why", "fix the thing"]]);
  });

  it("still gives the meaning when there is no reason and no title", () => {
    const tip = waitingTip(ticket({ reason: null, title: "" }));
    expect(tip.text).toBe("Requires a human in the loop (HITL)");
    expect(tip.facts).toEqual([]);
  });

  it("gives a status with no definition its reason anyway", () => {
    const tip = waitingTip(ticket({ lane: "waiting-on-mars", reason: null, title: "t" }));
    expect(tip.title).toBe("waiting-on-mars");
    expect(tip.facts).toEqual([["Why", "t"]]);
  });
});

describe("the Waiting on you table", () => {
  it("has no Reason column: the reason lives in the status hover now", () => {
    const html = draw([ticket()]);
    const headers = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    expect(headers).toEqual(["Status", "Ticket", "Type", "Priority", "Opened"]);
  });

  it("does not print the reason as row text any more: it lives only in the hover", () => {
    const html = draw([ticket()]);
    const outside = html.replace(/data-tip-facts="[^"]*"/g, "");
    expect(outside).not.toContain("Grant Zone Cache Rules Edit");
  });

  it("puts the reason on the status cell, where the owner hovers", () => {
    const html = draw([ticket()]);
    const cell = html.slice(html.indexOf("<td"), html.indexOf("</td>"));
    expect(cell).toContain('data-tip-title="ready-for-human"');
    expect(cell).toContain("Grant Zone Cache Rules Edit");
    expect(cell).toContain("Requires a human in the loop");
  });

  it("keeps the status cell reachable by keyboard, so the hover is not mouse-only", () => {
    const cell = draw([ticket()]).slice(0, 4000);
    expect(cell).toMatch(/<td[^>]*tabindex="0"/i);
  });

  it("keeps every full-width row as wide as the five columns", () => {
    expect(draw([])).toMatch(/colspan="5"/i);
  });
});

describe("the status cell's own affordance", () => {
  const css = PAGE_CSS;
  const rule = (selector: string) => {
    const at = css.indexOf(selector);
    return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
  };

  it("shows the help cursor, so the hover is discoverable", () => {
    expect(rule("  td.waiting-status {")).toMatch(/cursor:\s*help/);
  });

  it("shows a focus ring when reached by keyboard, since the cell is focusable", () => {
    expect(rule("  td.waiting-status:focus-visible {")).toMatch(/box-shadow:\s*var\(--glow\)/);
  });
});
