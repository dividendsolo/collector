import { describe, expect, it } from "vitest";
import { type BarView, updateBar } from "@/lib/update-bar";

const base: BarView = {
  available: true,
  served: "a1b2c3d",
  working: false,
  ready: false,
  restartable: true,
  phone: false,
  failedWhy: null,
};

describe("the update bar's text and button", () => {
  it("promises a reload while updating only where Collector can restart itself", () => {
    expect(updateBar({ ...base, working: true })).toEqual({
      line: "Updating Collector. This page reloads when the new version is in.",
      action: null,
    });
    const dev = updateBar({ ...base, working: true, restartable: false });
    expect(dev.line).not.toContain("reload");
    expect(dev.line).toContain("Stop Collector and start it again");
    expect(dev.action).toBeNull();
  });

  it("shows Restart in place of the stop and start instruction at ready when Collector can restart itself", () => {
    expect(updateBar({ ...base, ready: true })).toEqual({
      line: "The new version is ready.",
      action: "Restart",
    });
    const dev = updateBar({ ...base, ready: true, restartable: false });
    expect(dev).toEqual({
      line: "The new version is ready. Stop Collector and start it again to use it.",
      action: null,
    });
  });

  it("offers Update on the Mac, none on the phone, and Try again with the reason after a failure", () => {
    expect(updateBar(base).action).toBe("Update");
    expect(updateBar({ ...base, phone: true })).toEqual({
      line: "A new version of Collector is out. This page runs a1b2c3d. Update it on the Mac.",
      action: null,
    });
    const failed = updateBar({ ...base, failedWhy: "the build failed after 4 s" });
    expect(failed.line).toContain("The update failed: the build failed after 4 s");
    expect(failed.action).toBe("Try again");
  });
});
