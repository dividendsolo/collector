import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { pageMachines } from "@/lib/server/state";
import type { MachineRecord } from "@/lib/snapshot";

const WIDE = `    1     0 root 10-02:03:04 systemd
  500     1 me 01:02:03 Brave Browser Helper
  900   500 me 00:01 python3
  901   900 me 00:00 python3
`;
const FULL = `    1     0 ?? 10-02:03:04 /sbin/init
  500     1 ttys001 01:02:03 claude --resume  two  spaces
  900   500 ?? 00:01 python3 - {"watch":[{"process":"backup-agent.py"}]}
  901   900 ?? 00:00 python3 - {"watch":[{"process":"backup-agent.py"}]}
`;

const python = (body: string, input: unknown = {}) =>
  JSON.parse(
    execFileSync(
      "python3",
      [
        "-S",
        "-c",
        `import json, os, sys\nsys.path.insert(0, os.getcwd())\nimport collect\nspec = json.load(sys.stdin)\n${body}`,
      ],
      { cwd: process.cwd(), input: JSON.stringify(input), encoding: "utf8" },
    ),
  );

const table = () =>
  python(
    `asked = []
def read(cmd, timeout=10):
    asked.append(cmd)
    return spec["wide"] if "comm=" in cmd[-1] else spec["full"]
collect.read_command = read
print(json.dumps({**collect.process_table(900), "asked": len(asked)}))`,
    { wide: WIDE, full: FULL },
  );

describe("one process read shared by the whole snapshot", () => {
  it("asks ps twice and splits the answer into what each reader takes", () => {
    const read = table();
    expect(read.asked).toBe(2);
    expect(read.ttys["500"]).toBe("ttys001");
    expect(read.links).toContainEqual(["500", "1"]);
    expect(read.details).toContain("500 1 me 01:02:03 Brave Browser Helper");
    expect(read.commands).toContain("500 01:02:03 claude --resume  two  spaces");
    expect(read.args).toContain("500 claude --resume  two  spaces");
  });

  it("reads a session's terminal from the same ps pass as its command, so a lost details pass cannot drop it", () => {
    const read = python(
      `def read(cmd, timeout=10):
    return None if "comm=" in cmd[-1] else spec["full"]
collect.read_command = read
table = collect.process_table(900)
rows, _ = collect.tools.sessions(table["commands"], parents=dict(table["links"]), ttys=table["ttys"])
print(json.dumps({"ttys": table["ttys"], "sessions": rows}))`,
      { full: FULL },
    );
    expect(read.ttys["500"]).toBe("ttys001");
    expect(read.sessions).toEqual([
      { repo: null, kind: "session", card: null, seconds: 3723, type: "agent", name: "Claude Code" },
    ]);
  });

  it("leaves out its own children, which can still carry its command line and the watched names in it", () => {
    const pids = table()
      .commands.split("\n")
      .map((line: string) => line.split(" ")[0]);
    expect(pids).toEqual(["1", "500", "900"]);
  });
});

describe("reads that run at once", () => {
  it("overlap, and answer in the order they were asked", () => {
    const out = python(`import threading
meet = threading.Barrier(2, timeout=5)
print(json.dumps(collect.together(lambda: (meet.wait(), "first")[1], lambda: (meet.wait(), "second")[1])))`);
    expect(out).toEqual(["first", "second"]);
  });

  it("raise what a read raises, so a broken jobs file still fails the snapshot", () => {
    const out = python(`def broken():
    raise ValueError("jobs.json: not JSON")
try:
    collect.together(broken, lambda: 1)
except ValueError as error:
    print(json.dumps(str(error)))`);
    expect(out).toBe("jobs.json: not JSON");
  });
});

describe("the state the page refreshes every 15 seconds", () => {
  it("leaves out the inbox and briefs, which have their own endpoints, and changes nothing in the snapshot", () => {
    const machine = {
      name: "workmac",
      error: null,
      jobs: [],
      inbox: [{ id: "1" }],
      briefs: [{ file: "a.md" }],
      notices: [],
    } as unknown as MachineRecord;
    const [page] = pageMachines([machine]);
    expect(page).not.toHaveProperty("inbox");
    expect(page).not.toHaveProperty("briefs");
    expect(page).toHaveProperty("notices");
    expect(machine).toHaveProperty("inbox");
  });
});
