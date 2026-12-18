import { describe, expect, it } from "vitest";
import { type GateProgress, gateItems } from "@/lib/crew";

const gate = (over: Partial<GateProgress> = {}): GateProgress => ({
  doing: "unit testing on Jog",
  checks: ["typechecking", "linting", "unit testing on Jog", "verifying comparison-pages"],
  at: 2,
  groups: [["typechecking", "linting", "unit testing on Jog", "verifying comparison-pages"]],
  also: ["verifying comparison-pages"],
  parts: { done: 1, total: 6 },
  ...over,
});

describe("the parts count belongs to the check it counts (the owner, 2026-12-09)", () => {
  it("puts the count on the check the step names, not on every running check", () => {
    const items = new Map(gateItems(gate()));
    expect(items.get("unit testing on Jog")).toBe("running now, 1 of 6 done");
    expect(items.get("verifying comparison-pages")).toBe("running now");
  });

  it("leaves the other checks alone", () => {
    const items = new Map(gateItems(gate()));
    expect(items.get("typechecking")).toBe("done");
    expect(items.get("linting")).toBe("done");
  });
});
