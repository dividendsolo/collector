import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  type CrewMachine,
  crewChanges,
  crewFigures,
  crewRows,
  landExit,
  leavingRows,
  type WorkingCrewRow,
} from "@/lib/crew";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

vi.mock("@/components/data", () => ({ useLive: () => ({ state: null }) }));

const src = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const css = PAGE_CSS;
const page = src("components/crew-page.tsx");

type Card = { repo: string; number: number };
const DONE: Card = { repo: "collector", number: 509 };
const OTHER: Card = { repo: "situation", number: 920 };

const held = (slot: string, card: Card) => ({
  slot,
  role: slot === "review" ? "review" : "build",
  state: "held",
  repo: card.repo,
  card: card.number,
  seconds: 60,
});
const free = (slot: string) => ({ slot, role: slot === "review" ? "review" : "build", state: "free" });
const machine = (name: string, slots: unknown[], more: object = {}) => ({
  name,
  jobs: [],
  crew: { paused: false, slots },
  ...more,
});
const exit = (name: string, slot: string, card: Card) => ({ key: `${name}-${slot}`, machine: name, slot, card });

describe("the exit, from the same classifier as the hand-off (collector#509)", () => {
  it("classifies a slot going from held to free as an exit and no hand-off", () => {
    expect(
      crewChanges(
        [machine("workmac", [held("build-1", DONE)])] as unknown as CrewMachine[],
        [machine("workmac", [free("build-1")])] as unknown as CrewMachine[],
      ),
    ).toEqual({
      handoffs: [],
      exits: [exit("workmac", "build-1", DONE)],
    });
  });

  it("classifies a card that moves to another slot in the same read as a hand-off and no exit", () => {
    const changes = crewChanges(
      [machine("workmac", [held("build-1", DONE), free("review")])] as unknown as CrewMachine[],
      [machine("workmac", [free("build-1"), held("review", DONE)])] as unknown as CrewMachine[],
    );
    expect(changes.exits).toEqual([]);
    expect(changes.handoffs.map((handoff) => handoff.key)).toEqual(["workmac-review"]);
  });

  it("classifies a card that moves to another machine in the same read as a hand-off and no exit", () => {
    const changes = crewChanges(
      [machine("workmac", [held("build-1", DONE)]), machine("buildbox", [free("build-1")])] as unknown as CrewMachine[],
      [machine("workmac", [free("build-1")]), machine("buildbox", [held("build-1", DONE)])] as unknown as CrewMachine[],
    );
    expect(changes.exits).toEqual([]);
    expect(changes.handoffs.map((handoff) => handoff.key)).toEqual(["buildbox-build-1"]);
  });

  it("classifies an exit and a hand-off of different cards in one read", () => {
    expect(
      crewChanges(
        [machine("workmac", [held("build-1", DONE), free("build-2")])] as unknown as CrewMachine[],
        [machine("workmac", [free("build-1"), held("build-2", OTHER)])] as unknown as CrewMachine[],
      ),
    ).toEqual({
      handoffs: [{ key: "workmac-build-2", machine: "workmac", slot: "build-2", card: OTHER, previous: null }],
      exits: [exit("workmac", "build-1", DONE)],
    });
  });

  it("classifies no change for a slot that keeps its card, and nothing on the first read", () => {
    const same = [machine("workmac", [held("build-1", DONE)])];
    expect(crewChanges(same as unknown as CrewMachine[], same as unknown as CrewMachine[])).toEqual({
      handoffs: [],
      exits: [],
    });
    expect(crewChanges(null, [machine("workmac", [free("build-1")])] as unknown as CrewMachine[])).toEqual({
      handoffs: [],
      exits: [],
    });
  });

  it("draws no exit from a machine that stopped answering or has no crew", () => {
    const before = [machine("workmac", [held("build-1", DONE)])];
    expect(
      crewChanges(
        before as unknown as CrewMachine[],
        [machine("workmac", [], { error: "ssh: connect timed out" })] as unknown as CrewMachine[],
      ).exits,
    ).toEqual([]);
    expect(
      crewChanges(
        before as unknown as CrewMachine[],
        [machine("workmac", [], { crew: null })] as unknown as CrewMachine[],
      ).exits,
    ).toEqual([]);
  });
});

describe("the leaving card on the Crew picture (collector#509)", () => {
  const rows = crewRows([
    machine("workmac", [free("build-1"), free("build-2"), held("review", OTHER)]),
  ] as unknown as CrewMachine[]);
  const rowOf = (list: typeof rows, key: string) => list.find((r) => r.key === key) ?? list[0];
  const order = (list: typeof rows) => crewFigures(list).map((row) => row.key);

  it("keeps the leaving card on the droid's figure until it has left, then the place is free", () => {
    const leaving = leavingRows(rows, [exit("workmac", "build-2", DONE)]);
    expect((leaving.find((row) => row.key === "workmac-build-2") as WorkingCrewRow | undefined)?.card).toEqual(DONE);
    expect(order(rows)).toEqual(["workmac-review", "workmac-build-1", "workmac-build-2"]);
    expect(order(leaving)).toEqual(["workmac-build-2", "workmac-review", "workmac-build-1"]);
    expect(leavingRows(rows, landExit([exit("workmac", "build-2", DONE)], "workmac-build-2"))).toEqual(rows);
  });

  it("draws the card leaving the figure with no outcome label", async () => {
    const { CrewFigure } = await import("@/components/crew-page");
    const row = rowOf(leavingRows(rows, [exit("workmac", "build-1", DONE)]), "workmac-build-1");
    const html = renderToStaticMarkup(
      createElement(CrewFigure, { row, since: 0, exit: exit("workmac", "build-1", DONE) }),
    );
    expect(html).toMatch(/<span class="crew-out">.*#509<\/a><\/span><\/span><\/div>$/);
    expect(html).not.toMatch(/merged|failed|released|1:00/);
    const after = renderToStaticMarkup(createElement(CrewFigure, { row: rowOf(rows, "workmac-build-1"), since: 0 }));
    expect(after).toContain('class="crew-figure crew-page-crew-figure free"');
    expect(after).not.toContain("crew-out");
  });

  it("takes the exits from the same classifier call as the hand-offs, and none for less motion", () => {
    expect(page.match(/crewChanges\(/g)).toHaveLength(1);
    expect(page).toContain("setExits(still ? [] : found.exits)");
    expect(page).toContain("onAnimationEnd={() => onLeft?.(row.key)}");
  });

  it("leaves on transform and opacity, 240ms on the ease-out curve, and in 1ms for less motion", () => {
    const leaving = css.slice(css.indexOf(".crew-out {"));
    expect(leaving.slice(0, leaving.indexOf("}")).replace(/\s+/g, " ")).toContain(
      `display: inline-block; animation: crew-out ${ref(MOTION.handoff)} ${ref(MOTION.easeOut)} forwards;`,
    );
    const frames = css.slice(css.indexOf("@keyframes crew-out"));
    const body = frames.slice(0, frames.indexOf("\n  }\n"));
    expect(body).toContain("opacity: 0;");
    expect(body).toContain("transform: translateX(40px);");
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*?\.crew-out \{\s*animation-duration: 1ms;/);
  });
});
