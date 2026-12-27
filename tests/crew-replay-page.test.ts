import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CrewFloor } from "@/components/crew-page";
import { lastDays, ReplayPicker } from "@/components/crew-replay";
import type { ReplayWindow } from "@/lib/crew-replay";

const at = (day: string, clock: string) => Math.floor(new Date(`${day}T${clock}`).getTime() / 1000);
const FROM = at("2026-12-03", "00:00:00");
const TO = at("2026-12-04", "00:00:00");

const machine = (name: string, held: boolean) => ({
  name,
  replay: true as const,
  jobs: [] as never[],
  crew: {
    paused: false as const,
    slots: [
      held
        ? {
            slot: "build-1",
            role: "build" as const,
            state: "held" as const,
            repo: "collector",
            card: 511,
            seconds: 600,
          }
        : { slot: "build-1", role: "build" as const, state: "free" as const },
      { slot: "build-2", role: "build" as const, state: "free" as const },
      { slot: "review", role: "review" as const, state: "free" as const },
    ],
  },
});

const WINDOW: ReplayWindow = {
  day: "2026-12-03",
  from: FROM,
  to: TO,
  frames: [
    { at: FROM, machines: [machine("workmac", false), machine("buildbox", false)] },
    { at: at("2026-12-03", "10:00:00"), machines: [machine("workmac", true), machine("buildbox", false)] },
    { at: at("2026-12-03", "10:30:00"), machines: [machine("workmac", false), machine("buildbox", false)] },
  ],
  machines: [{ name: "workmac" }, { name: "buildbox", why: "no ~/.hermes/foreman folder" }],
  runs: 2,
  unplaced: 0,
  undated: 0,
};

const NOW = new Date(2026, 11, 4);

const picker = (day: string, state: Parameters<typeof ReplayPicker>[0]["state"]) =>
  renderToStaticMarkup(createElement(ReplayPicker, { day, onPick: () => {}, state, now: NOW }));

describe("the Crew page's replay window (collector#511)", () => {
  it("offers the last seven days under Live, which the page opens on", () => {
    expect(lastDays(7, new Date(2026, 11, 4))).toEqual([
      "2026-12-03",
      "2026-12-02",
      "2026-12-01",
      "2026-11-30",
      "2026-11-29",
      "2026-11-28",
      "2026-11-27",
    ]);
    const html = picker("", { data: null, error: null, frame: null, index: 0, done: false });
    expect(html).toContain('<option value="" selected="">Live</option>');
    expect(html.indexOf('value=""')).toBeLessThan(html.indexOf('value="2026-12-03"'));
    expect(html).not.toContain("crew-replay-note");
  });

  it("says where in the replay it is, and which machine it could not read", () => {
    const html = picker("2026-12-03", {
      data: WINDOW,
      error: null,
      frame: WINDOW.frames[1],
      index: 1,
      done: false,
    });
    expect(html).toContain("10:00 AM · run 2 of 3");
    expect(html).toContain("No foreman run log from buildbox: no ~/.hermes/foreman folder.");
    expect(html).toContain('<option value="2026-12-03" selected="">Dec 3</option>');
  });

  it("plays a held card and the foreman the dot leaves from on the same floor", () => {
    const html = renderToStaticMarkup(createElement(CrewFloor, { machines: WINDOW.frames[1].machines, since: 0 }));
    expect(html).toContain('class="crew-figure crew-page-crew-figure working"');
    expect(html).toContain('data-card="511"');
    expect(html).toContain(">#511<");
    expect(html).toContain(">replay<");
    expect(html.match(/class="crew-floor"/g)).toHaveLength(1);
  });
});
