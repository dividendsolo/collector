import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { DEBUG_PHASES, DEBUG_STEPS_ENV, debugPhase, debugPhaseAt, phaseMark } from "@/lib/debug-phases";
import collectorDebugSteps, { advance, stepText, writeStep } from "@/tools/debug-steps/pi";

const fixes = vi.hoisted(() => ({ data: undefined as any }));
vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return { ...actual, useApi: () => ({ data: fixes.data, mutate: async () => {} }) };
});

const { RowAction } = await import("@/components/dashboard");
const { openDebugSession, openFixPane, openFixes } = await import("@/lib/server/debug-fix");
const { debugSteps } = await import("@/lib/server/debug-steps");

const root = mkdtempSync(path.join(tmpdir(), "collector-debug-steps-"));
const dir = path.join(root, "steps");
mkdirSync(dir, { recursive: true });
const saved = process.env.COLLECTOR_DEBUG_STEPS_DIR;
process.env.COLLECTOR_DEBUG_STEPS_DIR = dir;
afterAll(() => {
  if (saved === undefined) delete process.env.COLLECTOR_DEBUG_STEPS_DIR;
  else process.env.COLLECTOR_DEBUG_STEPS_DIR = saved;
  rmSync(root, { recursive: true, force: true });
});

const KEY = "workmac/01a25b3c";
mkdirSync(path.join(dir, "workmac"), { recursive: true });
const record = (at: number, pid: number = process.pid) =>
  writeFileSync(path.join(dir, `${KEY}.json`), stepText(at, { since: 1, stepSince: 2, pid }));

describe("the six phases one list", () => {
  it("holds the skill's phases in the skill's order", () => {
    expect(DEBUG_PHASES).toEqual([
      "Build a feedback loop",
      "Reproduce + minimise",
      "Hypothesise",
      "Instrument",
      "Fix + regression test",
      "Cleanup",
    ]);
  });

  it("reads a phase by its name, whatever the case and spacing", () => {
    expect(debugPhase("Reproduce + minimise")).toBe("Reproduce + minimise");
    expect(debugPhase("  hypothetical ")).toBeNull();
    expect(debugPhase("instrument")).toBe("Instrument");
    expect(debugPhase("FIX   +  REGRESSION TEST")).toBe("Fix + regression test");
    expect(debugPhaseAt("Cleanup")).toBe(5);
    expect(debugPhaseAt("nonsense")).toBe(-1);
    expect(debugPhaseAt(7)).toBe(-1);
  });

  it("takes the last phase the session names in a reply", () => {
    expect(phaseMark("[phase: Hypothesise]\nthree ranked hypotheses")).toBe("Hypothesise");
    expect(phaseMark("[phase: Hypothesise] then [phase: Instrument]")).toBe("Instrument");
    expect(phaseMark("[phase: hypothesise]")).toBe("Hypothesise");
    expect(phaseMark("[phase: something else]")).toBeNull();
    expect(phaseMark("no marker here")).toBeNull();
  });

  it("never moves a session backwards", () => {
    expect(advance(3, "[phase: Hypothesise]")).toBe(3);
    expect(advance(3, "[phase: Instrument]")).toBe(3);
    expect(advance(2, "[phase: Instrument]")).toBe(3);
    expect(advance(2, "no marker")).toBe(2);
  });

  it("moves the step file on each reply as it lands, before the run ends", () => {
    const file = path.join(root, "run", "steps.json");
    const handlers: Record<string, (event: any) => any> = {};
    const savedPath = process.env[DEBUG_STEPS_ENV];
    process.env[DEBUG_STEPS_ENV] = file;
    try {
      collectorDebugSteps({ on: (event, handler) => (handlers[event] = handler) });
    } finally {
      if (savedPath === undefined) delete process.env[DEBUG_STEPS_ENV];
      else process.env[DEBUG_STEPS_ENV] = savedPath;
    }
    const reply = (text: string) =>
      handlers.message_end({ message: { role: "assistant", content: [{ type: "text", text }] } });
    const step = () => JSON.parse(readFileSync(file, "utf8")).step;
    handlers.before_agent_start({});
    reply("[phase: Build a feedback loop]\nlooking for a loop");
    expect(step()).toBe("Build a feedback loop");
    reply("still building the loop");
    handlers.message_end({ message: { role: "user", content: "[phase: Cleanup]" } });
    expect(step()).toBe("Build a feedback loop");
    reply("[phase: Hypothesise]\nthree ranked hypotheses");
    expect(step()).toBe("Hypothesise");
    reply("Here is what I found");
    expect(step()).toBe("Hypothesise");
  });
});

describe("the step file the session writes", () => {
  it("carries the phase, the list, its place and its own pid", () => {
    expect(JSON.parse(stepText(4, { since: 11, stepSince: 12, pid: 99 }))).toEqual({
      step: "Fix + regression test",
      checks: [...DEBUG_PHASES],
      at: 4,
      pid: 99,
      since: 11,
      stepSince: 12,
    });
  });

  it("is read back while its pid is alive", () => {
    record(3);
    expect(debugSteps(KEY)).toEqual({ checks: [...DEBUG_PHASES], at: 3 });
  });

  it("writes the file where the pane names it, making the folder on the way", () => {
    const target = path.join(dir, "workmac", "nested", "step.json");
    writeStep(target, 5, { since: 1, stepSince: 2, pid: process.pid });
    expect(JSON.parse(readFileSync(target, "utf8")).step).toBe(DEBUG_PHASES[5]);
  });

  it("is no session once its pid is gone, the same rule as the waiting crew", () => {
    record(3, 2147483646);
    expect(debugSteps(KEY)).toBeNull();
  });

  it("is no session with no file, a junk file, or a phase nobody names", () => {
    expect(debugSteps("workmac/never-written")).toBeNull();
    writeFileSync(path.join(dir, "workmac/junk.json"), "{not json");
    expect(debugSteps("workmac/junk")).toBeNull();
    writeFileSync(path.join(dir, "workmac/unnamed.json"), JSON.stringify({ step: "Making coffee", pid: process.pid }));
    expect(debugSteps("workmac/unnamed")).toBeNull();
  });

  it("never reads a key that is not a machine and a job", () => {
    expect(debugSteps("triage/example-org/agent-stack#1")).toBeNull();
    expect(debugSteps("../../etc/passwd")).toBeNull();
    expect(debugSteps("workmac")).toBeNull();
    expect(debugSteps("workmac/01a25b3c/extra")).toBeNull();
  });

  it("never walks out of the step folder through a key of dots", () => {
    writeFileSync(path.join(root, "escape.json"), stepText(4, { since: 1, stepSince: 2, pid: process.pid }));
    expect(debugSteps("../escape")).toBeNull();
    expect(debugSteps("workmac/..")).toBeNull();
  });

  it("reaches an open session through GET /api/debug-fix's own read", async () => {
    record(2);
    const done = ["%7", KEY, "the failed job", ""].join("|");
    const run = async () => ({ ok: true, stdout: `${done}\n`, error: null });
    const open = await openFixes(run as any);
    expect(open[KEY]).toEqual({ pane: "%7", steps: { checks: [...DEBUG_PHASES], at: 2 } });
  });

  it("gives the failed job's pane the step file in its own shell, and no other session one", async () => {
    const calls: string[][] = [];
    const run = async (cmd: string[]) => {
      calls.push(cmd);
      return { ok: true, stdout: "", error: null };
    };
    await openDebugSession(
      { machine: "workmac", ssh: null, local: true },
      { id: "01a25b3c", name: "ui-day" },
      run as any,
    );
    expect(calls[0].join(" ")).toContain(`export COLLECTOR_DEBUG_STEPS='${path.join(dir, `${KEY}.json`)}'`);
    calls.length = 0;
    await openFixPane("triage/example-org/agent-stack#1", "prompt", "triage", "agent-stack #1: triage", run as any);
    expect(calls[0].join(" ")).not.toContain("COLLECTOR_DEBUG_STEPS");
  });
});

const render = (steps?: { checks: string[]; at: number }) => {
  fixes.data = { fixes: { [KEY]: { pane: "%7", ...(steps ? { steps } : {}) } } };
  return renderToStaticMarkup(
    createElement(RowAction, {
      action: { kind: "debug" as const, debug: { machine: "workmac", id: "01a25b3c" }, label: "Debug and fix" },
      done: () => {},
    }),
  );
};

describe("the row", () => {
  it("draws the six phases, the one now marked and the ones before it filled, from the file", () => {
    record(2);
    const steps = debugSteps(KEY);
    const html = render(steps ?? undefined);
    for (const phase of DEBUG_PHASES) expect(html).toContain(phase);
    expect(html.match(/crew-seg done/g)?.length).toBe(2);
    expect(html).toContain("crew-seg now");
    expect(html).toContain("check 3 of 6: Hypothesise");
    expect(html).not.toContain("Open in tmux");
  });

  it("keeps 'Open in tmux' for a pane that writes no file, so a session without the extension still reads", () => {
    expect(render()).toContain("Open in tmux");
    expect(render()).not.toContain("crew-seg");
  });

  it("keeps the close button and the pane in the title", () => {
    const html = render({ checks: [...DEBUG_PHASES], at: 0 });
    expect(html).toContain("Close");
    expect(html).toContain("tmux pane %7");
  });
});
