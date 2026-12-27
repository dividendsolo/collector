import { describe, expect, it } from "vitest";
import { crewTone } from "@/lib/crew";
import { warnings } from "@/lib/server/warnings";

const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;
const MIN = 60;
const HOUR = 60 * MIN;
const now = () => Date.now() / 1000;
const machine = (crew: object) => ({
  name: "buildbox",
  read_at: 1,
  crew: { paused: false, gh: [], slots: [], ...crew },
});
const rowsOf = (crew: object) => warnings({ ...base, machines: [machine(crew)] }).filter((r) => r.cardRef);
const slot = (role: string, seconds: number) => ({ slot: role, role, state: "held", repo: "beacon", card: 7, seconds });

describe("how long a crew row has worked on one card", () => {
  it.each(["builder", "reviewer", "crew"] as const)("turns a %s amber at 30 minutes and red at 2 hours", (icon) => {
    expect(crewTone({ icon, seconds: 30 * MIN - 1 })).toBe("");
    expect(crewTone({ icon, seconds: 30 * MIN })).toBe("amber");
    expect(crewTone({ icon, seconds: 2 * HOUR - 1 })).toBe("amber");
    expect(crewTone({ icon, seconds: 2 * HOUR - 1 }, 1)).toBe("red");
  });

  it("keeps the gate's own times, and never colors a session you drive yourself", () => {
    expect(crewTone({ icon: "gate", seconds: 15 * MIN })).toBe("amber");
    expect(crewTone({ icon: "gate", seconds: 30 * MIN })).toBe("red");
    expect(crewTone({ icon: "term", seconds: 9 * HOUR })).toBe("");
  });

  it("puts a builder and a reviewer in Priority tasks at 2 hours, not before", () => {
    expect(rowsOf({ slots: [slot("build", 2 * HOUR - 5), slot("review", 30 * MIN)] })).toEqual([]);
    expect(rowsOf({ slots: [slot("build", 2 * HOUR), slot("review", 3 * HOUR)] })).toMatchObject([
      {
        text: "beacon#7 has been with a builder on buildbox for over 2 h",
        level: "error",
        cardRef: { repo: "beacon", number: 7 },
      },
      { text: "beacon#7 has been with a reviewer on buildbox for over 2 h", level: "error" },
    ]);
  });

  it("times the waiting crew on its card, not on its whole run", () => {
    const waiting = (stepSince: number) => ({
      waiting: { repo: "beacon", card: 9, doing: "beacon#9", checks: ["beacon#9"], since: now() - 6 * HOUR, stepSince },
    });
    expect(rowsOf(waiting(now() - 10 * MIN))).toEqual([]);
    expect(rowsOf(waiting(now() - 2 * HOUR - 5))).toMatchObject([
      {
        text: "beacon#9 has been with the waiting crew on buildbox for over 2 h",
        cardRef: { repo: "beacon", number: 9 },
      },
    ]);
  });
});
