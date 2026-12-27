import { describe, expect, it } from "vitest";
import { type CrewMachine, crewRows, type WorkingCrewRow } from "../lib/crew";

const machine = (slot: Record<string, unknown>) => [
  { name: "workmac", crew: { paused: false, slots: [{ slot: "build-1", role: "build", state: "held", ...slot }] } },
];

describe("the Crew row separates the step from the whole run", () => {
  it("shows the step's own seconds, not the slot's", () => {
    const rows = crewRows(
      machine({
        repo: "agent-stack",
        card: 883,
        step: "unit testing",
        seconds: 1008,
        stepSeconds: 122,
      }) as unknown as CrewMachine[],
    );
    expect((rows[0] as WorkingCrewRow).stepSeconds).toBe(122);
    expect((rows[0] as WorkingCrewRow).seconds).toBe(1008);
  });

  it("says a run queued behind the base gate is waiting, not testing", () => {
    const rows = crewRows(
      machine({
        repo: "agent-stack",
        card: 890,
        step: "unit testing",
        seconds: 967,
        waitingForGate: true,
      }) as unknown as CrewMachine[],
    );
    expect((rows[0] as WorkingCrewRow).step).toBe("waiting for the gate");
  });

  it("leaves the step alone when the run holds the gate", () => {
    const rows = crewRows(
      machine({ repo: "agent-stack", card: 883, step: "unit testing", seconds: 1008 }) as unknown as CrewMachine[],
    );
    expect((rows[0] as WorkingCrewRow).step).toBe("unit testing");
  });
});
