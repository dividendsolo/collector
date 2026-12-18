import { describe, expect, it } from "vitest";
import { warnings } from "@/lib/server/warnings";

const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;

const leftover = {
  repo: "beacon",
  card: 703,
  kind: "leftover",
  type: "leftover",
  name: "node fake-supabase.mjs",
  port: 8801,
  seconds: 263113,
};

describe("a process left behind in a card worktree is a priority task (2026-12-07)", () => {
  const rows = warnings({ ...base, machines: [{ name: "buildbox", running: [leftover] }] });
  const row = rows.find((r: any) => r.cardRef?.number === 703);

  it("gets a red row in Can't work", () => {
    expect(row).toMatchObject({ group: "cant-work", level: "error", cardRef: { repo: "beacon", number: 703 } });
  });

  it("names the program, the port, the machine and how long it has run", () => {
    expect(row?.text).toContain("node fake-supabase.mjs");
    expect(row?.text).toContain("8801");
    expect(row?.text).toContain("buildbox");
    expect(row?.text).toContain("3 days");
  });

  it("waits 10 minutes, so a cleanup step like mv never shows", () => {
    const quick = warnings({
      ...base,
      machines: [
        { name: "buildbox", running: [{ ...leftover, card: 997, name: "mv", port: undefined, seconds: 180 }] },
      ],
    });
    expect(quick.filter((r: any) => r.cardRef)).toHaveLength(0);
    const ten = warnings({
      ...base,
      machines: [
        { name: "buildbox", running: [{ ...leftover, card: 997, name: "mv", port: undefined, seconds: 600 }] },
      ],
    });
    expect(ten.filter((r: any) => r.cardRef)).toHaveLength(1);
  });

  it("offers a Debug and fix session for the leftover", () => {
    expect(row?.act).toEqual({
      kind: "debug",
      debug: { leftover: { machine: "buildbox", repo: "beacon", card: 703 } },
    });
  });

  it("gives no row to a run that is working or waiting", () => {
    const busy = warnings({
      ...base,
      machines: [
        {
          name: "buildbox",
          running: [
            { repo: "beacon", card: 1, kind: "build", type: "agent", name: "builder", seconds: 60 },
            {
              repo: "beacon",
              card: 2,
              kind: "build",
              type: "script",
              name: "x",
              seconds: 60,
              wait: { on: "github", until: 9e9 },
            },
          ],
        },
      ],
    });
    expect(busy.filter((r: any) => r.cardRef)).toHaveLength(0);
  });
});
