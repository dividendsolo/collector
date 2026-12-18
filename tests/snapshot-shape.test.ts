import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { machineSnapshotSchema } from "@/lib/snapshot";

const snapshot = JSON.parse(
  execFileSync("python3", ["collect.py"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 15_000 }),
);

describe("collect.py's snapshot shape", () => {
  it("satisfies the schema", () => {
    const result = machineSnapshotSchema.safeParse(snapshot);
    expect(result.error?.issues ?? []).toEqual([]);
    expect(result.success).toBe(true);
  });

  it("has the same top-level keys as the schema", () => {
    expect(Object.keys(snapshot).sort()).toEqual(Object.keys(machineSnapshotSchema.shape).sort());
  });
});
