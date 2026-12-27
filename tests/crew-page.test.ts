import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Crumb, NAV, route } from "@/components/app";
import { crewRows } from "@/lib/crew";
import type { ReadMachine } from "@/lib/snapshot";
import { crewSlot, type LiveStateFixture, liveState } from "./fixtures/live-state";
import { job, machine } from "./fixtures/machine-snapshot";

const live = vi.hoisted(() => ({ state: null as LiveStateFixture | null }));
vi.mock("@/components/data", () => ({
  useLive: () => ({ state: live.state }),
  useApi: () => ({ data: undefined, error: null }),
}));

const NOW = Date.parse("2026-11-23T14:00:00-05:00");
const FOREMAN = job({
  scheduler: "Hermes",
  name: "foreman",
  profile: "default",
  schedule_raw: "* * * * *",
  last_run_at: "2026-11-23T13:59:20-05:00",
  next_run_at: "2026-11-23T14:01:00",
});
const WAITING = { ...FOREMAN, name: "waiter", profile: "waiter", agent: true };
const free = (slot: string, role: string) => crewSlot({ slot, role });
const WORKMAC = machine({
  name: "workmac",
  jobs: [FOREMAN, WAITING],
  crew: {
    paused: false,
    waiting_profile: "waiter",
    gh: [],
    slots: [
      crewSlot({
        slot: "build-1",
        role: "build",
        state: "held",
        repo: "situation",
        card: 920,
        profile: "situation-builder",
        seconds: 2040,
      }),
      free("build-2", "build"),
      crewSlot({ slot: "review", role: "review", state: "held", repo: "collector", card: 55, seconds: 360 }),
    ],
  },
});
const BUILDBOX = machine({
  name: "buildbox",
  jobs: [FOREMAN],
  crew: {
    paused: false,
    gh: [],
    slots: [free("build-1", "build"), free("build-2", "build"), free("review", "review")],
  },
});
const facts = (pairs: [string, string][]) => JSON.stringify(pairs).replace(/"/g, "&quot;");
const draw = async (machines: ReadMachine[], at = 0) => {
  live.state = liveState({ at, machines });
  const { CrewPage } = await import("@/components/crew-page");
  return renderToStaticMarkup(createElement(CrewPage));
};

describe("the Crew page draws one picture of the work (collector#506)", () => {
  it("gives every held slot a figure with its card and its elapsed time", async () => {
    const html = await draw([WORKMAC]);
    expect(html).toContain('class="crew-figure crew-page-crew-figure working"');
    expect(html).toContain("#920");
    expect(html).toContain("34:00");
    expect(html).toContain("#55");
    expect(html).toContain("6:00");
    expect(html.match(/class="crew-figure crew-page-crew-figure /g)).toHaveLength(crewRows([WORKMAC], NOW).length - 1);
  });
  it("shows every free slot as an empty place", async () => {
    const html = await draw([WORKMAC]);
    expect(html).toContain('class="crew-figure crew-page-crew-figure free"');
    expect(html).toContain(">free<");
  });

  it("draws a working foreman in the same picture, not in a lane of its own", async () => {
    const html = await draw([WORKMAC]);
    const floor = html.slice(html.indexOf('class="crew-floor"'));
    expect(floor).toContain('class="crew-art crew-art-foreman"');
    expect(floor).toContain(">foreman<");
    expect(html.match(/class="crew-floor"/g)).toHaveLength(1);
  });

  it("names the machine in the tip only, on hover and on keyboard focus", async () => {
    const html = await draw([WORKMAC]);
    expect(html).toContain(
      facts([
        ["Machine", "workmac"],
        ["Profile", "situation-builder"],
      ]),
    );
    expect(html).toContain('tabindex="0"');
    expect(html).not.toMatch(/>[^<]*workmac/);
  });

  it("never groups, columns or orders the figures by machine", async () => {
    const html = await draw([WORKMAC, BUILDBOX]);
    expect(html).not.toMatch(/class="[^"]*machine[^"]*"/);
    expect(html).not.toMatch(/>[^<]*buildbox/);
    expect(html).not.toMatch(/>[^<]*workmac/);
    expect(html.match(/class="crew-floor"/g)).toHaveLength(1);
  });

  it("greys a paused machine's figures and says the reason in the tip", async () => {
    const paused = WORKMAC.crew ? { ...WORKMAC, crew: { ...WORKMAC.crew, paused: true } } : WORKMAC;
    const html = await draw([paused]);
    expect(html).toContain('data-state="paused"');
    expect(html).toContain(
      facts([
        ["Machine", "workmac"],
        ["Profile", "situation-builder"],
        ["Status", "paused"],
      ]),
    );
  });

  it("greys an unreachable machine's figures and says its reason in the tip", async () => {
    const html = await draw([{ ...WORKMAC, error: "ssh: connect timed out", crew: null }]);
    expect(html).toContain('data-state="unreachable"');
    expect(html).toContain(
      facts([
        ["Machine", "workmac"],
        ["Status", "unreachable"],
        ["Reason", "ssh: connect timed out"],
      ]),
    );
  });

  it("says so in one line when no foreman is anywhere", async () => {
    const html = await draw([machine({ name: "laptop", crew: null })]);
    expect(html).toContain("No foreman on any machine.");
    expect(html).not.toContain('class="crew-figure');
  });
});
describe("the Crew page's place in the app (collector#506)", () => {
  it("is in the sidebar like the other pages", () => {
    expect(NAV.find((n) => n.page === "crew")).toMatchObject({
      page: "crew",
      href: "#/crew",
      icon: "crew",
      label: "Crew",
    });
  });

  it("opens on its own hash, lit in the rail and named in the crumb", () => {
    expect(route("#/crew")).toMatchObject({ page: "crew", lit: "crew" });
    expect(renderToStaticMarkup(createElement(Crumb, { r: route("#/crew") }))).toBe("Crew");
  });
});

describe("each role's figure is its own component (collector#506, #508)", () => {
  it("draws its own art, so a figure is replaced without touching the floor", async () => {
    const { BuilderFigure, ForemanFigure, ReviewerFigure, VerifyFigure } = await import("@/components/crew-figure");
    expect(renderToStaticMarkup(createElement(BuilderFigure))).toContain('class="crew-b1"');
    expect(renderToStaticMarkup(createElement(VerifyFigure))).toContain('class="crew-scan"');
    expect(renderToStaticMarkup(createElement(ReviewerFigure))).toContain('class="crew-read"');
    expect(renderToStaticMarkup(createElement(ForemanFigure))).toContain('class="crew-cap');
  });
});
