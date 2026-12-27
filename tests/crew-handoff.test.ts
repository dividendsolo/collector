import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  type CrewMachine,
  crewChanges,
  crewRows,
  foremanFigureKey,
  HANDOFF_STAGGER_MS,
  handoffDelay,
} from "@/lib/crew";
import { MOTION, ref } from "@/lib/motion";
import type { CrewSlot, ReadMachine } from "@/lib/snapshot";
import { crewSlot } from "./fixtures/live-state";
import { job, machine as machineFixture } from "./fixtures/machine-snapshot";
import { PAGE_CSS } from "./page-css";

vi.mock("@/components/data", () => ({ useLive: () => ({ state: null }) }));

const src = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const css = PAGE_CSS;
const crewHandoffs = (previous: CrewMachine[] | null, next: CrewMachine[]) => crewChanges(previous, next).handoffs;
const page = src("components/crew-page.tsx");

const rule = (selector: string) => {
  const at = css.indexOf(`\n  ${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("\n  }", at));
};

type Card = { repo: string; number: number };
const BUILD: Card = { repo: "collector", number: 507 };
const OLD: Card = { repo: "situation", number: 920 };
const REVIEW: Card = { repo: "pointy", number: 59 };

const held = (slot: string, card: Card, step?: string): CrewSlot =>
  crewSlot({
    slot,
    role: slot === "review" ? "review" : "build",
    state: "held",
    repo: card.repo,
    card: card.number,
    seconds: 60,
    ...(step ? { step } : {}),
  });
const free = (slot: string) => crewSlot({ slot, role: slot === "review" ? "review" : "build" });
const machine = (name: string, slots: CrewSlot[], more: Partial<ReadMachine> = {}): ReadMachine =>
  machineFixture({ name, crew: { paused: false, gh: [], slots }, ...more });

describe("a hand-off between two reads (collector#507)", () => {
  it("draws one dot when a slot goes from free to held", () => {
    expect(
      crewHandoffs([machine("workmac", [free("build-1")])], [machine("workmac", [held("build-1", BUILD)])]),
    ).toEqual([{ key: "workmac-build-1", machine: "workmac", slot: "build-1", card: BUILD, previous: null }]);
  });

  it("draws one dot when a slot's card changes to another card", () => {
    expect(
      crewHandoffs([machine("workmac", [held("build-1", OLD)])], [machine("workmac", [held("build-1", BUILD)])]),
    ).toEqual([{ key: "workmac-build-1", machine: "workmac", slot: "build-1", card: BUILD, previous: OLD }]);
  });

  it("draws no dot when a slot goes from held to free", () => {
    expect(
      crewHandoffs([machine("workmac", [held("build-1", BUILD)])], [machine("workmac", [free("build-1")])]),
    ).toEqual([]);
  });

  it("draws nothing on the first read: a page opening does not replay every held slot", () => {
    expect(crewHandoffs(null, [machine("workmac", [held("build-1", BUILD)])])).toEqual([]);
    expect(crewHandoffs([], [machine("workmac", [held("build-1", BUILD)])])).toEqual([]);
  });

  it("draws no dot for a slot that keeps its card", () => {
    expect(
      crewHandoffs([machine("workmac", [held("build-1", BUILD)])], [machine("workmac", [held("build-1", BUILD)])]),
    ).toEqual([]);
  });

  it("draws one dot for each of several hand-offs in one read, so each can be staggered", () => {
    const handoffs = crewHandoffs(
      [machine("workmac", [free("build-1"), free("review")])],
      [machine("workmac", [held("build-1", BUILD), held("review", REVIEW)])],
    );
    expect(handoffs.map((handoff) => handoff.key)).toEqual(["workmac-build-1", "workmac-review"]);
    expect(handoffs.map((handoff) => handoff.card)).toEqual([BUILD, REVIEW]);
    const delays = handoffs.map((_, index) => handoffDelay(index));
    expect(delays[1]).toBeGreaterThan(delays[0]);
    expect(delays[1]).toBe(HANDOFF_STAGGER_MS);
    expect(handoffDelay(9)).toBe(HANDOFF_STAGGER_MS * 3);
  });

  it("draws no dot from a first read of a machine, and none while a machine is unreachable", () => {
    expect(
      crewHandoffs([machine("workmac", [free("build-1")])], [machine("buildbox", [held("build-1", BUILD)])]),
    ).toEqual([]);
    expect(
      crewHandoffs(
        [machine("workmac", [free("build-1")])],
        [machine("workmac", [held("build-1", BUILD)], { error: "ssh: connect timed out" })],
      ),
    ).toEqual([]);
    expect(
      crewHandoffs(
        [machine("workmac", [free("build-1")], { error: "ssh: connect timed out" })],
        [machine("workmac", [held("build-1", BUILD)])],
      ),
    ).toEqual([]);
    expect(
      crewHandoffs(
        [machine("workmac", [free("build-1")])],
        [machine("workmac", [held("build-1", BUILD)], { crew: null })],
      ),
    ).toEqual([]);
  });

  it("draws no dot for a held slot that has no card yet", () => {
    expect(
      crewHandoffs(
        [machine("workmac", [free("build-1")])],
        [machine("workmac", [{ slot: "build-1", role: "build", state: "held", step: "preparing" }])],
      ),
    ).toEqual([]);
  });

  it("names the foreman of the machine the droid is on, and only when the page draws one", () => {
    const rows = crewRows([machine("workmac", [held("build-1", BUILD)])]);
    expect(foremanFigureKey(rows, "workmac")).toBeNull();
    const withJob = crewRows([
      machine("workmac", [held("build-1", BUILD)], {
        jobs: [job({ name: "foreman", profile: "default", agent: false, schedule_raw: "* * * * *" })],
      }),
    ] as unknown as CrewMachine[]);
    expect(foremanFigureKey(withJob, "workmac")).toBe("workmac-foreman");
    const verifying = crewRows([
      machine("workmac", [free("build-1")], {
        jobs: [job({ name: "foreman", profile: "default", agent: false, schedule_raw: "* * * * *" })],
        crew: {
          paused: false,
          gh: [],
          slots: [free("build-1")],
          gates: [{ repo: "collector", card: 507, seconds: 60, doing: "linting", checks: ["linting"], at: 0 }],
        },
      }),
    ]);
    expect(foremanFigureKey(verifying, "workmac")).toBe("workmac-foreman");
  });
});

describe("the droid's card reference waits for the dot (collector#507)", () => {
  const row = (slots: CrewSlot[]) => crewRows([machine("workmac", slots)])[0];

  it("shows the old card while the dot is flying and the new one once it has arrived", async () => {
    const { CrewFigure } = await import("@/components/crew-page");
    const next = row([held("build-1", BUILD)]);
    const flying = renderToStaticMarkup(
      createElement(CrewFigure, {
        row: next,
        since: 0,
        handoff: { key: "workmac-build-1", machine: "workmac", slot: "build-1", card: BUILD, previous: OLD },
      }),
    );
    expect(flying).toContain("situation 920");
    expect(flying).not.toContain("collector 507");
    const landed = renderToStaticMarkup(createElement(CrewFigure, { row: next, since: 0 }));
    expect(landed).toContain("collector 507");
    expect(landed).toContain("1:00");
  });

  it("keeps an empty place looking free until the dot lands on a slot that was free", async () => {
    const { CrewFigure } = await import("@/components/crew-page");
    const next = row([held("build-1", BUILD)]);
    const html = renderToStaticMarkup(
      createElement(CrewFigure, {
        row: next,
        since: 0,
        handoff: { key: "workmac-build-1", machine: "workmac", slot: "build-1", card: BUILD, previous: null },
      }),
    );
    expect(html).toContain('class="crew-figure crew-page-crew-figure free"');
    expect(html).toContain(">free<");
    expect(html).not.toContain("collector 507");
  });
});

describe("the hand-off dot on the Crew page (collector#507)", () => {
  it("detects the hand-off in the page, keeps one read behind and clears it on arrival", () => {
    expect(page).toContain("crewChanges(compared, machines)");
    expect(page).toContain("setCompared(machines)");
    expect(page).toContain("onAnimationEnd={() => onArrive(dot.key)}");
    expect(page).toContain("landFlight(held, key)");
    expect(page).toContain("foremanFigureKey(figures, handoff.machine)");
  });

  it("draws no dot for a reader who asked for less motion, and the card updates at once", () => {
    expect(page).toContain('window.matchMedia("(prefers-reduced-motion: reduce)").matches');
    expect(page).toContain("const still = reducesMotion();");
    expect(page).toMatch(/still\s*\?\s*\[\]\s*:\s*found\.handoffs/);
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[^@]*?\.crew-dot \{\s*animation-duration: 1ms;\s*animation-delay: 0ms;/,
    );
  });

  it("travels on transform and opacity only, on the page's easy-in-out curve, under 300ms", () => {
    expect(rule(".crew-dots")).toMatch(/position: absolute;/);
    expect(rule(".crew-dots")).toMatch(/pointer-events: none;/);
    expect(rule(".crew-dot")).toContain(
      `animation: crew-handoff ${ref(MOTION.handoff)} ${ref(MOTION.easeInOut)} var(--handoff-delay, 0ms) both;`,
    );
    const frames = css.slice(css.indexOf("@keyframes crew-handoff"));
    const body = frames.slice(0, frames.indexOf("\n  }\n"));
    expect(body).toContain("transform: translate(var(--handoff-x1, 0px), var(--handoff-y1, 0px));");
    expect(body).toContain("transform: translate(var(--handoff-x2, 0px), var(--handoff-y2, 0px));");
    expect(body).not.toMatch(/\b(top|left|width|height|margin):\s*[^;]*;/);
  });
});

describe("each dot keeps its place in the stagger for its whole flight (collector#507)", () => {
  it("keeps the second dot at 70ms after the first dot lands", async () => {
    const { HandoffDots } = await import("@/components/crew-page");
    const { handoffFlights, landFlight } = await import("@/lib/crew");
    const flights = handoffFlights(
      crewHandoffs(
        [machine("workmac", [free("build-1"), free("build-2"), free("review")])],
        [machine("workmac", [held("build-1", BUILD), held("build-2", OLD), held("review", REVIEW)])],
      ),
    );
    const draw = (held: typeof flights) =>
      renderToStaticMarkup(
        createElement(HandoffDots, {
          floor: { current: null },
          batch: 1,
          dots: held.map((flight) => ({ key: flight.key, from: "workmac-foreman", delay: flight.delay })),
          onArrive: () => {},
        }),
      );
    expect(draw(flights)).toMatch(/--handoff-delay:0ms.*--handoff-delay:70ms.*--handoff-delay:140ms/);
    const afterFirst = landFlight(flights, "workmac-build-1");
    expect(afterFirst.map((flight) => flight.key)).toEqual(["workmac-build-2", "workmac-review"]);
    expect(draw(afterFirst)).toMatch(/data-to="workmac-build-2" style="--handoff-delay:70ms"/);
    expect(draw(afterFirst)).toMatch(/data-to="workmac-review" style="--handoff-delay:140ms"/);
    expect(draw(landFlight(afterFirst, "workmac-build-2"))).toMatch(
      /data-to="workmac-review" style="--handoff-delay:140ms"/,
    );
  });
});
