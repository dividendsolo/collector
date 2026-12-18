import { describe, expect, it } from "vitest";
import { type GateProgress, gateItems } from "@/lib/crew";

const checks = ["typechecking", "linting", "unit testing on Jog", "verifying comparison-pages"];

const gate = (over: Partial<GateProgress> = {}): GateProgress => ({
  doing: "typechecking",
  checks,
  at: 0,
  groups: [checks],
  also: [],
  ...over,
});

describe("a check that has not run says where it is in the queue (the owner, 2026-12-09)", () => {
  it("calls the next check on deck and every later one queued", () => {
    const items = new Map(gateItems(gate()));
    expect(items.get("typechecking")).toBe("running now");
    expect(items.get("linting")).toBe("on deck");
    expect(items.get("unit testing on Jog")).toBe("queued");
    expect(items.get("verifying comparison-pages")).toBe("queued");
  });

  it("moves on deck along as the gate runs", () => {
    const items = new Map(gateItems(gate({ doing: "linting", at: 1 })));
    expect(items.get("typechecking")).toBe("done");
    expect(items.get("unit testing on Jog")).toBe("on deck");
    expect(items.get("verifying comparison-pages")).toBe("queued");
  });

  it("says no check is on deck when the last one runs", () => {
    const items = new Map(gateItems(gate({ doing: "verifying comparison-pages", at: 3 })));
    expect(items.get("verifying comparison-pages")).toBe("running now");
    expect([...items.values()]).not.toContain("on deck");
  });

  it("puts on deck after the last running check when several run at once", () => {
    const items = new Map(gateItems(gate({ doing: "linting", at: 1, also: ["unit testing on Jog"] })));
    expect(items.get("linting")).toBe("running now");
    expect(items.get("unit testing on Jog")).toBe("running now");
    expect(items.get("verifying comparison-pages")).toBe("on deck");
  });

  it("never says to come", () => {
    expect(gateItems(gate()).map(([, word]) => word)).not.toContain("to come");
  });
});
