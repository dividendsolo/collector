import { describe, expect, it } from "vitest";
import { mainChecksPrompt } from "@/lib/server/debug-fix";
import { warnings } from "@/lib/server/warnings";

const base = {
  github: {},
  services: [],
  domains: [],
  ticketsError: null,
  x: null,
  ai: [],
  cfg: { projects: ["example-org/omarchy4mac"] },
} as any;
const at = (b: any, name = "workmac") => warnings({ ...base, machines: [{ name, host_broken: [b] }] });

describe("the row names what failed, not that main is broken (the owner, 2026-12-08: 'Main is not broken, right?')", () => {
  it("says main's tests fail, and the hover lists the failed tests and the count", () => {
    const [row] = at(
      {
        repo: "agent-stack",
        line: "uvx --with pyyaml --with requests pytest -q foreman vps/scripts vps/hooks tools: base 3ab4f6bf7151",
        error: "",
        failed: ["foreman/test_claim.py::test_a_held_card_is_left_alone", "vps/scripts/test_status.py::test_move"],
        summary: "2 failed, 3780 passed",
      },
      "buildbox",
    );
    expect(row.text).toBe("buildbox can't build agent-stack cards: 2 tests fail on main");
    expect(row.tip?.title).toBe("buildbox can't build agent-stack cards: main's tests fail");
    expect(row.tip?.facts).toEqual([
      ["Result", "2 failed, 3780 passed"],
      ["Failed", "foreman/test_claim.py::test_a_held_card_is_left_alone"],
      ["Failed", "vps/scripts/test_status.py::test_move"],
      ["Commit", "3ab4f6b"],
    ]);
  });

  it("says main's build fails when the build step failed", () => {
    const [row] = at({ repo: "collector", line: "bun run build: base 7f3a2b1" });
    expect(row.text).toBe("workmac can't build collector cards: main's build fails");
  });

  it("says the machine is missing a tool when the preflight failed: main is fine", () => {
    const [row] = at({ repo: "northwind", line: "preflight: missing bun; env key RESEND_API_KEY" });
    expect(row.text).toBe("workmac can't build northwind cards: it is missing bun and env key RESEND_API_KEY");
    expect(row.tip?.title).toBe("workmac is missing what northwind needs");
  });

  it("says main's lint fails when the lint step failed", () => {
    const [row] = at({ repo: "collector", line: "bun run lint: base 7f3a2b1" });
    expect(row.text).toBe("workmac can't build collector cards: main's lint fails");
  });
});

describe("the row for a main that fails its checks", () => {
  const real = { repo: "omarchy4mac", line: "Jog CI ci.yml: base 699408145ffa", error: "tests/menu-test.sh failed" };
  const rowFor = (cfg: any) =>
    warnings({ ...base, cfg, machines: [{ name: "workmac", host_broken: [real] }] }).find((r) =>
      r.text.includes("omarchy4mac"),
    );

  it("says in one plain line what is broken and what it stops", () => {
    const [row] = at(real);
    expect(row.text).toBe("workmac can't build omarchy4mac cards: main's tests fail");
  });

  it("keeps the detail for the hover: the suite, the commit and the error", () => {
    const [row] = at(real);
    expect(row.tip).toEqual({
      title: "workmac can't build omarchy4mac cards: main's tests fail",
      text: "Before workmac builds a card, it runs main's checks. They fail, so workmac builds no omarchy4mac cards until they pass again.",
      facts: [
        ["Suite", "the unit tests in GitHub Actions (ci.yml)"],
        ["Commit", "6994081"],
        ["Error", "tests/menu-test.sh failed"],
      ],
    });
  });

  it("links to main's CI runs when the unit tests failed", () => {
    expect(at(real)[0].url).toBe(
      "https://github.com/example-org/omarchy4mac/actions/workflows/ci.yml?query=branch%3Amain",
    );
  });

  it("takes the repo's owner from the config's own projects, never one written here", () => {
    expect(rowFor({ projects: ["acme/omarchy4mac"] })?.url).toBe(
      "https://github.com/acme/omarchy4mac/actions/workflows/ci.yml?query=branch%3Amain",
    );
  });

  it("gives no CI link when no project names the repo's owner", () => {
    expect(rowFor({ projects: [] })?.url).toBeUndefined();
  });

  it("carries a Debug and fix button for that repo on that machine", () => {
    expect(at(real)[0].act).toEqual({ kind: "debug", debug: { fixMain: { machine: "workmac", repo: "omarchy4mac" } } });
  });

  it("shows no command line for a local step", () => {
    const [row] = at({ repo: "omarchy4mac", line: "bun run build: base 7f3a2b1" });
    expect(JSON.stringify([row.text, row.tip])).not.toContain("bun run");
    expect(row.url).toBeUndefined();
  });

  it("never shows when GitHub kept no log of the run: nothing to fix, it clears itself", () => {
    const w = at({ ...real, error: "failed to get run log: log not found" });
    expect(w.some((x) => x.text.includes("omarchy4mac"))).toBe(false);
  });
});

describe("a red main the foreman filed a card for", () => {
  const carded = {
    repo: "omarchy4mac",
    line: "Jog CI ci.yml: base 699408145ffa card #398",
    error: "tests/menu-test.sh failed",
  };

  it("gives no Priority tasks row: the card on the board is the work", () => {
    expect(at(carded).some((x) => x.act)).toBe(false);
    expect(at(carded).some((x) => x.text.includes("omarchy4mac"))).toBe(false);
  });

  it("keeps the row when the filing wrote no card: a failed filing is never silent", () => {
    const uncarded = { ...carded, line: "Jog CI ci.yml: base 699408145ffa" };
    expect(at(uncarded)[0].act).toEqual({
      kind: "debug",
      debug: { fixMain: { machine: "workmac", repo: "omarchy4mac" } },
    });
  });

  it("keeps the row for a preflight marker, card or not, and never shows the card tail", () => {
    const plain = at({ repo: "northwind", line: "preflight: missing bun" });
    expect(plain[0].act).toEqual({ kind: "debug", debug: { fixMain: { machine: "workmac", repo: "northwind" } } });
    expect(plain[0].tip?.facts).toEqual([["Missing", "bun"]]);
    const withCard = at({ repo: "northwind", line: "preflight: missing bun card #401" });
    expect(withCard[0].act).toEqual({ kind: "debug", debug: { fixMain: { machine: "workmac", repo: "northwind" } } });
    expect(JSON.stringify(withCard[0])).not.toContain("card #401");
  });
});

describe("the Debug and fix session for a failing main", () => {
  const p = mainChecksPrompt(
    { machine: "buildbox", ssh: "user@buildbox", local: false },
    { repo: "omarchy4mac", step: "Jog CI ci.yml", sha: "6994081", error: "tests/menu-test.sh failed" },
    "~/.hermes/foreman",
    { diagnosing: "diagnosing-bugs" },
  );

  it("is one line: the diagnosing-bugs skill's own command and the facts", () => {
    expect(p.split("\n")).toHaveLength(1);
    expect(p.startsWith("/skill:diagnosing-bugs ")).toBe(true);
  });

  it("names the repo, the machine, the step and the error", () => {
    expect(p).toContain("omarchy4mac");
    expect(p).toContain("buildbox");
    expect(p).toContain("Jog CI ci.yml");
    expect(p).toContain("tests/menu-test.sh failed");
  });

  it("points at the foreman's log and marker on that machine", () => {
    expect(p).toContain("ssh user@buildbox");
    expect(p).toContain("~/.hermes/foreman/base-gate-omarchy4mac.log");
    expect(p).toContain("~/.hermes/foreman/host-broken-omarchy4mac");
  });

  it("reads the log and marker from the configured foreman_dir (collector-private#589)", () => {
    const moved = mainChecksPrompt(
      { machine: "buildbox", ssh: "user@buildbox", local: false },
      { repo: "omarchy4mac", step: "", sha: "" },
      "/srv/orch",
    );
    expect(moved).toContain("cat /srv/orch/base-gate-omarchy4mac.log");
    expect(moved).toContain("cat /srv/orch/host-broken-omarchy4mac");
    expect(moved).not.toContain(".hermes/foreman");
  });

  it("gives no steps of its own: the skill holds the steps", () => {
    expect(p).not.toMatch(/failing test|shipit|tmux|^\s*1\.|Do this/im);
  });

  it("refuses a repo name that is not one", () => {
    expect(() =>
      mainChecksPrompt(
        { machine: "buildbox", ssh: null, local: true },
        { repo: "a; rm -rf ~", step: "", sha: "" },
        "~/.hermes/foreman",
      ),
    ).toThrow();
  });
});
