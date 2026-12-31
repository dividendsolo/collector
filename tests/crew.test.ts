import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { clockTime } from "@/lib/clock";
import {
  type CrewMachine,
  crewFigures,
  crewRows,
  type FreeCrewRow,
  gateSections,
  type IdleCrewRow,
  type PausedCrewRow,
  POSITION_ICONS,
  sectionStates,
  type UnreachableCrewRow,
  type WaitingCrewRow,
  type WorkingCrewRow,
} from "@/lib/crew";
import { PAGE_CSS } from "./page-css";

const savedTZ = process.env.TZ;
process.env.TZ = "America/New_York";
afterAll(() => {
  if (savedTZ === undefined) delete process.env.TZ;
  else process.env.TZ = savedTZ;
});

const live = vi.hoisted(() => ({ machines: [] as unknown[] }));
vi.mock("@/components/data", () => ({ useLive: () => ({ state: { machines: live.machines } }) }));

const NOW = Date.parse("2026-11-23T14:00:00-05:00");
const FOREMAN = {
  scheduler: "Hermes",
  name: "foreman",
  profile: "default",
  agent: false,
  schedule_raw: "* * * * *",
  last_run_at: "2026-11-23T13:59:20-05:00",
  next_run_at: "2026-11-23T14:01:00",
};
const WAITING = {
  scheduler: "Hermes (waiter)",
  name: "waiter",
  profile: "waiter",
  agent: true,
  schedule: "every 60m",
  schedule_raw: "every 60m",
  last_run_at: "2026-11-23T10:22:00",
  next_run_at: "2026-11-23T14:54:00",
};
const free = (slot: string, role: string) => ({ slot, role, state: "free" });
const WORKMAC = {
  name: "workmac",
  jobs: [FOREMAN, WAITING],
  crew: {
    paused: false,
    waiting_profile: "waiter",
    slots: [
      {
        slot: "build-1",
        role: "build",
        state: "held",
        repo: "situation",
        card: 920,
        profile: "situation-builder",
        seconds: 2040,
      },
      free("build-2", "build"),
      {
        slot: "review",
        role: "review",
        state: "held",
        repo: "collector",
        card: 55,
        profile: "collector-reviewer",
        seconds: 360,
      },
    ],
  },
};
const BUILDBOX = {
  name: "buildbox",
  jobs: [{ ...FOREMAN, last_run_at: "2026-11-23T13:59:40-05:00" }],
  crew: { paused: false, slots: [free("build-1", "build"), free("build-2", "build"), free("review", "review")] },
};
const view = (rows: ReturnType<typeof crewRows>) => rows.map((r) => [r.machine, r.position, r.filledBy, r.now]);

describe("the Crew panel's rows (collector#231)", () => {
  it("lists each machine's positions, what fills them and what each does now", () => {
    const rows = crewRows([WORKMAC, BUILDBOX] as unknown as CrewMachine[], NOW);
    expect(view(rows)).toEqual([
      ["workmac", "foreman", "script, every minute", "last 1:59 PM | next 2:01 PM"],
      ["buildbox", "foreman", "script, every minute", "last 1:59 PM | next 2:01 PM"],
      ["workmac", "builder 1", "agent, situation-builder", "building situation#920 | 34 min"],
      ["workmac", "builder 2", "agent", "☕ getting coffee"],
      ["buildbox", "builder 1", "agent", "☕ getting coffee"],
      ["buildbox", "builder 2", "agent", "☕ getting coffee"],
      ["workmac", "reviewer", "agent, collector-reviewer", "reviewing collector#55 | 6 min"],
      ["buildbox", "reviewer", "agent", "☕ getting coffee"],
      ["workmac", "waiting crew", "agent, hourly", "last 10:22 AM | next 2:54 PM"],
    ]);
    expect((rows.find((r) => r.position === "builder 1") as WorkingCrewRow | undefined)?.card).toEqual({
      repo: "situation",
      number: 920,
    });
    expect((rows.find((r) => r.position === "foreman") as { card?: unknown } | undefined)?.card).toBeUndefined();
  });

  it("gives every position a one-sentence job description for its hover", () => {
    for (const r of crewRows([WORKMAC] as unknown as CrewMachine[], NOW)) expect(r.tip).toMatch(/^[A-Z][^.]+\.$/);
  });

  it("reads unreachable on every row of a machine that does not answer, never free", () => {
    for (const m of [
      { ...BUILDBOX, error: "ssh: connect timed out", stale: true },
      { name: "buildbox", error: "no route" },
    ]) {
      const rows = crewRows([m] as unknown as CrewMachine[], NOW);
      expect(rows.length).toBeGreaterThanOrEqual(1);
      for (const r of rows) expect(r.now).toBe("unreachable");
      expect((rows[0] as { card?: unknown }).card).toBeUndefined();
    }
  });

  it("reads paused on the builder and reviewer rows of a paused machine", () => {
    const rows = crewRows([{ ...WORKMAC, crew: { ...WORKMAC.crew, paused: true } }] as unknown as CrewMachine[], NOW);
    const slots = rows.filter((r) => r.position.startsWith("builder") || r.position === "reviewer");
    expect(slots.map((r) => r.now)).toEqual(["paused", "paused", "paused"]);
    expect(rows.find((r) => r.position === "waiting crew")?.now).toBe("last 10:22 AM | next 2:54 PM");
  });

  it("gives a machine whose config names no waiting profile no waiting crew row", () => {
    expect(crewRows([BUILDBOX] as unknown as CrewMachine[], NOW).map((r) => r.position)).not.toContain("waiting crew");
  });

  it("gives a machine with no foreman no rows", () => {
    expect(crewRows([{ name: "laptop", jobs: [], crew: null }] as unknown as CrewMachine[], NOW)).toEqual([]);
  });

  it("never says busy or starting: a held slot whose card is not known yet says the foreman checks a card", () => {
    const m = { ...BUILDBOX, crew: { paused: false, slots: [{ slot: "build-1", role: "build", state: "held" }] } };
    const row = crewRows([m] as unknown as CrewMachine[], NOW).find((r) => r.position === "builder 1");
    expect(row?.now).toBe("foreman: claiming a card");
    expect(crewRows([m] as unknown as CrewMachine[], NOW).some((r) => r.now.includes("busy"))).toBe(false);
  });
});

describe("the foreman and waiting crew rows say the last run and the next (collector#266)", () => {
  const timed = (jobs: object[]) =>
    crewRows(
      [
        { name: "workmac", jobs, crew: { paused: false, slots: [], waiting_profile: "waiter" } },
      ] as unknown as CrewMachine[],
      NOW,
    ).map((r) => r.now);

  it("shows both for a job that has run and has a next run", () => {
    expect(timed([FOREMAN, WAITING])).toEqual(["last 1:59 PM | next 2:01 PM", "last 10:22 AM | next 2:54 PM"]);
  });

  it("shows the last part alone for a job with no next run", () => {
    expect(
      timed([
        { ...FOREMAN, next_run_at: null },
        { ...WAITING, next_run_at: null },
      ]),
    ).toEqual(["last 1:59 PM", "last 10:22 AM"]);
  });

  it("shows the next run alone when the job has never run", () => {
    expect(
      timed([
        { ...FOREMAN, last_run_at: null },
        { ...WAITING, last_run_at: null },
      ]),
    ).toEqual(["next 2:01 PM", "next 2:54 PM"]);
  });

  it("falls back to the job's own schedule when it has neither time", () => {
    expect(
      timed([
        { ...FOREMAN, last_run_at: null, next_run_at: null },
        { ...WAITING, last_run_at: null, next_run_at: null },
      ]),
    ).toEqual(["no run yet", "runs every 60m"]);
  });
});

describe("the foreman and waiting crew rows stay when their jobs run from launchd (the owner, 2026-12-09)", () => {
  const launchd = (name: string, schedule: string) => ({
    scheduler: "launchd",
    id: `com.example.${name}`,
    name,
    schedule,
    agent: false,
    last_run_at: null,
    next_run_at: null,
  });
  const rows = crewRows(
    [
      {
        name: "workmac",
        jobs: [launchd("foreman", "every 1 min"), launchd("waiter", "every 60 min")],
        crew: { paused: false, slots: [], waiting_profile: "waiter" },
      },
    ] as unknown as CrewMachine[],
    NOW,
  );

  it("keeps the foreman row", () => {
    expect(rows.map((r) => r.position)).toContain("foreman");
  });

  it("keeps the waiting crew row", () => {
    expect(rows.map((r) => r.position)).toContain("waiting crew");
  });
});

describe("the waiting crew row on a machine that runs it from a systemd timer", () => {
  const timer = {
    scheduler: "systemd",
    id: "waiter.timer",
    name: "waiter",
    schedule: "",
    agent: false,
    last_run_at: null,
    next_run_at: null,
  };
  const live = {
    repo: "situation",
    card: 920,
    step: "triaging",
    doing: "situation#920",
    checks: ["situation#920", "situation#921"],
    at: 0,
    since: NOW / 1000 - 60,
    stepSince: NOW / 1000 - 60,
  };
  const row = (jobs: object[], waiting?: object) =>
    crewRows(
      [
        { name: "buildbox", jobs, crew: { paused: false, slots: [], waiting_profile: "waiter", waiting } },
      ] as unknown as CrewMachine[],
      NOW,
    ).find((r) => r.position === "waiting crew");

  it("shows the crew between runs", () => {
    expect(row([timer])).toMatchObject({ state: "idle", filledBy: "script" });
  });

  it("shows the card of a live run", () => {
    expect(row([timer], live)).toMatchObject({ state: "working", card: { repo: "situation", number: 920 } });
  });

  it("shows a live run whose timer is off", () => {
    expect(row([], live)).toMatchObject({ state: "working", card: { repo: "situation", number: 920 } });
  });

  it("shows no crew where there is no job and no live run", () => {
    expect(row([])).toBeUndefined();
  });
});

describe("the long-running foreman's row says what it is doing, not its last run (the owner, 2026-12-16)", () => {
  const nowS = NOW / 1000;
  const foremanRow = (foreman: object) =>
    crewRows(
      [{ name: "workmac", jobs: [FOREMAN], crew: { paused: false, slots: [], foreman } }] as unknown as CrewMachine[],
      NOW,
    ).find((r) => r.position === "foreman") as IdleCrewRow | undefined;

  it("shows the foreman's newest line in Doing now, with no last and next", () => {
    const row = foremanRow({ doing: "nothing to review or build", at: nowS - 30 });
    expect(row?.now).toBe("nothing to review or build");
    expect(row?.last).toBeUndefined();
    expect(row?.next).toBeUndefined();
    expect(row?.wait).toBeUndefined();
  });

  it("keeps the foreman row on a machine whose foreman runs as a service no job list names", () => {
    const rows = crewRows(
      [
        {
          name: "buildbox",
          jobs: [],
          crew: { paused: false, slots: [], foreman: { doing: "nothing to review or build", at: nowS - 30 } },
        },
      ] as unknown as CrewMachine[],
      NOW,
    );
    expect(rows.find((r) => r.position === "foreman")?.now).toBe("nothing to review or build");
  });

  const quietAt = nowS - 45 * 60;

  it("says no cards are ready while a quiet foreman still makes its passes", () => {
    const row = foremanRow({ doing: "old line", at: quietAt, beat: nowS - 60 });
    expect(row?.now).toBe("no cards ready");
    expect(row?.calm).toBe(true);
    expect(row?.stopped).toBeUndefined();
  });

  it("says the crew is at work when a quiet foreman has a card in a slot", () => {
    const slots = [{ slot: "build-1", role: "build", state: "held", repo: "situation", card: 7, seconds: 60 }];
    const rows = crewRows(
      [
        {
          name: "workmac",
          jobs: [],
          crew: { paused: false, slots, foreman: { doing: "old line", at: quietAt, beat: nowS - 60 } },
        },
      ] as unknown as CrewMachine[],
      NOW,
    );
    expect(rows.find((r) => r.position === "foreman")?.now).toBe("crew at work");
  });

  it("says paused, not no cards ready, while a quiet foreman is paused", () => {
    const foreman = { doing: "old line", at: quietAt, beat: nowS - 60 };
    const rows = crewRows(
      [{ name: "workmac", jobs: [], crew: { paused: true, slots: [], foreman } }] as unknown as CrewMachine[],
      NOW,
    );
    expect(rows.find((r) => r.position === "foreman")?.now).toBe("paused");
  });

  it("says a foreman that makes no passes has stopped, and since when", () => {
    const beat = nowS - 6 * 60;
    const row = foremanRow({ doing: "old line", at: quietAt, beat });
    const when = clockTime(new Date(beat * 1000).toISOString(), { hour: "numeric", minute: "2-digit" });
    expect(row?.now).toBe(`stopped at ${when}`);
    expect(row?.stopped).toBe(true);
  });

  it("draws the idle foreman in the muted color and a stopped one in red", async () => {
    const { CrewPanel } = await import("@/components/crew");
    const draw = (beat: number) => {
      const foreman = { doing: "old line", at: Date.now() / 1000 - 2700, beat };
      live.machines = [{ name: "workmac", jobs: [], crew: { paused: false, slots: [], foreman } }];
      return renderToStaticMarkup(createElement(CrewPanel));
    };
    expect(draw(Date.now() / 1000 - 60)).toContain('class="sub wide crew-wide">no cards ready<');
    expect(draw(Date.now() / 1000 - 600)).toMatch(/crew-stopped">stopped at /);
    expect(PAGE_CSS).toMatch(/td\.crew-stopped \{[^}]*color: var\(--red\);/);
  });

  it("says the foreman has gone quiet when its log has not moved for 5 minutes", () => {
    const at = nowS - 6 * 60;
    const row = foremanRow({ doing: "nothing to review or build", at });
    const when = clockTime(new Date(at * 1000).toISOString(), { hour: "numeric", minute: "2-digit" });
    expect(row?.now).toBe(`no word since ${when}`);
    expect(row?.wait).toBe(true);
  });
});

describe("the Dashboard's top row (collector#231)", () => {
  const source = readFileSync(path.join(__dirname, "..", "components", "dashboard.tsx"), "utf8");
  const dashboard = source.slice(source.indexOf("export function Dashboard()"));
  it("holds Priority tasks and Crew side by side in a pair", () => {
    expect(dashboard).toMatch(/<div className="pair">\s*<PriorityTasks \/>\s*<CrewPanel \/>\s*<\/div>/);
  });
});

describe("Doing now says what the crew is actually doing (collector#310)", () => {
  const withStep = (step?: string) => ({
    name: "buildbox",
    jobs: [FOREMAN],
    crew: {
      paused: false,
      slots: [
        {
          slot: "build-1",
          role: "build",
          state: "held",
          repo: "situation",
          card: 1212,
          seconds: 180,
          ...(step ? { step } : {}),
        },
        free("build-2", "build"),
        free("review", "review"),
      ],
    },
  });

  const builderRow = (m: object) => {
    const r = crewRows([m] as unknown as CrewMachine[], NOW).find((row) => row.position === "builder 1") as
      | WorkingCrewRow
      | WaitingCrewRow
      | undefined;
    if (!r) throw new Error("no builder 1 row");
    return r;
  };

  it("names the step a held slot is on, with the card and the elapsed time", () => {
    const r = builderRow(withStep("building"));
    expect(r.step).toBe("building");
    expect(r.now).toBe("building situation#1212 | 3 min");
  });

  it("carries each of the foreman's steps through", () => {
    for (const step of [
      "claiming",
      "preparing",
      "building",
      "verifying",
      "reviewing",
      "opening the PR",
      "saving work",
      "merging",
    ]) {
      expect(builderRow(withStep(step)).step).toBe(step);
    }
  });

  it("names the slot's own work when the foreman wrote no step", () => {
    const r = builderRow(withStep());
    expect(r.step).toBe("building");
    expect(r.now).toBe("building situation#1212 | 3 min");
  });

  it("still says getting coffee, paused and unreachable without a step", () => {
    expect(crewRows([BUILDBOX] as unknown as CrewMachine[], NOW).find((r) => r.position === "builder 1")?.now).toBe(
      "☕ getting coffee",
    );
    const paused = { ...BUILDBOX, crew: { ...BUILDBOX.crew, paused: true } };
    expect(crewRows([paused] as unknown as CrewMachine[], NOW).find((r) => r.position === "builder 1")?.now).toBe(
      "paused",
    );
  });
});

describe("the merged Doing now column keeps what Filled by carried (collector#310)", () => {
  it("carries a held slot's profile, and no cadence: the two times say it (the owner, 2026-12-04)", () => {
    const rows = crewRows([WORKMAC] as unknown as CrewMachine[], NOW);
    const at = (position: string) =>
      rows.find((r) => r.position === position) as
        | WorkingCrewRow
        | WaitingCrewRow
        | FreeCrewRow
        | UnreachableCrewRow
        | PausedCrewRow
        | IdleCrewRow
        | undefined;
    expect((at("builder 1") as WorkingCrewRow | undefined)?.profile).toBe("situation-builder");
    expect((at("builder 2") as { profile?: string } | undefined)?.profile).toBeUndefined();
    expect((at("foreman") as (IdleCrewRow & { cadence?: string }) | undefined)?.cadence).toBeUndefined();
    expect((at("waiting crew") as (IdleCrewRow & { cadence?: string }) | undefined)?.cadence).toBeUndefined();
  });

  it("carries no profile or cadence for an unreachable machine", () => {
    const rows = crewRows([{ ...WORKMAC, error: "down" }] as unknown as CrewMachine[], NOW);
    for (const r of rows) {
      expect((r as { profile?: string }).profile).toBeUndefined();
      expect((r as { cadence?: string }).cadence).toBeUndefined();
    }
  });
});

describe("the Position column shows an icon for each position (collector#385)", () => {
  const sprite = readFileSync(path.join(__dirname, "..", "components", "ui.tsx"), "utf8");
  const drawn = new Set([...sprite.matchAll(/<symbol id="i-([a-z-]+)"/g)].map((m) => m[1]));
  const everyPosition = crewRows([{ ...WORKMAC, error: "no route" }] as unknown as CrewMachine[], NOW).map(
    (r) => r.position,
  );

  it("reads every position the crew can have off the panel's own vocabulary", () => {
    expect(everyPosition).toEqual(["foreman", "builder 1", "builder 2", "reviewer", "waiting crew"]);
  });

  it("gives every position an icon the sprite draws, so a new position without one fails", () => {
    for (const position of everyPosition) {
      const icon = POSITION_ICONS[position];
      expect(icon, `${position} has no icon`).toBeDefined();
      expect(drawn.has(icon), `#i-${icon} is not in the sprite`).toBe(true);
    }
  });

  it("gives builder 1 and builder 2 one icon, and a slot the foreman does not know the bot", () => {
    expect(POSITION_ICONS["builder 1"]).toBe(POSITION_ICONS["builder 2"]);
    const rows = crewRows(
      [
        { ...BUILDBOX, crew: { paused: false, slots: [{ slot: "sweep", role: "merge", state: "free" }] } },
      ] as unknown as CrewMachine[],
      NOW,
    );
    const sweep = rows.find((r) => r.position === "sweep");
    expect(sweep?.icon).toBe("bot");
  });

  it("draws each position at the sidebar's icon size, in its own cell class", async () => {
    const css = PAGE_CSS;
    const size = (selector: string) => {
      const at = css.indexOf(`  ${selector} {`);
      expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
      const rule = css.slice(at, css.indexOf("}", at));
      return [rule.match(/width:\s*(\d+px)/)?.[1], rule.match(/height:\s*(\d+px)/)?.[1]];
    };
    expect(size("table.crew td.position svg.crew-i")).toEqual(size(".rail a.item svg.app-i"));
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [WORKMAC];
    expect(renderToStaticMarkup(createElement(CrewPanel))).toMatch(
      /<td class="position"><span class="crew-agent"[^>]*aria-label="builder 1"/,
    );
  });

  it("draws the positions from Lucide's own paths, as the rest of the sprite is", () => {
    const symbol = (id: string) =>
      sprite.slice(
        sprite.indexOf(`<symbol id="i-${id}"`),
        sprite.indexOf("</symbol>", sprite.indexOf(`<symbol id="i-${id}"`)),
      );
    expect(symbol("builder")).toContain('d="m15 12-9.373 9.373a1 1 0 0 1-3.001-3L12 9"');
    expect(symbol("reviewer")).toContain('d="m8 11 2 2 4-4"');
    expect(symbol("reviewer")).toContain('<circle cx="11" cy="11" r="8"');
    expect(symbol("foreman")).toContain('<rect x="2" y="15" width="20" height="4" rx="1"');
    expect(symbol("crew")).toContain('d="M16 3.128a4 4 0 0 1 0 7.744"');
  });

  it("draws the icon in the cell instead of the position text, named for a screen reader", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [WORKMAC];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain('href="#i-builder"');
    expect(html).toContain('href="#i-reviewer"');
    expect(html).toContain('href="#i-foreman"');
    expect(html).toContain('href="#i-crew"');
    expect(html).toContain('aria-label="builder 1"');
    expect(html).toContain('data-tip-title="waiting crew"');
    expect(html).not.toMatch(/>builder 1</);
    expect(html).not.toMatch(/>waiting crew</);
  });
});

describe("the profile a crew position runs in", () => {
  it("shows in the position icon's hover, not in the row", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [WORKMAC];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).not.toContain("· situation-builder");
    expect(html).toContain(
      `data-tip-facts="${JSON.stringify([["Profile", "situation-builder"]]).replace(/"/g, "&quot;")}"`,
    );
  });
});

describe("the Crew panel's order", () => {
  it("puts each machine's foreman first, then its builders, gates and reviewers, and the waiting crew last", () => {
    const busyBuildbox = {
      ...BUILDBOX,
      crew: {
        paused: false,
        slots: [
          free("build-1", "build"),
          { slot: "build-2", role: "build", state: "held", repo: "northwind", card: 986, seconds: 60 },
          free("review", "review"),
        ],
      },
    };
    expect(
      crewRows([WORKMAC, busyBuildbox] as unknown as CrewMachine[], NOW).map((r) => `${r.machine} ${r.position}`),
    ).toEqual([
      "workmac foreman",
      "buildbox foreman",
      "workmac builder 1",
      "workmac builder 2",
      "buildbox builder 1",
      "buildbox builder 2",
      "workmac reviewer",
      "buildbox reviewer",
      "workmac waiting crew",
    ]);
  });

  it("gives the gate its own row on the machine running it, under that machine's builders", () => {
    const verifying = {
      ...BUILDBOX,
      crew: {
        paused: false,
        slots: [free("build-1", "build"), free("build-2", "build"), free("review", "review")],
        gates: [
          {
            repo: "collector",
            card: 883,
            seconds: 317,
            doing: "linting",
            checks: ["typechecking", "linting"],
            at: 1,
          },
        ],
      },
    };
    const rows = crewRows([{ ...BUILDBOX, name: "workmac" }, verifying] as unknown as CrewMachine[], NOW).filter(
      (r) => r.machine === "buildbox",
    );
    const order = rows.map((r) => `${r.machine} ${r.now}`);
    expect(order).toContain("buildbox gate: linting collector#883 | 5 min");
    const by = rows.map((r) => r.position);
    expect(by.indexOf("gate")).toBeGreaterThan(by.indexOf("foreman"));
    expect(by.indexOf("gate")).toBeLessThan(by.indexOf("reviewer"));
  });

  it("puts each machine's foreman first, the slots under them by role, and the waiting crew last", () => {
    const reviewing = {
      ...WORKMAC,
      crew: {
        paused: false,
        waiting_profile: "waiter",
        slots: [
          free("build-1", "build"),
          free("build-2", "build"),
          { slot: "review", role: "review", state: "held", repo: "collector", card: 883, seconds: 85 },
        ],
      },
    };
    expect(
      crewRows([reviewing, BUILDBOX] as unknown as CrewMachine[], NOW).map((r) => `${r.machine} ${r.position}`),
    ).toEqual([
      "workmac foreman",
      "buildbox foreman",
      "workmac builder 1",
      "workmac builder 2",
      "buildbox builder 1",
      "buildbox builder 2",
      "workmac reviewer",
      "buildbox reviewer",
      "workmac waiting crew",
    ]);
  });
});

describe("a card in the merge step", () => {
  const merging = {
    ...WORKMAC,
    crew: {
      paused: false,
      slots: [
        { slot: "review", role: "review", state: "held", repo: "beacon", card: 736, step: "merging", seconds: 30 },
      ],
    },
  };

  it("keeps the reviewer's own row: the merge is the script's work, so the row waits", () => {
    const row = crewRows([merging] as unknown as CrewMachine[], NOW).find((r) => r.position === "reviewer") as
      | WaitingCrewRow
      | undefined;
    if (!row) throw new Error("no reviewer row");
    expect(row.icon).toBe("reviewer");
    expect(row.position).toBe("reviewer");
    expect(row.filledBy).toBe("agent");
    expect(row.state).toBe("waiting");
    expect(row.step).toBe("merging");
    expect(row.tip).toMatch(/merge/i);
  });
});

describe("a card in the verify step", () => {
  const verifying = {
    ...WORKMAC,
    crew: {
      paused: false,
      slots: [free("build-1", "build"), free("build-2", "build"), free("review", "review")],
      gates: [
        {
          repo: "beacon",
          card: 736,
          seconds: 91,
          doing: "unit testing",
          checks: ["typechecking", "unit testing", "linting"],
          at: 1,
        },
      ],
    },
  };

  it("gives the gate its own row with the gate icon, its check, its card and its time, and leaves every builder free", () => {
    const rows = crewRows([verifying] as unknown as CrewMachine[], NOW);
    const gate = rows.find((r) => r.position === "gate") as WorkingCrewRow | undefined;
    expect(gate?.icon).toBe("gate");
    expect(gate?.figure).toBe("verify");
    expect(gate?.state).toBe("working");
    expect(gate?.now).toBe("gate: unit testing beacon#736 | 2 min");
    expect(gate?.card).toEqual({ repo: "beacon", number: 736 });
    expect(gate?.gate?.doing).toBe("unit testing");
    expect(gate?.tip).toMatch(/verify gate/i);
    const builders = rows.filter((r) => r.position.startsWith("builder"));
    expect(builders).toHaveLength(2);
    expect(builders.every((r) => r.state === "free" && !(r as { gate?: unknown }).gate)).toBe(true);
  });

  it("draws the gate icon and the check in Doing now, never a gate check on a builder row", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [verifying];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain('data-tip-title="gate"');
    expect(html).toContain('href="#i-gate"');
    expect(html).toContain('aria-label="builder 2"');
    expect(html.match(/href="#i-builder"/g)).toHaveLength(2);
    expect(html.match(/href="#i-foreman"/g)).toHaveLength(1);
    expect(html).toContain("unit testing");
    expect(html).not.toMatch(/<td[^>]*aria-label="builder [12]"[^>]*>[\s\S]*?crew-gate/);
  });

  it("gives each row its own key, beside the foreman's own row on the same machine", () => {
    const rows = crewRows([{ ...verifying, jobs: [FOREMAN] }] as unknown as CrewMachine[], NOW);
    expect(rows.map((r) => r.position)).toEqual(["foreman", "builder 1", "builder 2", "gate", "reviewer"]);
    const keys = rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("drops the gate row when the gate ends and leaves the builders free", () => {
    const ended = { ...verifying, crew: { ...verifying.crew, gates: [] } };
    const rows = crewRows([ended] as unknown as CrewMachine[], NOW);
    expect(rows.some((r) => r.position === "gate")).toBe(false);
    expect(rows.filter((r) => r.position.startsWith("builder")).every((r) => r.state === "free")).toBe(true);
  });

  it("words a queued gate as waiting for the gate, with its card and time", () => {
    const queued = {
      ...verifying,
      crew: { ...verifying.crew, gates: [{ repo: "beacon", card: 736, seconds: 120, waitingForGate: true }] },
    };
    const gate = crewRows([queued] as unknown as CrewMachine[], NOW).find((r) => r.position === "gate") as
      | WorkingCrewRow
      | undefined;
    expect(gate?.now).toBe("waiting for the gate beacon#736 | 2 min");
    expect(gate?.gate).toBeUndefined();
  });

  it("heads the column Agent, not Position", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [verifying];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain("<th>Agent</th>");
    expect(html).not.toContain("<th>Position</th>");
  });
});

describe("the time a position has worked on its card", () => {
  it("follows the card in its own aligned time track, not after a comma (the owner, 2026-12-07: line them up)", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [WORKMAC];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toMatch(/<span class="crew-time" data-tone="amber">34:\d\d<\/span>/);
    expect(html).not.toMatch(/, 34[: ]/);
  });
});

describe("the card a crew position works on", () => {
  it("is the repo's favicon and the card number, with no repo name beside it", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [WORKMAC];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain(">#920<");
    expect(html).not.toMatch(/>[\w.-]+#920</);
  });
});

describe("the foreman row while GitHub pauses this machine's calls", () => {
  const until = Math.floor(NOW / 1000) + 300;
  const paused = { ...WORKMAC, crew: { ...WORKMAC.crew, gh: [{ kind: "rest", why: "secondary", until }] } };

  const back = clockTime(new Date(until * 1000).toISOString(), { hour: "numeric", minute: "2-digit" });

  it("says the foreman waits on GitHub, and until when, in the page's own clock", () => {
    const foreman = crewRows([paused] as unknown as CrewMachine[], NOW).find((r) => r.position === "foreman") as
      | IdleCrewRow
      | PausedCrewRow
      | undefined;
    expect(foreman?.now).toBe(`waiting on GitHub (rate limit), back at ${back}`);
    expect(foreman?.wait).toBe(true);
  });

  it("drops a pause that is over", () => {
    const over = {
      ...WORKMAC,
      crew: { ...WORKMAC.crew, gh: [{ kind: "rest", why: "secondary", until: until - 600 }] },
    };
    const foreman = crewRows([over] as unknown as CrewMachine[], NOW).find((r) => r.position === "foreman") as
      | IdleCrewRow
      | undefined;
    expect(foreman?.now).toBe("last 1:59 PM | next 2:01 PM");
    expect(foreman?.wait).toBeUndefined();
  });

  it("draws the waiting foreman row in amber", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [paused];
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const html = renderToStaticMarkup(createElement(CrewPanel));
    vi.useRealTimers();
    expect(html).toMatch(/<td[^>]*class="[^"]*\bwaiting\b[^"]*"[^>]*>waiting on GitHub \(rate limit\), back at /);
    expect(html).toContain(`back at ${back}`);
  });
});

describe("the Crew panel's card links", () => {
  it("put the repo's favicon before each card a slot works on", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [WORKMAC];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toMatch(
      /<img[^>]*class="repo-mark analytics-repo-mark card-tip-repo-mark running-repo-mark"[^>]*src="\/api\/repo-icon\/situation[^"]*"[^>]*>[\s\S]*?>#920</,
    );
    expect(html).toContain('data-repo="situation"');
  });
});

describe("the row state the Crew page reads (collector#506)", () => {
  it("marks a held slot working, a free slot free and a job idle", () => {
    const rows = crewRows([WORKMAC] as unknown as CrewMachine[], NOW);
    expect(rows.map((r) => `${r.position}:${r.state}`)).toEqual([
      "foreman:idle",
      "builder 1:working",
      "builder 2:free",
      "reviewer:working",
      "waiting crew:idle",
    ]);
  });

  it("marks every row of a paused machine paused, and its foreman too", () => {
    const rows = crewRows([{ ...WORKMAC, crew: { ...WORKMAC.crew, paused: true } }] as unknown as CrewMachine[], NOW);
    expect(rows.filter((r) => r.position !== "waiting crew").every((r) => r.state === "paused")).toBe(true);
  });

  it("marks every row of an unreachable machine unreachable, carrying its reason", () => {
    const rows = crewRows(
      [{ ...WORKMAC, error: "ssh: connect timed out", crew: null }] as unknown as CrewMachine[],
      NOW,
    );
    expect(rows.every((r) => r.state === "unreachable")).toBe(true);
    expect(rows.every((r) => (r as UnreachableCrewRow).reason === "ssh: connect timed out")).toBe(true);
  });
});

describe("a card being verified or merged never redraws its agent (collector#554)", () => {
  const held = (slot: string, role: string, repo: string, card: number, step: string, seconds: number) => ({
    slot,
    role,
    state: "held",
    repo,
    card,
    step,
    seconds,
  });
  const machine = (slots: object[]) => ({ name: "buildbox", jobs: [FOREMAN], crew: { paused: false, slots } });
  const twoBuildersVerifying = machine([
    held("build-1", "build", "dividend-solo", 611, "verifying", 120),
    held("build-2", "build", "beacon", 749, "verifying", 300),
    free("review", "review"),
  ]);

  it("gives each builder its own row while two cards verify, and one foreman row", () => {
    const rows = crewRows([twoBuildersVerifying] as unknown as CrewMachine[], NOW);
    expect(rows.filter((r) => r.position === "foreman")).toHaveLength(1);
    expect(rows.filter((r) => r.position.startsWith("builder"))).toHaveLength(2);
    expect(rows.map((r) => r.position).sort()).toEqual(["builder 1", "builder 2", "foreman", "reviewer"]);
  });

  it("keeps the builder's own icon and name, reads it as waiting, and keeps the step in Doing now", () => {
    const rows = crewRows(
      [
        machine([
          held("build-2", "build", "collector", 553, "verifying", 120),
          free("build-1", "build"),
          free("review", "review"),
        ]),
      ] as unknown as CrewMachine[],
      NOW,
    );
    const row = rows.find((r) => r.position === "builder 2") as WaitingCrewRow | undefined;
    expect(row?.icon).toBe("builder");
    expect(row?.state).toBe("waiting");
    expect(row?.step).toBe("verifying");
    expect(row?.now).toBe("verifying collector#553 | 2 min");
    expect(row?.key).toBe("buildbox-build-2");
    expect(row?.filledBy).toBe("agent");
    expect(row?.tip).toBe(
      "The builder is done. The verify gate runs the card's own checks on its branch, apart from the build slots.",
    );
  });

  it("keeps a reviewer's row while its card merges", () => {
    const rows = crewRows(
      [
        machine([
          free("build-1", "build"),
          free("build-2", "build"),
          held("review", "review", "beacon", 736, "merging", 30),
        ]),
      ] as unknown as CrewMachine[],
      NOW,
    );
    const row = rows.find((r) => r.position === "reviewer") as WorkingCrewRow | undefined;
    expect(row?.icon).toBe("reviewer");
    expect(row?.state).toBe("waiting");
    expect(row?.step).toBe("merging");
    expect(row?.now).toBe("merging beacon#736 | 1 min");
  });

  it("draws the builder's own row, never a second foreman, with the blue live dot on it", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [twoBuildersVerifying];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html.match(/href="#i-foreman"/g)).toHaveLength(1);
    expect(html.match(/href="#i-builder"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="builder 2"');
    expect(html).toContain('data-tip-title="builder 2"');
    expect(html.match(/class="crew-live"/g)).toHaveLength(2);
  });

  it("names a free builder on its row, with the coffee wording kept to Doing now", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [BUILDBOX];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain('aria-label="builder 1"');
    expect(html).toContain('data-tip-title="builder 1"');
    expect(html).toContain('aria-label="builder 2"');
    expect(html).toContain("☕ getting coffee");
    expect(html).not.toMatch(/>builder 1</);
  });

  it("puts each builder's slot number on its icon, and none on the reviewer or the foreman", async () => {
    const rows = crewRows([WORKMAC] as unknown as CrewMachine[], NOW);
    const at = (position: string) =>
      rows.find((r) => r.position === position) as
        | WorkingCrewRow
        | WaitingCrewRow
        | FreeCrewRow
        | UnreachableCrewRow
        | PausedCrewRow
        | IdleCrewRow
        | undefined;
    expect((at("builder 1") as WorkingCrewRow | undefined)?.number).toBe("1");
    expect((at("builder 2") as FreeCrewRow | undefined)?.number).toBe("2");
    expect((at("reviewer") as WorkingCrewRow | undefined)?.number).toBeUndefined();
    expect((at("foreman") as { number?: string } | undefined)?.number).toBeUndefined();
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [WORKMAC];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toMatch(/class="crew-number"[^>]*>1</);
    expect(html).toMatch(/class="crew-number"[^>]*>2</);
    expect(html.match(/class="crew-number"/g)).toHaveLength(2);
  });
});

describe("the waiting crew's place in the panel (collector#554)", () => {
  it("sits last while it idles, under every builder, reviewer and foreman on both machines", () => {
    const rows = crewRows([WORKMAC, BUILDBOX] as unknown as CrewMachine[], NOW);
    expect(rows.at(-1)?.position).toBe("waiting crew");
    expect(rows.at(-1)?.machine).toBe("workmac");
  });

  it("reads working while its latest run is live, and stays pinned at the foot of the panel", () => {
    const running = {
      ...WAITING,
      runs: [{ at: "2026-11-23T13:58:00-05:00", finished: null, status: "running" }],
    };
    const rows = crewRows([{ ...WORKMAC, jobs: [FOREMAN, running] }] as unknown as CrewMachine[], NOW);
    const crew = rows.findIndex((r) => r.position === "waiting crew");
    expect(crew).toBeGreaterThanOrEqual(0);
    expect(rows[crew].state).toBe("working");
    expect(crew).toBe(rows.length - 1);
  });

  it("is idle again once its latest run finished", () => {
    const finished = {
      ...WAITING,
      runs: [{ at: "2026-11-23T13:58:00-05:00", finished: "2026-11-23T13:59:30-05:00", status: "completed" }],
    };
    expect(
      crewRows([{ ...WORKMAC, jobs: [FOREMAN, finished] }] as unknown as CrewMachine[], NOW).at(-1)?.position,
    ).toBe("waiting crew");
  });
});

describe("the waiting crew names the card it checks now (collector#568)", () => {
  const checks = Array.from({ length: 15 }, (_, i) => `collector#${550 + i}`);
  const step = {
    repo: "collector",
    card: 552,
    step: "triaging",
    doing: "collector#552",
    checks,
    at: 2,
    since: Math.floor(NOW / 1000) - 600,
    stepSince: Math.floor(NOW / 1000) - 120,
  };
  const triaging = { ...WORKMAC, jobs: [FOREMAN, WAITING], crew: { ...WORKMAC.crew, waiting: step } };
  const crewRow = (m: object) =>
    crewRows([m] as unknown as CrewMachine[], NOW).find((r) => r.position === "waiting crew") as
      | WorkingCrewRow
      | undefined;

  it("reads triaging and the card, with the batch and the card's place in it", () => {
    const row = crewRow(triaging);
    expect(row?.now).toBe("triaging collector#552 | 2 min");
    expect(row?.card).toEqual({ repo: "collector", number: 552 });
    expect(row?.step).toBe("triaging");
    expect(row?.gate).toEqual({ doing: "collector#552", checks, at: 2, groups: [checks], also: [] });
    expect(row?.batch).toBe(true);
    expect(row?.state).toBe("working");
    expect(row?.seconds).toBe(120);
    expect(row?.stepSeconds).toBeUndefined();
  });

  it("keeps the last and next times when no step file is on the machine", () => {
    const row = crewRow(WORKMAC);
    expect(row?.now).toBe("last 10:22 AM | next 2:54 PM");
    expect(row?.card).toBeUndefined();
    expect(row?.gate).toBeUndefined();
    expect(row?.batch).toBeUndefined();
    expect(row?.state).toBe("idle");
  });

  it("names the card while the run is live, even with no live run row on the job", () => {
    const row = crewRow({ ...triaging, jobs: [FOREMAN, { ...WAITING, runs: [] }] });
    expect(row?.now).toBe("triaging collector#552 | 2 min");
    expect(row?.state).toBe("working");
  });

  it("draws like a working builder: live dot, step, card and time, with the batch in the hover and no bar", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [triaging];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toMatch(
      /<span class="crew-doing"><span class="crew-lead"[^>]*><span class="crew-live"[^>]*><\/span><span class="crew-step">triaging<\/span><\/span><span class="crew-card">/,
    );
    expect(html).toContain('data-tip-title="Triaging card 3 of 15"');
    expect(html).not.toContain("crew-seg");
    expect(html).toMatch(/<span class="crew-time"[^>]*>\d+/);
    expect(html).toMatch(
      /<img[^>]*class="repo-mark analytics-repo-mark card-tip-repo-mark running-repo-mark"[^>]*src="\/api\/repo-icon\/collector[^"]*"[^>]*>[\s\S]*?>#552</,
    );
    expect(html).not.toContain("crew-step-time");
  });

  it("pulses the model its session is on in place of the dot, and says why in the hover", async () => {
    const { CrewPanel } = await import("@/components/crew");
    const on = { model: "deepseek/deepseek-v4.1-flash", provider: "nous", modelReason: "profile default" };
    live.machines = [{ ...triaging, crew: { ...triaging.crew, waiting: { ...step, ...on } } }];
    expect(crewRow(live.machines[0] as object)).toMatchObject(on);
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html.match(/class="provider-mark/g)).toHaveLength(1);
    expect(html).toMatch(/<span class="provider-mark crew-model"[^>]*data-tip-title="DeepSeek"/);
    expect(html).toMatch(/<\/svg><\/span><span class="crew-step">triaging</);
  });

  it("sums the batch up in the hover, and never lists its cards", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [triaging];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    const lead = html.match(/<span class="crew-lead" [^>]*>/)?.[0] ?? "";
    const facts = JSON.parse(lead.match(/data-tip-facts="([^"]*)"/)?.[1].replaceAll("&quot;", '"') ?? "[]");
    expect(facts.slice(0, 3)).toEqual([
      ["Done", "2"],
      ["Left after this one", "12"],
      ["Next", "collector#553"],
    ]);
    expect(facts[3][0]).toBe("Batch started");
    expect(lead).not.toContain("data-tip-items");
    expect(crewRow(triaging)?.state).toBe("working");
    expect((crewRow(triaging) as WorkingCrewRow | undefined)?.batchSeconds).toBe(600);
  });
});

describe("the Crew page's floor order (collector#506)", () => {
  const slot = (slot: string, role: string, card: number, step: string, seconds: number) => ({
    slot,
    role,
    state: "held",
    repo: "collector",
    card,
    step,
    seconds,
  });
  const workmac = {
    name: "workmac",
    jobs: [FOREMAN, WAITING],
    crew: {
      paused: false,
      slots: [
        slot("build-1", "build", 1, "building", 100),
        slot("build-2", "build", 2, "verifying", 200),
        slot("review", "review", 3, "reviewing", 50),
      ],
    },
  };
  const buildbox = {
    name: "buildbox",
    jobs: [FOREMAN],
    crew: {
      paused: false,
      slots: [slot("build-1", "build", 4, "building", 300), free("build-2", "build"), free("review", "review")],
    },
  };

  it("puts building, then reviewing, then the waiting builder and the foremen, then the empty places", () => {
    expect(
      crewFigures(crewRows([workmac, buildbox] as unknown as CrewMachine[], NOW)).map(
        (r) => `${r.machine} ${r.position} ${r.state}`,
      ),
    ).toEqual([
      "buildbox builder 1 working",
      "workmac builder 1 working",
      "workmac reviewer working",
      "workmac builder 2 waiting",
      "workmac foreman idle",
      "buildbox foreman idle",
      "buildbox builder 2 free",
      "buildbox reviewer free",
    ]);
  });

  it("keeps the waiting crew off the floor: it is a job, not a slot", () => {
    expect(crewFigures(crewRows([workmac] as unknown as CrewMachine[], NOW)).map((r) => r.position)).not.toContain(
      "waiting crew",
    );
  });
});

describe("the running gate check's parts (collector#567)", () => {
  const checks = ["typechecking", "unit tests", "building"];
  const machine = (parts?: object) => ({
    name: "workmac",
    jobs: [FOREMAN],
    crew: {
      paused: false,
      slots: [],
      gates: [
        {
          repo: "collector",
          card: 567,
          seconds: 40,
          doing: "unit tests",
          checks,
          at: 1,
          ...(parts ? { parts } : {}),
        },
      ],
    },
  });
  const gate = (parts?: object) =>
    (
      crewRows([machine(parts)] as unknown as CrewMachine[], NOW).find((r) => r.position === "gate") as
        | WorkingCrewRow
        | undefined
    )?.gate;

  it("carries the running check's parts on the gate", () => {
    expect(gate({ done: 40, total: 100 })).toEqual({
      doing: "unit tests",
      checks,
      at: 1,
      groups: [checks],
      also: [],
      parts: { done: 40, total: 100 },
    });
    expect(gate()?.parts).toBeUndefined();
  });

  it("drops parts it cannot use", () => {
    expect(gate({ done: 2.5, total: 10 })?.parts).toBeUndefined();
    expect(gate({ done: 3, total: 2 })?.parts).toBeUndefined();
    expect(gate({ done: -1, total: 2 })?.parts).toBeUndefined();
    expect(gate({ done: 1, total: 0 })?.parts).toBeUndefined();
    expect(gate({ done: "1", total: 2 })?.parts).toBeUndefined();
  });

  it("maps done onto the sections the bar can show, never overstating", () => {
    expect(gateSections({ done: 0, total: 100 })).toEqual({ sections: 6, filled: 0 });
    expect(gateSections({ done: 40, total: 100 })).toEqual({ sections: 6, filled: 2 });
    expect(gateSections({ done: 100, total: 100 })).toEqual({ sections: 6, filled: 6 });
    expect(gateSections({ done: 2, total: 3 })).toEqual({ sections: 3, filled: 2 });
    expect(gateSections({ done: 9, total: 10 })).toEqual({ sections: 6, filled: 5 });
  });

  it("marks the section filling now, and none once the check is done", () => {
    expect(sectionStates({ done: 2, total: 8 })).toEqual(["done", "now", "next", "next", "next", "next"]);
    expect(sectionStates({ done: 6, total: 6 })).toEqual(["done", "done", "done", "done", "done", "done"]);
  });
});

describe("the Crew panel is honest to a person with no foreman (collector-private#589)", () => {
  it("draws no slot rows when a machine reports crew without slots", () => {
    expect(crewRows([{ name: "laptop", jobs: [], crew: {} }] as unknown as CrewMachine[], NOW)).toEqual([]);
  });

  it("keeps the coffee words on a free slot row and gives them a hover title", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [BUILDBOX];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain('<span title="Not really getting coffee: waiting for a card.">☕ getting coffee</span>');
  });

  it("keeps the last and next times on every idle row", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [WORKMAC];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    const rows = [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((m) => m[1].replace(/<[^>]+>/g, " "));
    const idle = rows.filter((text) => /\blast\b/.test(text));
    expect(idle).toHaveLength(2);
    for (const text of idle) expect(text).toMatch(/next(?: scan)?\s+\S+ [AP]M\s+last\s+\S+ [AP]M/);
    expect(idle.filter((text) => /next scan\s+2:54 PM/.test(text))).toHaveLength(1);
    expect(html).not.toContain("not running");
    expect(html).not.toContain("&quot;Status&quot;");
    expect(html).toContain("1:59 PM");
    expect(html).toContain("2:01 PM");
    expect(html).toContain("10:22 AM");
    expect(html).toContain("2:54 PM");
  });

  it("keeps a long reason on one line beside the time the foreman last spoke", async () => {
    const { CrewPanel } = await import("@/components/crew");
    const reason = "stopped pid 2932953 (python3, 0 h 5 min) left in /home/user/code/app/.worktrees/build-586, SIGKILL";
    live.machines = [
      {
        name: "workmac",
        jobs: [FOREMAN],
        crew: { paused: false, slots: [], foreman: { at: Date.now() / 1000, doing: reason } },
      },
    ];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain('<span class="crew-idle"');
    expect(html).toMatch(/<span class="sub">last<\/span><span class="crew-next-at">[^<]+ ago<\/span>/);
    expect(html).toContain(reason);
    const css = PAGE_CSS;
    expect(css).toMatch(/\.crew-idle \{[^}]*align-items: baseline;/);
    expect(css).toMatch(/\.crew-not-running \{[^}]*flex-shrink: 0;[^}]*white-space: nowrap;/);
  });

  it("draws the no-orchestration line under the table only when no machine reports crew", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [{ name: "laptop", jobs: [], crew: null }];
    const empty = renderToStaticMarkup(createElement(CrewPanel));
    expect(empty).toContain("Nothing is orchestrating these agents yet.");
    live.machines = [WORKMAC];
    const crew = renderToStaticMarkup(createElement(CrewPanel));
    expect(crew).not.toContain("Nothing is orchestrating these agents yet.");
  });
});
