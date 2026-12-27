import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type CrewMachine,
  type CrewRow,
  type CrewState,
  crewRows,
  type FreeCrewRow,
  type IdleCrewRow,
  type PausedCrewRow,
  type UnreachableCrewRow,
  type WaitingCrewRow,
  type WorkingCrewRow,
} from "@/lib/crew";

const NOW = Date.parse("2026-12-09T14:00:00Z");
const FOREMAN = {
  scheduler: "Hermes",
  name: "foreman",
  profile: "default",
  agent: false,
  schedule_raw: "* * * * *",
  last_run_at: "2026-12-09T13:59:00Z",
  next_run_at: "2026-12-09T14:01:00Z",
};
const WAITER = {
  scheduler: "Hermes (waiter)",
  name: "waiter",
  profile: "waiter",
  agent: true,
  schedule_raw: "every 60m",
  last_run_at: "2026-12-09T13:30:00Z",
  next_run_at: "2026-12-09T14:30:00Z",
};
const HELD = {
  slot: "build-1",
  role: "build",
  state: "held",
  repo: "collector",
  card: 55,
  step: "building",
  seconds: 30,
};

const rowsOf = (machine: object) => crewRows([machine] as unknown as CrewMachine[], NOW);

describe("each CrewState is its own arm", () => {
  it("builds a working row for a held slot", () => {
    const rows = rowsOf({ name: "workmac", jobs: [FOREMAN], crew: { paused: false, slots: [HELD] } });
    const row = rows.find((r) => r.position === "builder 1");
    expect(row?.state).toBe("working");
    expect((row as WorkingCrewRow).step).toBe("building");
  });

  it("builds a waiting row for a slot handed to the foreman", () => {
    const rows = rowsOf({
      name: "workmac",
      jobs: [FOREMAN],
      crew: { paused: false, slots: [{ ...HELD, step: "verifying" }] },
    });
    const row = rows.find((r) => r.position === "builder 1");
    expect(row?.state).toBe("waiting");
    expect((row as WaitingCrewRow).step).toBe("verifying");
  });

  it("builds a free row for an unheld slot", () => {
    const rows = rowsOf({
      name: "workmac",
      jobs: [FOREMAN],
      crew: { paused: false, slots: [{ slot: "build-1", role: "build", state: "free" }] },
    });
    const row = rows.find((r) => r.position === "builder 1");
    expect(row?.state).toBe("free");
    expect((row as FreeCrewRow).nowTitle).toBe("Not really getting coffee: waiting for a card.");
  });

  it("builds an idle row for the foreman with what it is doing", () => {
    const rows = rowsOf({
      name: "workmac",
      jobs: [FOREMAN, WAITER],
      crew: {
        paused: false,
        waiting_profile: "waiter",
        slots: [],
        foreman: { now: "checking the board", doing: "2026-12-09T13:59:00Z", at: Math.floor(NOW / 1000) - 60 },
      },
    });
    const row = rows.find((r) => r.position === "foreman");
    expect(row?.state).toBe("idle");
    expect((row as IdleCrewRow).doing).toBe("checking the board");
    expect((row as IdleCrewRow).saidAt).toBe(60);
  });

  it("builds a paused row when the crew is paused", () => {
    const rows = rowsOf({ name: "workmac", jobs: [FOREMAN], crew: { paused: true, slots: [HELD] } });
    const row = rows.find((r) => r.position === "builder 1");
    expect(row?.state).toBe("paused");
    expect((row as PausedCrewRow).now).toBe("paused");
  });

  it("builds an unreachable row on a machine that failed, with its reason", () => {
    const rows = rowsOf({ name: "workmac", error: "ssh: connect timed out", crew: { paused: false, slots: [HELD] } });
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.state).toBe("unreachable");
    expect((rows[0] as UnreachableCrewRow).reason).toBe("ssh: connect timed out");
  });

  it("puts the gate on a working gate row only", () => {
    const rows = rowsOf({
      name: "workmac",
      jobs: [FOREMAN],
      crew: {
        paused: false,
        slots: [HELD],
        gates: [{ repo: "collector", card: 77, doing: "unit testing", checks: ["unit testing"], at: 0 }],
      },
    });
    const gate = rows.find((r) => r.position === "gate");
    expect(gate?.state).toBe("working");
    expect((gate as WorkingCrewRow).gate?.doing).toBe("unit testing");
    expect((rows.find((r) => r.position === "builder 1") as WorkingCrewRow).gate).toBeUndefined();
  });

  it("puts the batch on the working waiting-crew row only", () => {
    const rows = rowsOf({
      name: "workmac",
      jobs: [FOREMAN, WAITER],
      crew: {
        paused: false,
        waiting_profile: "waiter",
        slots: [HELD],
        waiting: {
          repo: "collector",
          card: 552,
          step: "triaging",
          doing: "collector#552",
          checks: ["collector#552"],
          at: 0,
          since: Math.floor(NOW / 1000) - 600,
        },
      },
    });
    const row = rows.find((r) => r.position === "waiting crew");
    expect(row?.state).toBe("working");
    expect((row as WorkingCrewRow).batch).toBe(true);
    expect((row as WorkingCrewRow).gate?.doing).toBe("collector#552");
  });

  it("puts the session mark on a local session row only", () => {
    const rows = rowsOf({
      name: "workmac",
      jobs: [FOREMAN],
      crew: { paused: false, slots: [HELD] },
      running: [
        { name: "Pi", kind: "session", type: "agent", seconds: 400, model: "claude-opus-5", provider: "Claude" },
      ],
    });
    const session = rows.find((r) => r.position === "Pi");
    expect(session?.state).toBe("working");
    expect((session as WorkingCrewRow).session).toBe(true);
    expect((rows.find((r) => r.position === "builder 1") as WorkingCrewRow).session).toBeUndefined();
  });

  it("keeps the arms in step with CrewState", () => {
    type ArmState = CrewRow["state"];
    type Missing = Exclude<CrewState, ArmState>;
    expectTypeOf<Missing>().toBeNever();
    expectTypeOf<CrewState>().toEqualTypeOf<ArmState>();
    expectTypeOf<Extract<CrewRow, { state: "working" }>>().toEqualTypeOf<WorkingCrewRow>();
    expectTypeOf<Extract<CrewRow, { state: "waiting" }>>().toEqualTypeOf<WaitingCrewRow>();
    expectTypeOf<Extract<CrewRow, { state: "free" }>>().toEqualTypeOf<FreeCrewRow>();
    expectTypeOf<Extract<CrewRow, { state: "idle" }>>().toEqualTypeOf<IdleCrewRow>();
    expectTypeOf<Extract<CrewRow, { state: "paused" }>>().toEqualTypeOf<PausedCrewRow>();
    expectTypeOf<Extract<CrewRow, { state: "unreachable" }>>().toEqualTypeOf<UnreachableCrewRow>();
  });

  it("does not let a free row carry a field of another state", () => {
    expectTypeOf<"gate" extends keyof FreeCrewRow ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<"batch" extends keyof FreeCrewRow ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<"reason" extends keyof FreeCrewRow ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<"session" extends keyof FreeCrewRow ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<"doing" extends keyof FreeCrewRow ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<"reason" extends keyof WorkingCrewRow ? true : false>().toEqualTypeOf<false>();
  });
});
