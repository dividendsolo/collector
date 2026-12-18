import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CrewMachine } from "@/lib/crew";

const savedTZ = process.env.TZ;
process.env.TZ = "America/New_York";

const page = vi.hoisted(() => ({
  github: null as unknown,
  machines: [] as unknown[],
  acks: [] as string[],
  services: [] as unknown[],
  ai: { data: null as unknown },
}));

vi.mock("@/components/acks", () => ({ useAcks: () => page.acks, setAck: () => {} }));
vi.mock("@/components/services", () => ({ useServices: () => page.services }));
vi.mock("@/components/ai", () => ({ useAi: () => page.ai }));
vi.mock("@/components/data", () => ({
  useLive: () => ({ state: { at: 0, github: page.github, machines: page.machines } }),
}));

const {
  clockDay,
  clockDateTime,
  clockTime,
  clockTimeZone,
  clockZone,
  dateTime,
  isClockZone,
  savedClockZone,
  setClockZone,
  subscribeClock,
  timeZoneOf,
  zoneAbbr,
} = await import("@/lib/clock");
const { ClockToggle } = await import("@/components/clock");
const { Toasts } = await import("@/components/toasts");
const { crewRows } = await import("@/lib/crew");
const { ago, resetText } = await import("@/lib/format");
const { moveTime } = await import("@/lib/journey");
const { runWait } = await import("@/lib/work");

const HALF = { hour: "2-digit", minute: "2-digit", hour12: false } as const;
const AT = "2026-12-01T14:34:00Z";

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

afterEach(() => {
  setClockZone("local");
  page.github = null;
  vi.unstubAllGlobals();
});

afterAll(() => {
  if (savedTZ === undefined) delete process.env.TZ;
  else process.env.TZ = savedTZ;
});

describe("the clock the top bar chooses (collector#267)", () => {
  it("reads one instant in the viewer's own zone and in UTC", () => {
    expect(clockZone()).toBe("local");
    expect(zoneAbbr()).toBe("EST");
    expect(clockTime(AT, HALF)).toBe("09:34");
    setClockZone("utc");
    expect(clockZone()).toBe("utc");
    expect(clockTime(AT, HALF)).toBe("14:34");
    expect(zoneAbbr()).toBe("EST");
  });

  it("names the viewer's own zone by the season, and UTC as UTC", () => {
    expect(zoneAbbr(new Date("2026-07-15T14:34:00Z"))).toBe("EDT");
    expect(zoneAbbr(new Date("2026-12-01T14:34:00Z"))).toBe("EST");
    expect(dateTime(AT, { hour12: false, hour: "2-digit", minute: "2-digit", timeZoneName: "short" }, "UTC")).toBe(
      "14:34 UTC",
    );
  });

  it("follows the choice on a time of day, a date and time, and a day", () => {
    setClockZone("utc");
    expect(clockDateTime(AT)).toBe("Dec 1, 2026, 2:34 PM");
    expect(clockDay(AT)).toBe("Dec 1");
    expect(clockDay("2026-12-01T02:00:00Z", { year: "numeric", month: "short", day: "numeric" })).toBe("Dec 1, 2026");
  });

  it("leaves a relative time alone: it is not a clock time", () => {
    const now = Date.parse("2026-12-01T14:35:00Z");
    const local = ago("2026-12-01T14:30:00Z", now);
    expect(local).toBe("5 min ago");
    setClockZone("utc");
    expect(ago("2026-12-01T14:30:00Z", now)).toBe(local);
  });
});

describe("every time on the page follows the choice", () => {
  const foreman = {
    scheduler: "Hermes",
    name: "foreman",
    profile: "default",
    agent: false,
    schedule_raw: "* * * * *",
    last_run_at: "2026-12-01T14:30:00Z",
    next_run_at: "2026-12-01T14:40:00Z",
  };
  const machines = [{ name: "workmac", jobs: [foreman], crew: { paused: false, slots: [] } }];
  const foremanNow = () =>
    crewRows(machines as unknown as CrewMachine[], Date.parse("2026-12-01T14:35:00Z")).find(
      (r) => r.position === "foreman",
    )?.now;

  it("turns the Crew panel's next run to UTC", () => {
    expect(foremanNow()).toBe("last 9:30 AM | next 9:40 AM");
    setClockZone("utc");
    expect(foremanNow()).toBe("last 2:30 PM | next 2:40 PM");
  });

  it("turns the journey page's move time to UTC, and keeps naming the zone", () => {
    const now = Date.parse("2026-12-01T15:00:00Z");
    expect(moveTime(AT, { now })).toBe("09:34 EST");
    setClockZone("utc");
    expect(moveTime(AT, { now })).toBe("14:34 UTC");
  });

  it("keeps a machine's own zone when the journey page is given one", () => {
    setClockZone("utc");
    expect(moveTime(AT, { now: Date.parse("2026-12-01T15:00:00Z"), zone: "America/Los_Angeles" })).toBe("06:34 PST");
  });

  it("turns a run's back-off time and a limit's reset to UTC", () => {
    const run = { wait: { on: "GitHub", why: "rate limit", until: Date.parse("2026-12-01T14:38:00Z") / 1000 } };
    expect(runWait(run)).toBe("waiting on GitHub (rate limit), retry at 9:38 AM");
    expect(resetText("2026-12-01T14:00:00Z", Date.parse("2026-12-01T13:00:00Z"))).toBe("9 AM");
    setClockZone("utc");
    expect(runWait(run)).toBe("waiting on GitHub (rate limit), retry at 2:38 PM");
    expect(resetText("2026-12-01T14:00:00Z", Date.parse("2026-12-01T13:00:00Z"))).toBe("2 PM");
    expect(resetText("2026-12-10T14:00:00Z", Date.parse("2026-12-01T13:00:00Z"))).toBe("Dec 10");
    expect(resetText("2026-12-03T14:00:00Z", Date.parse("2026-12-01T13:00:00Z"))).toBe("Thu 2 PM");
  });

  it("turns a toast's reset time to UTC", () => {
    const reset = Date.parse("2026-12-01T01:00:00Z") / 1000;
    page.github = { graphql: { used: 4800, limit: 5000, reset } };
    const here = new Date(reset * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    expect(renderToStaticMarkup(createElement(Toasts))).toContain(`Resets ${here}.`);
    setClockZone("utc");
    expect(renderToStaticMarkup(createElement(Toasts))).toContain("Resets 1:00 AM.");
  });

  it("names the choice's time zone, and none for the viewer's own", () => {
    expect(timeZoneOf("local")).toBeUndefined();
    expect(timeZoneOf("utc")).toBe("UTC");
    expect(clockTimeZone()).toBeUndefined();
    setClockZone("utc");
    expect(clockTimeZone()).toBe("UTC");
  });
});

describe("the choice holds across reloads", () => {
  it("writes it down and reads it back", () => {
    setClockZone("utc");
    expect(store.get("collector.clock")).toBe("utc");
    expect(savedClockZone()).toBe("utc");
  });

  it("reads a value it does not know as the viewer's own zone", () => {
    store.set("collector.clock", "mars");
    expect(savedClockZone()).toBe("local");
    expect(isClockZone("utc")).toBe(true);
    expect(isClockZone("UTC")).toBe(false);
    expect(isClockZone(null)).toBe(false);
  });

  it("tells the page at once, and says nothing when the click changes nothing", () => {
    let heard = 0;
    const off = subscribeClock(() => {
      heard += 1;
    });
    setClockZone("utc");
    expect(heard).toBe(1);
    setClockZone("utc");
    expect(heard).toBe(1);
    off();
    setClockZone("local");
    expect(heard).toBe(1);
  });
});

describe("the toggle in the top bar", () => {
  it("is the page's own segmented control, drawn with the viewer's zone and UTC", () => {
    const markup = renderToStaticMarkup(createElement(ClockToggle));
    expect(markup).toContain('class="seg"');
    expect(markup).toContain('role="group"');
    expect(markup).toContain(">EST</button>");
    expect(markup).toContain(">UTC</button>");
    expect(markup.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(markup).toMatch(/aria-pressed="true"[^<]*>EST<\/button>/);
  });
});

describe("the one clock a new time cannot miss", () => {
  it("fails the build when a page file formats a date or time without it", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const files = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? files(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
      });
    const allowed = ["lib/clock.ts", "lib/format.ts"];
    const formats = /toLocaleTimeString|toLocaleDateString|\.toLocaleString\((?!\))|Intl\.DateTimeFormat/;
    const offenders = [...files("components"), ...files("lib")]
      .filter((f) => !f.startsWith("lib/server/") && !allowed.includes(f))
      .filter((f) => formats.test(fs.readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
