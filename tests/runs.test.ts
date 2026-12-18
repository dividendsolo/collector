import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cut, mergeRuns, RUNS_SHOWN, reportOf, resultOf, runFile, runRows, runWhat, stripAnsi } from "@/lib/runs";

const FIXTURE = path.join(process.cwd(), "tests", "fixtures", "runs.json");
const recorded = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as {
  recorded: string;
  machine: string;
  runs: { file: string; started: number; ended: number; text: string }[];
  lines: { at: number | null; text: string }[];
};

const rows = runRows(recorded.runs, recorded.lines, recorded.machine);
const row = (starts: string) => {
  const found = rows.find((r) => r.file.startsWith(starts));
  if (!found) throw new Error(`no recorded run ${starts}`);
  return found;
};

describe("the columns of a recorded run", () => {
  it("reads the run's own report, its card and how long it took", () => {
    const r = row("build-beacon-562-");
    expect(r.machine).toBe("workmac");
    expect(r.repo).toBe("beacon");
    expect(r.card).toBe(562);
    expect(r.what).toMatch(
      /^aftermath-sweep, review-animations \(approve, no findings\) and the scoped security audit/,
    );
    expect(r.result).toBe("PR opened");
    expect(r.pr).toBe("https://github.com/example-org/beacon/pull/647");
    expect(r.seconds).toBe(r.ended - r.at);
    expect(r.seconds).toBe(584);
  });

  it("holds a run with no report, under the foreman's own line for it", () => {
    const r = row("build-northwind-484-");
    expect(r.what).toBeNull();
    expect(r.card).toBe(484);
    expect(r.repo).toBe("northwind");
    expect(r.result).toBe("Stopped after 2 h; card split");
    expect(r.seconds).toBe(7202);
  });

  it("holds a run with no report and nothing the foreman ever said about its card", () => {
    const r = row("review-docket-35-");
    expect(r.what).toBeNull();
    expect(r.result).toBe("No result");
    expect(r.pr).toBe("https://github.com/example-org/docket/pull/51");
    expect(r.seconds).toBe(0);
  });

  it("reads the last real paragraph before RESULT, not the reply to stale notices that opens the log", () => {
    expect(row("build-situation-1277-20261130-112427").what).toMatch(
      /^The one error in the last notice is the `\/desk` 500 on the local instance: `x_wire_state\.usage_posts` does not exist/,
    );
    expect(row("build-situation-1277-20261130-134231").what).toMatch(/^Both notifications are stale:/);
  });

  it("holds a run the gate sent back, beside a later run of the same card that merged", () => {
    expect(row("build-situation-1277-20261130-112427").result).toBe("Gate failed");
    expect(row("build-situation-1277-20261130-134231").result).toBe("Merged");
    expect(row("build-situation-1277-20261130-134231").pr).toBe("https://github.com/example-org/situation/pull/1280");
  });

  it("gives every recorded run all five columns", () => {
    expect(rows).toHaveLength(recorded.runs.length);
    for (const r of rows) {
      expect(typeof r.at).toBe("number");
      expect(r.what === null || r.what.length > 0).toBe(true);
      expect(r.result.length).toBeGreaterThan(0);
      expect(typeof r.seconds).toBe("number");
      expect(r.repo === null || typeof r.repo === "string").toBe(true);
    }
  });
});

describe("the log's own name", () => {
  it("carries the role, the repo and the card, both stamp forms", () => {
    expect(runFile("build-northwind-849-20261125-103000.log")).toEqual({
      role: "build",
      repo: "northwind",
      card: 849,
    });
    expect(runFile("build-abide-10-204044.log")).toEqual({ role: "build", repo: "abide", card: 10 });
    expect(runFile("split-northwind-470-170751.log")).toEqual({ role: "split", repo: "northwind", card: 470 });
    expect(runFile("review-beacon-616-20261201-135041.log")).toEqual({
      role: "review",
      repo: "beacon",
      card: 616,
    });
    expect(runFile("foreman.log")).toBeNull();
  });
});

describe("the report the agent wrote", () => {
  it("strips the colour codes and keeps one or two sentences", () => {
    const text = "\u001b[32mCard x#1 is built.\u001b[0m It passes its checks. Nothing was pushed.\n\nRESULT: ready\n";
    expect(stripAnsi(text)).not.toContain("\u001b");
    expect(reportOf(text)).toBe("Card x#1 is built. It passes its checks.");
  });

  it("drops the escape sequences a terminal query leaves, and the run header", () => {
    expect(reportOf("\u001b]11;?\u001b\\Kickback fixed and committed.\r\n\r\nRESULT: ready\n")).toBe(
      "Kickback fixed and committed.",
    );
  });

  it("is null for a log that holds nothing but the header, and for Hermes's own progress lines", () => {
    expect(reportOf("# 2026-12-01 13:56:10 collector-builder in /Users/user/code/collector\n")).toBeNull();
    expect(
      reportOf(
        "# 2026-11-10 01:47:02 northwind-builder in /Users/user/code/northwind\n  ⟳ compacting context…\n  ⟳ compacting context…\n\nsession_id: abc\n",
      ),
    ).toBeNull();
  });

  it("walks past a diff and a bare heading to the first real sentence", () => {
    const text = [
      "# 2026-12-01 19:02:10 collector-builder in /home/user/code/collector",
      "│ foreman/pr-body-collector-265.md",
      "│ @@ -0,0 +1,37 @@",
      "",
      "What changed:",
      "",
      "The Jog read now carries the credit the panel draws, and the free minutes are used first.",
      "",
      "RESULT: ready",
    ].join("\n");
    expect(reportOf(text)).toBe(
      "The Jog read now carries the credit the panel draws, and the free minutes are used first.",
    );
  });

  it("reads the RESULT line, cut to one line", () => {
    expect(resultOf("done\n\nRESULT: ready\n\nsession_id: abc\n")).toBe("ready");
    expect(
      resultOf(
        "RESULT: blocked buildbox's gh 2.46 has no `gh pr update-branch`, so `ci-merge.py` step 1 always exits 2\n",
      ),
    ).toMatch(/^blocked buildbox's gh 2\.46 has no/);
    expect(resultOf("no result here\n")).toBeNull();
  });

  it("cuts a long line at a word, with an ellipsis", () => {
    expect(cut("a".repeat(120), 20)).toBe(`${"a".repeat(20)}…`);
    expect(cut("one two three", 20)).toBe("one two three");
  });
});

describe("what it did, when the run left no report", () => {
  it("falls to the PR title, then to the card's own title", () => {
    expect(runWhat("Card x#1 is built.", "PR title", "Card title")).toBe("Card x#1 is built.");
    expect(runWhat(null, "Pull request title", "Card title")).toBe("Pull request title");
    expect(runWhat(null, null, "Agent page: Recent work")).toBe("Agent page: Recent work");
    expect(runWhat(null, null, null)).toBeNull();
  });
});

describe("the foreman's own lines", () => {
  const files = [
    {
      file: "build-x-7-20261201-100000.log",
      started: 1_700_000_000,
      ended: 1_700_000_600,
      text: "# 2026-11-14 22:13:20 x-builder in /tmp/x\n\nCard x#7 built.\n\nRESULT: ready\n",
    },
  ];
  const line = (at: number) => ({
    at,
    text: "build x#7: Hermes refused a chat on workmac recently; the card stays in ready-for-agent",
  });

  it("uses a line the foreman wrote just before the run started", () => {
    expect(runRows(files, [line(1_700_000_000 - 120)], "workmac")[0].result).toBe(
      "Hermes refused a chat on workmac recently; the card stays in ready-for-agent",
    );
  });

  it("drops a line from long before the run, so an old tick cannot answer for it", () => {
    expect(runRows(files, [line(1_700_000_000 - 3600)], "workmac")[0].result).toBe("ready");
  });

  it("says how the run ended when the foreman's line is none of the four known endings", () => {
    const stopped = {
      at: 1_700_000_100,
      text: "build x#7 done: stopped with its work uncommitted; work on agent/7-wip, card back to ready-for-agent",
    };
    expect(runRows(files, [stopped], "workmac")[0].result).toBe(
      "stopped with its work uncommitted; work on agent/7-wip, card back to ready-for-agent",
    );
  });
});

describe("a reviewer's runs of one card, with a build between them", () => {
  const T = 1_800_000_000;
  const review = (stamp: string, started: number) => ({
    file: `review-x-9-${stamp}.log`,
    started,
    ended: started + 120,
    text: "# 2026-12-01 14:21:19 x-reviewer in /tmp/x\n\nReviewed.\n\nRESULT: ready\n",
  });
  const files = [review("20261201-100000", T), review("20261201-120000", T + 7200)];
  const lines = [
    {
      at: T - 30,
      text: "review x#9 PR https://github.com/example-org/x/pull/4 log /tmp/review-x-9-20261201-100000.log",
    },
    { at: T + 150, text: "review x#9 done: exit 0, card now changes-requested" },
    { at: T + 3600, text: "build x#9 (default model) log /tmp/build-x-9-20261201-110000.log" },
    { at: T + 4200, text: "build x#9: PR https://github.com/example-org/x/pull/4" },
    { at: T + 4200, text: "build x#9 done: exit 0, gate passed, card now code-review" },
    {
      at: T + 7170,
      text: "review x#9 PR https://github.com/example-org/x/pull/4 log /tmp/review-x-9-20261201-120000.log",
    },
    { at: T + 7350, text: "review x#9 done: exit 0, card now ready-to-merge" },
    { at: T + 7410, text: "merge x#9: PR https://github.com/example-org/x/pull/4 merged, card closed" },
  ];
  const [first, second] = runRows(files, lines, "buildbox");

  it("gives each review only the review lines, so the kickback is not read as the next build's PR", () => {
    expect(first.result).toBe("Kicked back");
    expect(first.pr).toBe("https://github.com/example-org/x/pull/4");
  });

  it("gives the merge to the run that led to it", () => {
    expect(second.result).toBe("Merged");
  });

  it("gives a build run only the build lines", () => {
    const build = {
      file: "build-x-9-20261201-110000.log",
      started: T + 3610,
      ended: T + 4100,
      text: "Built.\n\nRESULT: ready\n",
    };
    expect(runRows([build], lines.slice(0, -1), "buildbox")[0].result).toBe("PR opened");
  });
});

describe("the runs of a profile", () => {
  const other = { name: "buildbox", rows: rows.map((r) => ({ ...r, at: r.at + 3600 })) };

  it("merges the machines, newest first, and stops at the last twenty", () => {
    const merged = mergeRuns([{ name: "workmac", rows }, other]);
    expect(merged).toHaveLength(rows.length * 2);
    expect(merged[0].machine).toBe("buildbox");
    expect(merged.map((r) => r.at)).toEqual([...merged.map((r) => r.at)].sort((a, b) => b - a));
  });

  it("stops at the last twenty of the profile's runs", () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ ...rows[0], file: `build-x-1-${i}.log`, at: 1000 + i }));
    const merged = mergeRuns([{ name: "workmac", rows: many }]);
    expect(merged).toHaveLength(RUNS_SHOWN);
    expect(merged[0].at).toBe(1024);
  });

  it("keeps each row's own machine", () => {
    const merged = mergeRuns([{ name: "workmac", rows }, other]);
    expect(merged.filter((r) => r.machine === "buildbox")).toHaveLength(rows.length);
  });
});
