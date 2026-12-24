import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (files: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-host-broken-"));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  const code = `import json,sys; sys.path.insert(0, ${JSON.stringify(process.cwd())}); import collect; print(json.dumps(collect.host_broken(${JSON.stringify(dir)})))`;
  return JSON.parse(execFileSync("python3", ["-S", "-c", code], { encoding: "utf8" }));
};

const LOG = `TAP version 13
# node:internal/modules/cjs/loader:1433
#   throw err;
#   ^
# Error: Cannot find module '/home/user/code/quarry/.worktrees/base-37f16da67b6a/test'
#     at Function._resolveFilename (node:internal/modules/cjs/loader:1430:15)
not ok 1 - test
`;

describe("collect.py's host-broken reader", () => {
  it("adds the first error line of the base-gate log", () => {
    expect(read({ "host-broken-quarry": "ci: base 37f16da\n", "base-gate-quarry.log": LOG })).toEqual([
      {
        repo: "quarry",
        line: "ci: base 37f16da",
        error: "Error: Cannot find module '/home/user/code/quarry/.worktrees/base-37f16da67b6a/test'",
      },
    ]);
  });

  it("leaves the error empty when there is no log", () => {
    expect(read({ "host-broken-northwind": "preflight: missing bun\n" })).toEqual([
      { repo: "northwind", line: "preflight: missing bun", error: "" },
    ]);
  });

  it("reads the foreman's JSON block as the row's line", () => {
    const block = {
      why: "preflight: missing gh with pr update-branch",
      since: 1765230000,
      card: "northwind#7",
      checked: 1765230000,
    };
    expect(read({ "host-broken-situation": JSON.stringify(block) })).toEqual([
      { repo: "situation", line: "preflight: missing gh with pr update-branch", error: "" },
    ]);
  });

  it("keeps the first line of a JSON file that is not a block", () => {
    expect(read({ "host-broken-agent-stack": '{"repo": "agent-stack"}\n' })).toEqual([
      { repo: "agent-stack", line: '{"repo": "agent-stack"}', error: "" },
    ]);
  });

  it("leaves out the foreman's half-written block", () => {
    const block = { why: "ci: base 3ab4f6b", since: 1, card: null, checked: 1 };
    expect(
      read({ "host-broken-collector.tmp": JSON.stringify(block), "host-broken-collector": JSON.stringify(block) }),
    ).toEqual([{ repo: "collector", line: "ci: base 3ab4f6b", error: "" }]);
  });

  it("lists the failed tests and the count from a pytest log", () => {
    const log = [
      "....F..F",
      "FAILED foreman/test_claim.py::test_a_held_card_is_left_alone - AssertionError: 1 != 2",
      "FAILED vps/scripts/test_status.py::test_move - KeyError: 'x'",
      "===== 2 failed, 3780 passed, 4 subtests passed in 564.90s (0:09:24) =====",
    ].join("\n");
    const [b] = read({
      "host-broken-agent-stack": "pytest -q foreman: base 3ab4f6b\n",
      "base-gate-agent-stack.log": log,
    });
    expect(b.failed).toEqual([
      "foreman/test_claim.py::test_a_held_card_is_left_alone",
      "vps/scripts/test_status.py::test_move",
    ]);
    expect(b.summary).toBe("2 failed, 3780 passed");
  });

  it("lists the failed tests and the count from a vitest log", () => {
    const log = [
      " FAIL  tests/crew.test.ts > Crew > sorts the rows",
      " FAIL  tests/crew.test.ts > Crew > shows coffee",
      "      Tests  2 failed | 150 passed (152)",
    ].join("\n");
    const [b] = read({ "host-broken-collector": "bun run test: base 3ab4f6b\n", "base-gate-collector.log": log });
    expect(b.failed).toEqual([
      "tests/crew.test.ts > Crew > sorts the rows",
      "tests/crew.test.ts > Crew > shows coffee",
    ]);
    expect(b.summary).toBe("2 failed, 150 passed");
  });
});
