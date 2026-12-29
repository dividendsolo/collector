import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveBoard } from "@/components/data";
import { type BoardTicket, boardTicket, liveBoard } from "./fixtures/live-state";

const page = vi.hoisted(() => ({ board: null as LiveBoard | null }));
vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return {
    ...actual,
    useLive: () => ({ state: null, at: null, down: null, liveClass: "live", tick: () => {}, board: page.board }),
    useApi: () => ({ data: undefined, mutate: async () => {} }),
  };
});

const { Waiting } = await import("@/components/dashboard");

const card = (number: number, lane: string, extra: Partial<BoardTicket> = {}) =>
  boardTicket({ number, title: `Card ${number}`, lane, ...extra });

const boardOf = (tickets: BoardTicket[]) => liveBoard({ tickets: { each: ["needs-triage", "needs-info"], tickets } });

const rowOf = (html: string, number: number) =>
  html.split("<tr").find((r) => r.includes(`id="card-agent-stack-${number}"`)) ?? "";

const buttonWith = (html: string, text: string) => html.split("<button").find((b) => b.includes(text)) ?? "";

const render = (props: { lane?: string } = {}) => renderToStaticMarkup(createElement(Waiting, props));

describe("the needs-triage chip and the cards the crew has not read", () => {
  beforeEach(() => {
    page.board = boardOf([
      card(1, "needs-triage"),
      card(2, "needs-triage", { labels: ["crew-checked"] }),
      card(3, "needs-info"),
    ]);
  });

  it("does not list an unread needs-triage card, lists a crew-checked one, and counts the unread one beside the chip", () => {
    const html = render();
    expect(rowOf(html, 1)).toBe("");
    expect(rowOf(html, 2)).toContain("#2");
    expect(rowOf(html, 3)).toContain("#3");
    expect(html).toContain('aria-label="1 card the waiting crew has not read"');
    expect(html).toContain('>not read <span class="sub waiting-sub">1</span>');
    expect(buttonWith(html, ">All <")).toContain('All <span class="sub waiting-sub">2</span>');
    expect(buttonWith(html, ">needs-triage <")).toContain('needs-triage <span class="sub waiting-sub">1</span>');
  });

  it.each(["local", "interactive-session"])("lists a %s card, which the crew skips, and does not count it", (label) => {
    page.board = boardOf([card(1, "needs-triage"), card(6, "needs-triage", { labels: [label] })]);
    const html = render();
    expect(rowOf(html, 6)).toContain("#6");
    expect(html).toContain('>not read <span class="sub waiting-sub">1</span>');
  });

  it("shows no second count when nothing is held back", () => {
    page.board = boardOf([card(2, "needs-triage", { labels: ["crew-checked"] }), card(3, "needs-info")]);
    const html = render();
    expect(buttonWith(html, 'class="held"')).toBe("");
    expect(html).not.toContain("not read");
  });

  it("keeps a P0 needs-triage card in the list, whatever its labels", () => {
    page.board = boardOf([card(4, "needs-triage", { priority: "P0" }), card(3, "needs-info")]);
    const html = render();
    expect(rowOf(html, 4)).toContain("#4");
    expect(buttonWith(html, 'class="held"')).toBe("");
  });

  it("lists exactly the held-back cards when its count is chosen, each marked as waiting on the crew", () => {
    page.board = boardOf([
      card(1, "needs-triage"),
      card(2, "needs-triage", { labels: ["crew-checked"] }),
      card(5, "needs-triage"),
      card(3, "needs-info"),
    ]);
    const html = render({ lane: "held" });
    expect(rowOf(html, 1)).toContain("waiting on the crew");
    expect(rowOf(html, 5)).toContain("waiting on the crew");
    expect(rowOf(html, 2)).toBe("");
    expect(rowOf(html, 3)).toBe("");
    expect((html.match(/waiting on the crew/g) || []).length).toBe(2);
  });
});
