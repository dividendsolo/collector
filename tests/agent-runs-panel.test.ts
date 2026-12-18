import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const swr = vi.hoisted(() => ({ byKey: {} as Record<string, { data?: unknown; error?: Error }> }));
vi.mock("swr", () => ({ default: (key: string) => swr.byKey[key] ?? {}, mutate: vi.fn() }));

const { RecentRuns } = await import("@/components/agents");
const { runRows } = await import("@/lib/runs");

const fixture = JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", "runs.json"), "utf8")) as {
  runs: { file: string; started: number; ended: number; text: string }[];
  lines: { at: number | null; text: string }[];
  machine: string;
};

const KEY = "/api/runs?profile=collector-builder";

function panel(runs: unknown): string {
  swr.byKey = { [KEY]: { data: { profile: "collector-builder", runs } } };
  return renderToStaticMarkup(createElement(RecentRuns, { name: "collector-builder" }));
}

const recorded = () => runRows(fixture.runs, fixture.lines, fixture.machine);

describe("the Recent work panel (collector#264)", () => {
  beforeEach(() => {
    swr.byKey = {};
  });

  it("draws the five columns of a run recorded in a real build log", () => {
    const html = panel(recorded());
    for (const heading of ["When", "Card", "What it did", "Result", "Took"]) expect(html).toContain(heading);
    expect(html).toContain("beacon#562");
    expect(html).toContain("PR opened");
    expect(html).toContain("Merged");
    expect(html).toContain("Stopped after 2 h; card split");
    expect(html).toContain("No report");
  });

  it("links the card cell to the card's own journey", () => {
    expect(panel(recorded())).toContain('href="#/card/beacon/562"');
  });

  it("says so when the profile has no runs", () => {
    const html = panel([]);
    expect(html).toContain("No runs yet.");
    expect(html).not.toContain("beacon#562");
  });

  it("shows the reason when the read failed", () => {
    swr.byKey = { [KEY]: { error: new Error("ssh: connect to host buildbox port 22: timed out") } };
    const html = renderToStaticMarkup(createElement(RecentRuns, { name: "collector-builder" }));
    expect(html).toContain("ssh: connect to host buildbox port 22: timed out");
    expect(html).not.toContain("No runs yet.");
  });
});
