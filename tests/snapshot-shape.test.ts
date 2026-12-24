import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { machineSnapshotSchema } from "@/lib/snapshot";
import { machineSnapshot } from "./fixtures/machine-snapshot";

const snapshot = JSON.parse(
  execFileSync("python3", ["-S", "collect.py"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 15_000 }),
);

const noProvider = {
  ...machineSnapshot(),
  running: [{ type: "agent", name: "builder", kind: "build", seconds: 60, provider: null }],
};

describe("collect.py's snapshot shape", () => {
  it("satisfies the schema", () => {
    const result = machineSnapshotSchema.safeParse(snapshot);
    expect(result.error?.issues ?? []).toEqual([]);
    expect(result.success).toBe(true);
  });

  it("has the same top-level keys as the schema", () => {
    expect(Object.keys(snapshot).sort()).toEqual(Object.keys(machineSnapshotSchema.shape).sort());
  });

  it("satisfies the schema for a fixed snapshot whose running agent names no provider", () => {
    const result = machineSnapshotSchema.safeParse(noProvider);
    expect(result.error?.issues ?? []).toEqual([]);
    expect(result.success).toBe(true);
  });
});
