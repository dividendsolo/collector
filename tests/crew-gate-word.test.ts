import { describe, expect, it } from "vitest";
import { type CrewMachine, crewRows } from "@/lib/crew";

const machine = (slot: object) => ({
  name: "buildbox",
  jobs: [],
  crew: { paused: false, slots: [{ slot: "build-1", role: "build", state: "held", ...slot }] },
});
const card = { repo: "pointy", card: 127, seconds: 255 };
const gating = {
  name: "buildbox",
  jobs: [],
  crew: {
    paused: false,
    slots: [{ slot: "build-1", role: "build", state: "free" }],
    gates: [{ ...card, doing: "building", checks: ["linting", "building"], at: 1 }],
  },
};

describe("The owner, 2026-12-09: a gate check says it is the gate, so it is not read as a builder", () => {
  it("names the running check on the gate row, with the gate's own icon", () => {
    const rows = crewRows([gating] as unknown as CrewMachine[]);
    const gate = rows.find((row) => row.position === "gate");
    expect(gate?.icon).toBe("gate");
    expect(gate?.step).toBe("gate: building");
    expect(gate?.now).toContain("gate: building pointy#127");
    expect(rows.find((row) => row.position === "builder 1")?.gate).toBeUndefined();
  });

  it("leaves a builder's own step bare", () => {
    const [row] = crewRows([machine({ ...card, step: "building" })] as unknown as CrewMachine[]);
    expect(row.step).toBe("building");
    expect(row.gate).toBeUndefined();
  });

  it("leaves the waiting crew's batch word alone: it is no gate", async () => {
    const waiting = {
      name: "buildbox",
      jobs: [{ name: "w", profile: "waiter", agent: false, schedule_raw: "every 60m" }],
      crew: {
        paused: false,
        waiting_profile: "waiter",
        slots: [],
        waiting: {
          repo: "collector",
          card: 552,
          step: "triaging",
          doing: "collector#552",
          checks: ["collector#552", "collector#553"],
          at: 0,
        },
      },
    };
    const row = crewRows([waiting] as unknown as CrewMachine[]).find((r) => r.batch);
    expect(row?.step).toBe("triaging");
  });
});
