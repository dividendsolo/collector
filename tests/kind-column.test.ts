import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CrewMachine } from "@/lib/crew";
import { PAGE_CSS } from "./page-css";

const read = (...p: string[]) => readFileSync(path.join(process.cwd(), ...p), "utf8");
const crew = read("components", "crew.tsx");
const priorityTasks = read("components", "priority-tasks.tsx");
const css = PAGE_CSS;

describe("The owner, 2026-12-07: the kind word sits in the middle of the row, not behind the text at its right edge", () => {
  it("orders Crew as Agent first, then Doing now, the headerless kind column, and Machine last (the owner, 2026-12-09)", () => {
    expect(crew).toMatch(
      /<th>Agent<\/th>\s*<th>Doing now<\/th>\s*<th className="kind-col crew-kind-col" \/>\s*<th>Machine<\/th>/,
    );
    const body = crew.slice(crew.indexOf("<tbody>"));
    const at = (s: string) => body.indexOf(s);
    expect(at('className="position"')).toBeLessThan(at('className="crew-live"'));
    expect(at('className="crew-live"')).toBeLessThan(at('<td className="kind-col crew-kind-col"'));
    expect(at('<td className="kind-col crew-kind-col"')).toBeLessThan(at("<td>{r.machine}</td>"));
    expect(crew).toMatch(/<td className="kind-col crew-kind-col" aria-hidden="true" \/>/);
    expect(crew).not.toContain("colSpan={2}");
  });

  it("gives a Priority tasks row its own kind slot in the middle", () => {
    expect(priorityTasks).toMatch(/<span className="kind-col priority-tasks-kind-col" aria-hidden="true" \/>/);
  });

  it("draws the kind word in that slot, centred, and no longer behind the row's text", () => {
    expect(css).toMatch(/\[class\*="kind-"\] \.kind-col::after \{[^}]*content: var\(--kind-word\);/);
    expect(css).not.toMatch(/\.alert\[class\*="kind-"\]::after/);
    expect(css).not.toMatch(/#current-work tr\[class\*="kind-"\] > td\.status::after,\s*\.alert/);
  });
});

describe("The owner, 2026-12-07: a card that has waited too long shows no warning icon; its red age says it", () => {
  it("draws no alert icon on a long-waiting card's row", () => {
    expect(priorityTasks).toMatch(/\{x\.group === "stale" \? null : <Icon name="alert" \/>\}/);
  });
});

describe("The owner, 2026-12-07: each Crew pulse dot keeps its own beat", () => {
  it("offsets each dot's pulse by its card, so two dots never pulse in step by default", async () => {
    const { livePhase } = await import("@/components/crew");
    const a = livePhase("collector", 552);
    const b = livePhase("dividend-solo", 317);
    const c = livePhase("dividend-solo", 618);
    expect(new Set([a, b, c]).size).toBe(3);
    for (const p of [a, b, c]) expect(p).toMatch(/^-\d+ms$/);
    expect(livePhase("collector", 552)).toBe(a);
  });

  it("starts the pulse at that offset with a negative delay, so no dot waits to start", () => {
    expect(crew).toMatch(
      /<span\s+className="crew-live"\s+style=\{\{ animationDelay: livePhase\(r\.card\.repo, r\.card\.number\) \}\}\s+\/>/,
    );
  });
});

describe("The owner, 2026-12-07: in Doing now, every card and every time line up", () => {
  it("lays a working row out in fixed tracks: dot, step, card, time", () => {
    expect(crew).toMatch(/className=\{r\.queued \? "crew-doing crew-queued" : "crew-doing"\}/);
    expect(crew).toMatch(/<span className="crew-card">\s*<RepoCard/);
    expect(crew).toMatch(/className="crew-time"/);
    expect(crew).not.toContain("{` | ${");
  });

  it("gives the step track one width, so the card column starts at the same x on every row", () => {
    expect(css).toMatch(/\.crew-doing \{[^}]*display: inline-grid;[^}]*grid-template-columns: 14ch auto auto;/);
    expect(css).toMatch(/\.crew-time \{[^}]*font-variant-numeric: tabular-nums;/);
  });
});

describe("The owner, 2026-12-07: the last and next run times line up too", () => {
  it("gives a cron row its last and next times as their own fields", async () => {
    const { crewRows } = await import("@/lib/crew");
    const job = (profile: string, name = "foreman") => ({
      name,
      profile,
      agent: false,
      schedule_raw: "every 60m",
      last_run_at: "2026-12-07T18:23:00Z",
      next_run_at: "2026-12-07T18:24:00Z",
    });
    const rows = crewRows([
      { name: "workmac", crew: { slots: [] }, jobs: [job("default"), job("waiter", "w")] },
    ] as unknown as CrewMachine[]);
    for (const r of rows) {
      expect(r.last).toMatch(/\d:\d\d/);
      expect(r.next).toMatch(/\d:\d\d/);
      expect(r.now).toMatch(/^last .+ \| next .+$/);
    }
  });

  it("lays the cron times out in one line that never wraps", () => {
    expect(crew).toContain('<span className="crew-idle"');
    expect(css).toMatch(/\.crew-idle \{[^}]*display: inline-flex;[^}]*overflow: hidden;/);
    expect(css).toMatch(/\.crew-next-at \{[^}]*font-variant-numeric: tabular-nums;/);
  });

  it("keeps every step word on one line, so no row wraps", () => {
    expect(css).toMatch(/\.crew-doing \{[^}]*grid-template-columns: 14ch auto auto;/);
    expect(css).toMatch(/\.crew-doing \.crew-step \{[^}]*white-space: nowrap;/);
  });
});

describe('The owner, 2026-12-07: a Priority tasks age needs no "ago"', () => {
  it("reads 5 days, not 5 days ago, when asked for the bare age, and a date past 7 days", async () => {
    const { ago } = await import("@/lib/format");
    const now = Date.parse("2026-12-07T17:00:00Z");
    expect(ago(now - 5 * 86_400_000, now, { bare: true })).toBe("5 days");
    expect(ago(now - 3 * 3_600_000, now, { bare: true })).toBe("3 h");
    expect(ago(now - 5 * 86_400_000, now)).toBe("5 days ago");
    expect(ago(now - 21 * 86_400_000, now, { bare: true })).toBe("Nov 16");
    expect(ago(now - 21 * 86_400_000, now)).toBe("Nov 16");
  });

  it("shows the bare age in a Priority tasks row", () => {
    expect(priorityTasks).toMatch(/\{ago\(at \* 1000, Date\.now\(\), \{ bare: true \}\)\}/);
  });
});
