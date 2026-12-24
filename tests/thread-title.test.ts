import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { launchAgent } from "@/lib/server/agents";
import { cardTitle, fixTitle, jobTitle, labelsTitle, leftoverTitle } from "@/lib/server/thread-title";

describe("what a thread Collector opens is called", () => {
  it("leads with the repo and card, then what the session does", () => {
    expect(cardTitle({ repo: "example-org/pointy", number: 155 }, "triage")).toBe("pointy #155: triage");
    expect(leftoverTitle({ repo: "beacon", number: 703 })).toBe("beacon #703: debug and fix, leftover process");
  });

  it("names the job and its error, or its exit code when that is all it said", () => {
    expect(jobTitle({ name: "backup", last_status: "exit 1", last_error: "" })).toBe("backup: debug and fix, exit 1");
    expect(jobTitle({ name: "backup", last_status: "error", last_error: "script exited with code 2" })).toBe(
      "backup: debug and fix, exit 2",
    );
    expect(jobTitle({ name: "backup", last_status: "error", last_error: "disk is full.\ntrace" })).toBe(
      "backup: debug and fix, disk is full",
    );
    expect(jobTitle({ name: "backup", last_status: "error", last_error: null })).toBe("backup: debug and fix");
  });

  it("cuts a long error", () => {
    const title = fixTitle("backup", "x".repeat(300));
    expect(title.length).toBeLessThan(90);
    expect(title.endsWith("…")).toBe(true);
  });

  it("names the one card whose label failed, or counts them", () => {
    const card = { repo: "beacon", number: 55, action: "add" as const };
    expect(labelsTitle([{ ...card, action: "check" }])).toBe("beacon #55: debug and fix, check failed");
    expect(labelsTitle([card])).toBe("beacon #55: debug and fix, label didn't save");
    expect(labelsTitle([card, card, card])).toBe("3 cards: debug and fix, labels didn't save");
  });
});

describe("T3 Code", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("starts the thread with that title", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "collector-title-"));
    const bin = path.join(home, "bin");
    fs.mkdirSync(bin);
    const log = path.join(home, "args");
    for (const [name, body] of [
      ["t3", `printf '%s\\n' "$@" > '${log}'; echo thread-1`],
      ["claude", "exit 0"],
      ["open", "exit 0"],
      ["pbcopy", "exit 0"],
    ])
      fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    const setting = path.join(home, "agents.json");
    fs.writeFileSync(setting, JSON.stringify({ agent: "claude", where: "app:t3" }));
    vi.stubEnv("HOME", home);
    vi.stubEnv("PATH", `${bin}:/bin:/usr/bin`);
    vi.stubEnv("COLLECTOR_AGENT_SETTING", setting);
    expect(await launchAgent("prompt", home, "pointy #155: triage")).toEqual({ ok: true, pane: "thread" });
    const args = fs.readFileSync(log, "utf8").split("\n");
    expect(args[args.indexOf("--title") + 1]).toBe("pointy #155: triage");
  });
});
