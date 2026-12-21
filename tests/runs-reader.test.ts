import path from "node:path";
import { describe, expect, it } from "vitest";
import { ask, type Fixture, folder } from "./ask";

interface Run {
  file: string;
  started: number;
  ended: number;
  text: string;
}

interface Line {
  at: number | null;
  text: string;
}

interface Answer {
  runs: Run[];
  lines: Line[];
}

const at = (day: string, clock: string) => Math.floor(new Date(`${day}T${clock}`).getTime() / 1000);

const MORNING = at("2026-12-01", "10:00:00");
const NOON = at("2026-12-01", "11:00:00");
const TICK = at("2026-12-01", "10:05:00");
const LATER_TICK = at("2026-12-01", "11:05:00");

const log = (day: string, clock: string, profile: string, body = "") => ({
  content: `# ${day} ${clock} ${profile} in /tmp/x\n${body}`,
});

const files: Record<string, Fixture> = {
  "build-x-1-20261201-100000.log": {
    ...log("2026-12-01", "10:00:00", "x-builder", "Card x#1 built.\n\nRESULT: ready\n"),
    mtime: MORNING + 600,
  },
  "build-x-2-20261201-110000.log": {
    ...log("2026-12-01", "11:00:00", "x-builder", "Card x#2 built.\n\nRESULT: ready\n"),
    mtime: NOON + 300,
  },
  "build-y-3-20261201-120000.log": {
    ...log("2026-12-01", "12:00:00", "y-builder", "Card y#3 built.\n"),
    mtime: NOON + 900,
  },
  "notes.txt": { content: "x-builder\n", mtime: NOON + 900 },
};

const answer = (profile: string, whole: Record<string, Fixture> = files, limit?: number) =>
  ask("foreman_runs", { args: limit === undefined ? [profile, folder(whole)] : [profile, folder(whole), limit] });

const read = (profile: string, whole: Record<string, Fixture> = files, limit?: number): Answer =>
  answer(profile, whole, limit).value as Answer;

describe("the runs answer, behind the readers seam (collector#38)", () => {
  it("gives one profile's runs, newest first, with the start from line 1 and the end from the file", () => {
    const { runs } = read("x-builder");
    expect(runs.map((r) => r.file)).toEqual(["build-x-2-20261201-110000.log", "build-x-1-20261201-100000.log"]);
    expect(runs[0].started).toBe(NOON);
    expect(runs[0].ended).toBe(NOON + 300);
    expect(runs[0].text).toContain("RESULT: ready");
  });

  it("leaves out a log another profile wrote, and one that is not the foreman's", () => {
    const { runs } = read("x-builder");
    expect(runs).toHaveLength(2);
    expect(runs.map((r) => r.file)).not.toContain("build-y-3-20261201-120000.log");
    expect(runs.map((r) => r.file)).not.toContain("notes.txt");
  });

  it("gives the foreman's own lines about those runs' cards, each under its tick", () => {
    const foreman = [
      "=== tick 2026-12-01 10:05:00 ===",
      "build x#1 (default model) log /tmp/foreman/build-x-1-20261201-100000.log",
      "build x#1 done: exit 0, gate passed, card now code-review",
      "=== tick 2026-12-01 11:05:00 ===",
      "build x#2 done: gate FAILED (1/3), card now ready-for-agent",
      "build x#9 done: gate FAILED (1/3), card now ready-for-agent",
    ].join("\n");
    const { lines } = read("x-builder", { ...files, "foreman.log": { content: foreman } });
    expect(lines.map((l) => l.text)).toEqual([
      "build x#1 (default model) log /tmp/foreman/build-x-1-20261201-100000.log",
      "build x#1 done: exit 0, gate passed, card now code-review",
      "build x#2 done: gate FAILED (1/3), card now ready-for-agent",
    ]);
    expect(lines.map((l) => l.at)).toEqual([TICK, TICK, LATER_TICK]);
  });

  it("keeps the head and the tail of a log too big to read whole, where the report is", () => {
    const head = "# 2026-12-01 12:00:00 x-builder in /tmp/x\n";
    const big = {
      "build-x-4-20261201-120000.log": {
        content: `${head}${"H".repeat(3000)}${"M".repeat(3000)}${"T".repeat(40000)}`,
        mtime: NOON,
      },
    };
    const { runs } = read("x-builder", big);
    expect(runs[0].text.length).toBeLessThan(50000);
    expect(runs[0].text).toContain("the middle of this log was left out");
    expect(runs[0].text).not.toContain("M".repeat(100));
    expect(runs[0].text.startsWith(head)).toBe(true);
    expect(runs[0].text.endsWith("T".repeat(1000))).toBe(true);
  });

  it("skips a log whose first line is not the foreman's own header", () => {
    const bad = {
      "build-x-5-20261201-130000.log": { content: "no header here\nRESULT: ready\n", mtime: NOON },
      "build-x-6-20261201-140000.log": { content: "# no date and no clock here\n", mtime: NOON },
    };
    expect(read("x-builder", bad).runs).toEqual([]);
  });

  it("gives nothing for a folder that is not there, and says when no profile was named", () => {
    const gone = ask("foreman_runs", { args: ["x-builder", path.join(folder({}), "gone")] });
    expect(gone.value).toEqual({ runs: [], lines: [] });
    expect(gone.reason).toBeNull();
    expect(answer("").value).toEqual({ runs: [], lines: [] });
    expect(answer("").reason).toContain("profile");
  });

  it("stops at the limit it is given", () => {
    const { runs } = read("x-builder", files, 1);
    expect(runs.map((r) => r.file)).toEqual(["build-x-2-20261201-110000.log"]);
  });
});
