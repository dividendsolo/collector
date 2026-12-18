import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { tmuxArgs } from "@/lib/server/debug-fix";
import { fixSessionDir, fixStep, stepWords } from "@/lib/server/fix-step";

const T0 = Date.parse("2026-12-09T14:00:00Z");
const line = (o: object) => JSON.stringify(o);
const at = (sec: number) => new Date(T0 + sec * 1000).toISOString();
const session = (lines: object[]) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fix-step-"));
  fs.writeFileSync(path.join(dir, "s.jsonl"), `${lines.map(line).join("\n")}\n`);
  return dir;
};
const call = (sec: number, name: string, args: object) => ({
  type: "message",
  timestamp: at(sec),
  message: { role: "assistant", stopReason: "toolUse", content: [{ type: "toolCall", name, arguments: args }] },
});

describe("each Debug and fix pane writes its pi session to a folder of its own (the owner, 2026-12-09)", () => {
  it("names the folder after the pane, so two panes never share one", () => {
    expect(fixSessionDir("/Users/me", "%7")).toBe("/Users/me/.pi/agent/sessions/collector/pane-7");
  });

  it("starts pi with --session-dir set to the pane's own folder", () => {
    const a = tmuxArgs("/Users/me", "fix it");
    const cmd = a[a.indexOf("-F") + 4];
    const pane = ["$", "{TMUX_PANE#%}"].join("");
    expect(cmd).toContain(`--session-dir "$HOME/.pi/agent/sessions/collector/pane-${pane}"`);
  });
});

describe("the step an open session is on, read from its pi session file", () => {
  it("names the tool the session runs now and what it runs on", () => {
    const dir = session([
      { type: "session" },
      call(10, "bash", { command: "cd ~/code/collector && bunx vitest run tests/a.test.ts" }),
    ]);
    expect(fixStep(dir, T0 + 30_000)).toEqual({
      step: "running cd ~/code/collector && bunx vitest run tests/a.test.ts",
      state: "working",
      since: (T0 + 10_000) / 1000,
    });
  });

  it("says the session waits for the owner when pi stopped with its answer", () => {
    const dir = session([
      call(10, "read", { path: "/x/y.ts" }),
      {
        type: "message",
        timestamp: at(40),
        message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "Done. Want me to ship?" }] },
      },
    ]);
    expect(fixStep(dir, T0 + 60_000)?.state).toBe("waiting");
    expect(fixStep(dir, T0 + 60_000)?.step).toBe("waiting for you");
  });

  it("marks a step stalled when nothing has changed for twenty minutes", () => {
    const dir = session([call(0, "edit", { path: "/r/lib/crew.ts" })]);
    expect(fixStep(dir, T0 + 19 * 60_000)?.state).toBe("working");
    expect(fixStep(dir, T0 + 21 * 60_000)?.state).toBe("stalled");
  });

  it("reads no step from a folder with no session", () => {
    expect(fixStep(path.join(os.tmpdir(), "no-such-fix-dir"), T0)).toBeNull();
  });

  it.each([
    ["read", { path: "/Users/me/code/collector/lib/crew.ts" }, "reading crew.ts"],
    ["edit", { path: "/Users/me/code/collector/lib/crew.ts" }, "editing crew.ts"],
    ["write", { path: "/Users/me/code/collector/tests/a.test.ts" }, "writing a.test.ts"],
    ["bash", { command: "git status" }, "running git status"],
    ["codemode", { code: "x" }, "running a script"],
    ["tool_search", { query: "chrome" }, "using tool_search"],
  ])("words a %s call", (name, args, words) => {
    expect(stepWords(name, args)).toBe(words);
  });
});

describe("the open sessions carry the step their pane is on", () => {
  it("adds the step of each pane's own session folder", async () => {
    const { withSteps } = await import("@/lib/server/fix-step");
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "fix-home-"));
    const dir = fixSessionDir(home, "%7");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "s.jsonl"), `${line(call(10, "read", { path: "/a/b.ts" }))}\n`);
    expect(withSteps({ "buildbox/x": { pane: "%7" }, "buildbox/y": { pane: "%8" } }, home, T0 + 20_000)).toEqual({
      "buildbox/x": { pane: "%7", step: "reading b.ts", state: "working", since: (T0 + 10_000) / 1000 },
      "buildbox/y": { pane: "%8" },
    });
  });
});
