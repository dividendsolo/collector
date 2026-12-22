import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { coveredFrom, creditUsed, missingBefore } from "@/lib/server/jog";
import { EMPTY_RUN_STORE, mergeRuns, readRunStore, writeRunStore } from "@/lib/server/jog-runs";
import { StateFileError } from "@/lib/server/state-file";

const run = (jobId: number, at: string, minutes: number) => ({
  jobId,
  at,
  size: "jog",
  seconds: minutes * 60,
  cost: minutes * 1200,
  name: "build",
});

describe("the Jog run store (collector#265)", () => {
  const october = [run(1, "2026-10-05T00:00:00Z", 6000)];
  const november = [run(2, "2026-11-05T00:00:00Z", 5500)];
  const december = [run(3, "2026-12-02T00:00:00Z", 100)];

  it("still counts a month the API window no longer holds, so used never falls between two reads", () => {
    const first = mergeRuns(EMPTY_RUN_STORE, [...october, ...november], Date.UTC(2026, 9, 1) / 1000);
    const before = creditUsed(Object.values(first.runs), 5000);
    const second = mergeRuns(first, [...november, ...december], Date.UTC(2026, 10, 3) / 1000);
    const after = creditUsed(Object.values(second.runs), 5000);
    expect(before).toBeCloseTo(1.8, 4);
    expect(after).toBeCloseTo(before, 4);
    expect(Object.keys(second.runs).sort()).toEqual(["1", "2", "3"]);
  });

  it("keeps only the fields the credit math reads, and the oldest start any read covered", () => {
    const store = mergeRuns(EMPTY_RUN_STORE, november, Date.UTC(2026, 10, 1) / 1000);
    expect(store.runs["2"]).toEqual({ at: "2026-11-05T00:00:00Z", size: "jog", seconds: 5500 * 60, cost: 5500 * 1200 });
    expect(mergeRuns(store, december, Date.UTC(2026, 10, 20) / 1000).since).toBe(Date.UTC(2026, 10, 1) / 1000);
  });

  it("writes and reads the store, reads a missing file as empty, and refuses a file that does not parse", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jog-runs-"));
    const file = path.join(dir, "jog-runs.json");
    expect(readRunStore(file)).toEqual(EMPTY_RUN_STORE);
    const store = mergeRuns(EMPTY_RUN_STORE, october, Date.UTC(2026, 9, 1) / 1000);
    writeRunStore(file, store);
    expect(readRunStore(file)).toEqual(store);
    fs.writeFileSync(file, "{nope");
    expect(() => readRunStore(file)).toThrow(StateFileError);
    fs.rmSync(dir, { recursive: true });
  });

  it("claims the window's start only when the read reached Jog's last page, else its oldest run", () => {
    const runs = [run(4, "2026-11-03T10:00:00Z", 1), run(5, "2026-11-02T10:00:00Z", 1)];
    expect(coveredFrom("2026-11-01T19:22:00Z", runs, true)).toBe(Date.UTC(2026, 10, 1, 19, 22) / 1000);
    expect(coveredFrom("2026-11-01T19:22:00Z", runs, false)).toBe(Date.UTC(2026, 10, 2, 10) / 1000);
    expect(coveredFrom(undefined, [], false)).toBeNull();
  });

  it("names the gap only when the counting starts before the oldest stored read", () => {
    const from = Date.UTC(2026, 10, 1) / 1000;
    expect(missingBefore(from + 60, from)).toBe(from + 60);
    expect(missingBefore(from - 60, from)).toBeNull();
    expect(missingBefore(null, from)).toBeNull();
  });
});

describe("the Jog run store on a read-only mount (collector#556)", () => {
  it("keeps the host's file and still answers, since the host's Collector owns the writes", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-jog-ro-"));
    const file = path.join(dir, "jog-runs.json");
    const readOnly = Object.assign(new Error("EROFS: read-only file system"), { code: "EROFS" });
    const write = vi.spyOn(fs, "writeFileSync").mockImplementation(() => {
      throw readOnly;
    });
    try {
      expect(() => writeRunStore(file, EMPTY_RUN_STORE)).not.toThrow();
      expect(fs.existsSync(file)).toBe(false);
    } finally {
      write.mockRestore();
    }
  });

  it("still throws any other write failure", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-jog-full-"));
    const full = Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
    const write = vi.spyOn(fs, "writeFileSync").mockImplementation(() => {
      throw full;
    });
    try {
      expect(() => writeRunStore(path.join(dir, "jog-runs.json"), EMPTY_RUN_STORE)).toThrow(/ENOSPC/);
    } finally {
      write.mockRestore();
    }
  });
});
