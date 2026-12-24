import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COLLECT, FALLBACKS } from "@/lib/server/paths";
import { pythonPayload } from "@/lib/server/payload";

const SNAPSHOT_KEYS = [
  "host",
  "tz",
  "now",
  "jobs",
  "tailscale",
  "hermes_gateway",
  "briefs",
  "network",
  "watch",
  "notices",
  "inbox",
  "running",
  "crew",
  "host_broken",
  "stuck_reviews",
  "label_failures",
  "pull_deploys",
  "profiles",
  "disk",
];

describe("the payload a remote host runs", () => {
  it("prints one snapshot with `python3 -` from a folder that holds no readers", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-payload-"));
    try {
      expect(fs.existsSync(path.join(dir, "readers"))).toBe(false);
      const out = execFileSync("python3", ["-S", "-", "{}"], {
        cwd: dir,
        input: pythonPayload(COLLECT),
        encoding: "utf8",
        timeout: 120_000,
      });
      const snapshot = JSON.parse(out);
      expect(Object.keys(snapshot)).toEqual(SNAPSHOT_KEYS);
      expect(Array.isArray(snapshot.jobs)).toBe(true);
      expect(typeof snapshot.now).toBe("string");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sends every other script as itself, byte for byte", () => {
    expect(pythonPayload(FALLBACKS)).toBe(fs.readFileSync(FALLBACKS, "utf8"));
  });
});
