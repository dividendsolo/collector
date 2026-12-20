import { describe, expect, it } from "vitest";
import { READ_INTERVALS, STALE_MULTIPLE, STALE_SECONDS } from "@/lib/intervals";
import { staleness } from "@/lib/work";

const READ_ONCE = ["aiProviders", "cardSearch", "crewReplay", "ticket"];

describe("read intervals", () => {
  it("names every read with a positive interval or an explicit 0 for read-once", () => {
    const names = Object.keys(READ_INTERVALS);
    expect(names).toEqual(expect.arrayContaining(["state", "version", "eventsPing", "onlineProbe", "apiDefault"]));
    for (const [name, ms] of Object.entries(READ_INTERVALS)) {
      expect(Number.isInteger(ms), name).toBe(true);
      expect(ms, name).toBeGreaterThanOrEqual(0);
    }
    const zero = names.filter((n) => READ_INTERVALS[n as keyof typeof READ_INTERVALS] === 0);
    expect(zero.sort()).toEqual(READ_ONCE);
    for (const name of names) {
      if (READ_ONCE.includes(name)) continue;
      expect(READ_INTERVALS[name as keyof typeof READ_INTERVALS], name).toBeGreaterThan(0);
    }
  });

  it("calls the page stale just past the cut-off derived from the state read interval", () => {
    const cutoff = (STALE_MULTIPLE * READ_INTERVALS.state) / 1000;
    expect(STALE_SECONDS).toBe(cutoff);
    expect(staleness({ at: 1000 }, 1000 + cutoff - 1).page).toBeNull();
    expect(staleness({ at: 1000 }, 1000 + cutoff).page).toBeNull();
    expect(staleness({ at: 1000 }, 1000 + cutoff + 1).page).toBe(cutoff + 1);
  });
});
