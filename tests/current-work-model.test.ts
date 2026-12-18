import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LiveBoard } from "@/components/data";
import { boardCard, type LiveStateFixture, liveBoard, liveState } from "./fixtures/live-state";
import { machine, runningRow } from "./fixtures/machine-snapshot";

type LiveData = { state: LiveStateFixture; board: LiveBoard };
const live = vi.hoisted(() => ({ data: null as LiveData | null }));
vi.mock("@/components/data", () => ({ useLive: () => live.data }));

const { CurrentWork } = await import("@/components/running");

const draw = () => {
  live.data = {
    state: liveState({
      at: 0,
      machines: [
        machine({
          name: "buildbox",
          running: [
            runningRow({
              type: "agent",
              name: "situation-builder",
              kind: "build",
              model: "deepseek/deepseek-v4.1-flash",
              provider: "nous",
              repo: "situation",
              card: 1317,
              seconds: 120,
            }),
          ],
        }),
      ],
    }),
    board: liveBoard({
      work: {
        cards: [
          boardCard({
            repo: "situation",
            number: 1318,
            title: "Card 1318",
            url: "",
            lane: "ready-for-agent",
            priority: "P2",
            created: "2026-12-03T14:00:00Z",
            labels: [],
            hold: null,
          }),
        ],
      },
      tickets: { each: [], working: ["agent-in-progress"] },
    }),
  };
  return renderToStaticMarkup(createElement(CurrentWork));
};

const headers = (html: string) => [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
const cells = (html: string) =>
  [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((m) => m[1])
    .filter((r) => r.includes("<td"))
    .map((r) => [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1].replace(/<[^>]+>/g, "")));

describe("Current work is cards only (the owner, 2026-12-09)", () => {
  it("has three columns: the model and the machine moved to the Crew panel", () => {
    expect(headers(draw())).toEqual(["Status", "Card", "Waiting for"]);
  });

  it("names no model on a row, since the column is gone", () => {
    expect(draw()).not.toContain("deepseek-v4.1-flash");
  });

  it("shows only the card nobody runs, with three cells", () => {
    const rows = cells(draw());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveLength(3);
  });

  it("drops the card its builder is running, so it shows in the Crew panel only", () => {
    expect(draw()).not.toContain("#1317");
  });
});
