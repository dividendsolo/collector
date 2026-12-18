import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AcknowledgedRow, PriorityRow } from "@/lib/priority";

const source = (file: string) => readFileSync(path.join(process.cwd(), "components", file), "utf8");

describe("a Dashboard panel mounts with its row list, no network", () => {
  it("draws Priority tasks from a typed row list", async () => {
    const { PriorityTasksPanel } = await import("@/components/priority-tasks");
    const rows: PriorityRow[] = [
      { view: "row-1", level: "warn", text: "Hermes gateway is down on workmac", since: 1 },
      { view: "row-2", level: "error", text: "P0: a feature card is stuck", since: 1 },
    ];
    const acknowledged: AcknowledgedRow[] = [
      {
        view: "row-3",
        level: "warn",
        text: "A plan runs low",
        since: 1,
        ack: { key: "plan|nous", next: null },
      },
    ];
    const html = renderToStaticMarkup(createElement(PriorityTasksPanel, { rows, acknowledged, ready: true }));
    expect(html).toContain("Priority tasks");
    expect(html).toContain("Hermes gateway is down on workmac");
    expect(html).toContain("A plan runs low");
    expect(html).toContain("Undo");
  });

  it("draws Waiting on you from a typed row list", async () => {
    const { WaitingPanel } = await import("@/components/waiting");
    const html = renderToStaticMarkup(
      createElement(WaitingPanel, {
        rows: [
          {
            repo: "collector",
            number: 7,
            title: "A card",
            url: "https://github.com/example-org/collector/issues/7",
            lane: "needs-info",
            priority: "P2",
            created: "2026-12-01T00:00:00Z",
            type: "bug",
            checking: false,
          },
        ],
        held: [],
        each: ["needs-info"],
        counts: [],
        p0: 0,
      }),
    );
    expect(html).toContain("Waiting on you");
    expect(html).toContain("collector#7");
  });
});

describe("Waiting on you after a Release", () => {
  const row = (number: number, lane: string) => ({
    repo: "collector",
    number,
    title: `Card ${number}`,
    url: `https://github.com/example-org/collector/issues/${number}`,
    lane,
    priority: "P2",
    created: "2026-12-01T00:00:00Z",
    type: null,
    checking: false,
  });
  const rows = [row(1, "needs-info"), row(2, "needs-manual-qa")];
  const each = ["needs-info", "needs-manual-qa"];

  it("drops the lane button and selects All when the last card of the selected lane is released", async () => {
    const { waitingView } = await import("@/components/waiting");
    const before = waitingView({ each, rows, held: [], gone: new Set(), lane: "needs-manual-qa" });
    expect(before.lanes).toEqual(each);
    expect(before.current).toBe("needs-manual-qa");
    const after = waitingView({ each, rows, held: [], gone: new Set([rows[1].url]), lane: "needs-manual-qa" });
    expect(after.lanes).toEqual(["needs-info"]);
    expect(after.current).toBe("all");
    expect(after.list.map((t) => t.number)).toEqual([1]);
  });

  it("keeps the triage lane while cards the crew has not read are held", async () => {
    const { waitingView } = await import("@/components/waiting");
    const { TRIAGE_LANE } = await import("@/lib/priority");
    const view = waitingView({
      each: [TRIAGE_LANE],
      rows: [],
      held: [row(3, TRIAGE_LANE)],
      gone: new Set(),
      lane: "held",
    });
    expect(view.lanes).toEqual([TRIAGE_LANE]);
    expect(view.current).toBe("held");
  });

  it("draws no button for a lane with no card", async () => {
    const { WaitingPanel } = await import("@/components/waiting");
    const html = renderToStaticMarkup(
      createElement(WaitingPanel, { rows: [rows[0]], each, startLane: "needs-manual-qa" }),
    );
    expect(html).not.toContain("needs-manual-qa <span");
    expect(html).toMatch(/aria-pressed="true">All/);
  });
});

describe("the Dashboard is layout only", () => {
  const dashboard = source("dashboard.tsx");

  it("holds no feed hook of its own", () => {
    expect(dashboard).not.toContain("{ useApi,");
    expect(dashboard).not.toContain("useApi(");
    expect(dashboard).not.toContain("useLive(");
    expect(dashboard).not.toContain("useBriefs(");
  });

  it("keeps the layout and the order of the panels", () => {
    expect(dashboard).toMatch(/<div className="pair">\s*<PriorityTasks \/>\s*<CrewPanel \/>\s*<\/div>/);
    expect(dashboard).toMatch(/<div className="pair work-pair">\s*<CurrentWork \/>\s*<Waiting \/>\s*<\/div>/);
    expect(dashboard).toMatch(/<div className="pair fit-first">\s*<AiUsage \/>\s*<ServiceHealth \/>\s*<\/div>/);
  });
});
