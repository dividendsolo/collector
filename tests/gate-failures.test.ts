import { beforeEach, describe, expect, it, vi } from "vitest";
import { gateFailures } from "@/lib/server/gate-failures";

const KEY = "<!-- foreman:red-main repo=beacon step=the repo checks -->";
const body = (log = "") => `${KEY}\n\n## Why this exists\n\nMain fails.\n\n## Log tail\n\n\`\`\`\n${log}\n\`\`\``;
const gate = (at: string, log: string, steps = "") => ({
  at,
  body: `Foreman on workmac: the verify gate did not pass.\n\n## Verify gate: FAILED @ 3ab4f6b\n\n${steps}\n\n\`\`\`\n${log}\n\`\`\``,
});

describe("the failed checks in the hover of a main that fails its checks", () => {
  it("lists every failed pytest test, without its error", () => {
    const log =
      "....F [ 44%]\nFAILED tests/a.py::test_one - KeyError: 'x'\nFAILED tests/b.py::test_two\n2 failed, 9 passed";
    expect(gateFailures(body(log), [])).toEqual([
      ["Failed", "tests/a.py::test_one"],
      ["Failed", "tests/b.py::test_two"],
    ]);
  });

  it("lists vitest and node failures, each once", () => {
    expect(gateFailures(body(" FAIL  tests/crew.test.ts > Crew > sorts the rows"), [])).toEqual([
      ["Failed", "tests/crew.test.ts > Crew > sorts the rows"],
    ]);
    const node = "✖ shows the date (12.5ms)\n✖ failing tests:\n✖ shows the date (12.5ms)";
    expect(gateFailures(body(node), [])).toEqual([["Failed", "shows the date"]]);
    expect(gateFailures(body("not ok 3 - keeps the slot"), [])).toEqual([["Failed", "keeps the slot"]]);
  });

  it("names the step and its error when no test is named", () => {
    const steps = "- `bun run typecheck`: ok\n- `bun run lint`: FAILED";
    const log = "Checked 90 files\nerror: no-unused-vars in app.ts";
    expect(gateFailures(body(), [gate("2026-12-02", log, steps)])).toEqual([
      ["Failed", "lint"],
      ["Error", "error: no-unused-vars in app.ts"],
    ]);
  });

  it("shows why a gate was refused before any check ran", () => {
    const why = "beacon pins bun 1.4.1 but ran 1.4.5; the pinned version is not installed";
    expect(gateFailures(body(why), [])).toEqual([["Error", why]]);
  });

  it("takes the newest failed gate over an older one and the card's own log", () => {
    const old = gate("2026-12-01", "FAILED tests/a.py::test_old");
    const now = gate("2026-12-03", "FAILED tests/a.py::test_now");
    expect(gateFailures(body("FAILED tests/a.py::test_first"), [now, old])).toEqual([
      ["Failed", "tests/a.py::test_now"],
    ]);
  });

  it("falls back to the last log that says something, and says so when none does", () => {
    const empty = gate("2026-12-03", "");
    expect(gateFailures(body("FAILED tests/a.py::test_first"), [empty])).toEqual([
      ["Failed", "tests/a.py::test_first"],
    ]);
    expect(gateFailures(body(), [empty])).toEqual([
      ["Failed", "the foreman saved no error, so the failing check is unknown"],
    ]);
  });

  it("counts the rest after eight", () => {
    const log = Array.from({ length: 11 }, (_, i) => `FAILED tests/a.py::test_${i}`).join("\n");
    const facts = gateFailures(body(log), []);
    expect(facts).toHaveLength(9);
    expect(facts.at(-1)).toEqual(["Failed", "and 3 more"]);
  });

  it("adds nothing to any other card", () => {
    expect(gateFailures("A card.\n\n```\nFAILED tests/a.py::test_one\n```", [])).toEqual([]);
  });
});

const calls = vi.hoisted(() => ({ store: vi.fn(async (_repo: string, _n: number) => null as unknown) }));
vi.mock("@/lib/server/card-store", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/card-store")>("@/lib/server/card-store");
  return { ...actual, readStoreCardFor: calls.store };
});

describe("the /api/card answer for a main that fails its checks", () => {
  beforeEach(() => calls.store.mockReset());

  it("keeps the title and carries the failed tests as facts", async () => {
    calls.store.mockResolvedValue({
      card: {
        repo: "example-org/beacon",
        number: 9178,
        title: "beacon: main fails its checks",
        body: body("FAILED tests/a.py::test_one"),
        status: "ready-for-agent",
        blockedBy: [],
      },
      events: [],
      comments: [],
    });
    const { card } = await import("@/lib/server/card");
    const got = await card("beacon", 9178);
    expect(got?.title).toBe("beacon: main fails its checks");
    expect(got?.facts).toEqual(expect.arrayContaining([["Failed", "tests/a.py::test_one"]]));
  });
});
