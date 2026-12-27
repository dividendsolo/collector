import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LiveBoard } from "@/components/data";
import { boardCard, type LiveStateFixture, liveBoard, liveState } from "./fixtures/live-state";
import { PAGE_CSS } from "./page-css";

type LiveData = { state: LiveStateFixture; board: LiveBoard };
const live = vi.hoisted(() => ({ data: null as LiveData | null }));
vi.mock("@/components/data", () => ({ useLive: () => live.data }));

const { CurrentWork } = await import("@/components/running");

const REPO = "acme/app";
const DECK = 12;

const fixture = () => ({
  state: liveState({ at: 0, machines: [] }),
  board: liveBoard({
    work: {
      cards: [
        ...Array.from({ length: DECK }, (_, i) =>
          boardCard({
            repo: REPO,
            number: i + 1,
            title: `Card ${i + 1}`,
            url: `https://github.com/${REPO}/issues/${i + 1}`,
            lane: "agent-in-progress",
            priority: "P2",
            created: "2026-11-01",
            labels: [],
          }),
        ),
        boardCard({
          repo: REPO,
          number: 100,
          title: "Waiting on all of them",
          url: `https://github.com/${REPO}/issues/100`,
          lane: "scheduled",
          priority: "P2",
          created: "2026-11-01",
          labels: [],
          hold: {
            after: Array.from({ length: DECK }, (_, i) => ({
              ref: `#${i + 1}`,
              url: `https://github.com/${REPO}/issues/${i + 1}`,
            })),
            from: null,
            why: null,
            time: null,
          },
        }),
      ],
    },
    tickets: { each: [], working: ["agent-in-progress", "verify-in-progress"] },
  }),
});

const draw = () => {
  live.data = fixture();
  return renderToStaticMarkup(createElement(CurrentWork));
};

const onDeckCell = (html: string) => {
  const cells = [...html.matchAll(/<td class="status running-status">([\s\S]*?)<\/td>/g)].map((m) => m[1]);
  return cells.find((c) => c.includes("on deck")) ?? "";
};

const css = PAGE_CSS;

const rule = (selector: string) => {
  const at = css.indexOf(selector.endsWith("{") ? selector : `${selector} {`);
  if (at < 0) return "";
  return css.slice(at, css.indexOf("}", at));
};

describe("the Current work table's Status column (collector#99)", () => {
  it("draws the refs of a card that waits on many cards in one cell", () => {
    const cell = onDeckCell(draw());
    expect(cell).toContain("on deck");
    for (let i = 1; i <= DECK; i++) expect(cell).toContain(`#${i}</span>`);
  });

  it("caps that cell, so its content wraps inside the cap instead of widening the column", () => {
    const r = rule("#current-work td.running-status");
    expect(r).not.toBe("");
    expect(r).toMatch(/max-width:\s*\d+px/);
    expect(r).toMatch(/white-space:\s*normal/);
  });

  it("breaks lines only between refs, never inside one (review on #100: `darndest#1` / `0,` read as card #1)", () => {
    expect(rule("#current-work td.running-status {")).not.toMatch(/overflow-wrap|word-break/);
    expect(rule("#current-work td.running-status .sub .running-card-tip {")).toMatch(/white-space:\s*nowrap/);
    const cell = onDeckCell(draw());
    expect(cell).toMatch(/<\/span><\/span><span>, <span class="plain running-plain projects-plain services-plain card-tip/); }); it("centres the status, the blocker and the on deck pill on one line, with every other cell of the row", () => {
    expect(onDeckCell(draw())).toMatch(/^<div class="work-state">/);
    expect(rule("  .work-state {")).toMatch(/display: flex;[^}]*align-items: center;/);
    expect(rule("  .work-state .running-plain.running-card-tip {")).toMatch(/display: inline-flex;[^}]*align-items: center;/);
    expect(rule("#current-work tbody td {")).toMatch(/vertical-align: middle/);
  });

  it("draws no kind word behind an on deck pill, which reaches over it", () => {
    expect(rule("#current-work tr:has(.running-pill.deck) > td.running-status::after {")).toMatch(/content: none/);
  });

  it("leaves the panel's own scroll in place: the width is fixed, the scroll bar is not hidden", () => {
    expect(rule(".wrap {")).toMatch(/overflow-x:\s*auto/);
  });
});
