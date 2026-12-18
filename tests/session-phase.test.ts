import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const pane = vi.hoisted(() => ({ fixes: null as any }));
vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return {
    ...actual,
    useApi: () => ({ data: pane.fixes ? { fixes: pane.fixes } : undefined, mutate: async () => {} }),
  };
});

const { RowAction } = await import("@/components/dashboard");
const { parseFixes } = await import("@/lib/server/debug-fix");
const { PHASE_TEXT } = await import("@/lib/phase");

const REPO = "example-org/agent-stack";
const KEY = `triage/${REPO}#1`;

const render = (phase?: string) => {
  pane.fixes = { [KEY]: { pane: "%9", card: { repo: REPO, number: 1 }, ...(phase ? { phase } : {}) } };
  return renderToStaticMarkup(
    createElement(RowAction, {
      action: { kind: "debug" as const, debug: { triage: { repo: REPO, number: 1 } }, label: "Triage" },
      done: () => {},
    }),
  );
};

describe("the phase a pane publishes is read off its options", () => {
  it("carries the phase onto the open session", () => {
    expect(parseFixes("%9|triage|triage example-org/agent-stack#1|work\n")).toEqual({
      [KEY]: { pane: "%9", card: { repo: REPO, number: 1 }, phase: "work" },
    });
  });

  it("leaves the phase off a pane that publishes none, so a session without the extension still reads", () => {
    expect(parseFixes("%9|triage|triage example-org/agent-stack#1|\n")[KEY].phase).toBeUndefined();
    expect(parseFixes("%9|triage|triage example-org/agent-stack#1\n")[KEY].phase).toBeUndefined();
  });

  it("ignores a phase the extension never writes, so no junk reaches the row", () => {
    expect(parseFixes("%9|triage|triage example-org/agent-stack#1|<script>\n")[KEY].phase).toBeUndefined();
  });

  it("carries a phase on a pane that is not a triage session too", () => {
    expect(parseFixes("%2|buildbox/abc|Debug and fix · buildbox|wait\n")).toEqual({
      "buildbox/abc": { pane: "%2", phase: "wait" },
    });
  });

  it("asks tmux for the phase option on every read", async () => {
    const real = await vi.importActual<typeof import("@/lib/server/debug-fix")>("@/lib/server/debug-fix");
    const calls: string[][] = [];
    const run = async (cmd: string[]) => {
      calls.push(cmd);
      return { ok: true, stdout: "%9|triage|triage example-org/agent-stack#1|wait\n", error: null };
    };
    const open = await real.openFixes(run as any);
    expect(calls[0].join(" ")).toContain("#{@collector_phase}");
    expect(open[KEY].phase).toBe("wait");
  });
});

describe("a Priority tasks row with an open session", () => {
  it("shows the three phases in the owner's own words", () => {
    expect(PHASE_TEXT).toEqual({ start: "reading the card", work: "triaging", wait: "waiting for you" });
    expect(render("start")).toContain("reading the card");
    expect(render("work")).toContain("triaging");
    expect(render("wait")).toContain("waiting for you");
  });

  it("never says 'Open in tmux' once the session publishes a phase: that told the owner nothing", () => {
    for (const phase of ["start", "work", "wait"]) expect(render(phase)).not.toContain("Open in tmux");
  });

  it("falls back to 'Open in tmux' when no phase is published", () => {
    expect(render()).toContain("Open in tmux");
  });

  it("spins only while the session is doing something, so a waiting row sits still", () => {
    expect(render("start")).toContain("spinner");
    expect(render("work")).toContain("spinner");
    expect(render("wait")).not.toContain("spinner");
  });

  it("names the pane in the title whatever the phase", () => {
    for (const phase of ["start", "work", "wait"]) expect(render(phase)).toContain("tmux pane %9");
  });

  it("keeps the close button on every phase", () => {
    for (const phase of ["start", "work", "wait"]) expect(render(phase)).toContain("Close");
  });
});
