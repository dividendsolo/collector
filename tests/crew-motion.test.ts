import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type CrewMachine, crewRows } from "@/lib/crew";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const rules = () =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].replace(/\s+/g, " ").trim(), body: m[2] }));

const draw = async (name: string) => {
  const figures = await import("@/components/crew-figure");
  return renderToStaticMarkup(createElement(figures[name as keyof typeof figures]));
};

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
const held = (slot: string, role: string, extra: object = {}) => ({
  slot,
  role,
  state: "held",
  repo: "collector",
  card: 508,
  profile: "collector-builder",
  seconds: 120,
  ...extra,
});
const machine = (slots: object[], gates: object[] = []) => ({
  name: "buildbox",
  jobs: [FOREMAN],
  crew: { paused: false, slots, gates },
});
const GATE = { repo: "collector", card: 508, seconds: 120, doing: "linting", checks: ["linting", "unit tests"], at: 0 };

const FIGURES = ["BuilderFigure", "VerifyFigure", "ReviewerFigure", "ForemanFigure"] as const;
const ruleFor = (selector: string) => rules().find((r) => r.selector === selector);

describe("each role is a droid with the gear of its job (collector#510)", () => {
  it("puts a hard hat on the builder, over the blocks it rises", async () => {
    const html = await draw("BuilderFigure");
    expect(html).toContain('class="crew-hat');
    expect(html).toContain('class="crew-b1"');
    expect(html).toContain('class="crew-b2"');
    expect(html).toContain('class="crew-b3"');
    expect(html).not.toContain("crew-scan");
  });

  it("gives the verify step a lens, over the work its scan crosses", async () => {
    const html = await draw("VerifyFigure");
    expect(html).toContain('class="crew-lens');
    expect(html).toContain('class="crew-scan"');
    expect(html).toContain('class="crew-work"');
  });

  it("puts glasses on the reviewer, over the page it reads", async () => {
    const html = await draw("ReviewerFigure");
    expect(html).toContain('class="crew-glasses');
    expect(html).toContain('class="crew-page"');
    expect(html).toContain('class="crew-read"');
    expect(html.match(/class="crew-line"/g)).toHaveLength(3);
  });

  it("draws the foreman in charge: a cap and a badge, and no loop of its own", async () => {
    const html = await draw("ForemanFigure");
    expect(html).toContain('class="crew-cap');
    expect(html).toContain('class="crew-badge');
    for (const part of ["crew-b1", "crew-scan", "crew-read"]) expect(html).not.toContain(`class="${part}"`);
    expect(html).not.toContain("i-foreman");
  });

  it("draws a droid body under every role's gear", async () => {
    for (const name of FIGURES) {
      const html = await draw(name);
      expect(html).toContain('class="crew-head');
      expect(html).toContain('class="crew-body');
    }
  });

  it("keeps the art in a 36 box and paints it only from the page's own variables", async () => {
    for (const name of FIGURES) {
      const html = await draw(name);
      expect(html).toContain('viewBox="0 0 36 36"');
      expect(html).toContain('aria-hidden="true"');
      expect(html).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|oklch\(/i);
    }
    expect(ruleFor(".crew-art")?.body).toContain("stroke: var(--crew-stroke)");
    expect(ruleFor(".crew-art .crew-accent")?.body).toContain("fill: var(--crew-part)");
  });

  it("puts its part in a box the figure's tip and label can still sit around", async () => {
    expect(await draw("BuilderFigure")).toContain('aria-hidden="true"');
  });
});

describe("the figure a row draws is the job it is doing (collector#508)", () => {
  const figures = (slots: object[], gates: object[] = []) =>
    crewRows([machine(slots, gates)] as unknown as CrewMachine[], NOW).map((row) => row.figure);

  it("draws a builder on a build slot, a reviewer on a review slot", () => {
    expect(figures([held("build-1", "build"), held("review", "review")])).toEqual(["foreman", "builder", "reviewer"]);
  });

  it("draws the verify figure on the gate row, and keeps a slot's own on a merge", () => {
    expect(figures([], [GATE])).toEqual(["foreman", "verify"]);
    expect(figures([held("build-1", "build", { step: "merging" })])).toEqual(["foreman", "builder"]);
  });

  it("gives the gate row the gate icon and the verify figure", () => {
    const row = crewRows([machine([], [GATE])] as unknown as CrewMachine[], NOW).find((r) => r.position === "gate");
    expect(row?.figure).toBe("verify");
    expect(row?.icon).toBe("gate");
    expect(row?.position).toBe("gate");
  });
});

describe("each figure reads against the panel it sits on (collector#508)", () => {
  const ruleFor = (selector: string) => rules().find((r) => r.selector === selector);

  it("draws the reviewer's page in the readable stroke colour, not the hairline one", () => {
    expect(ruleFor(".crew-art .crew-page")?.body).toContain("var(--crew-stroke)");
    expect(rules().find((r) => r.selector === ".crew-art")?.body).toContain("--crew-stroke: var(--muted)");
    expect(ruleFor(".crew-figure.free .crew-art")?.body).toContain("--crew-stroke: var(--line-2)");
  });

  it("keeps the reading highlight bright enough to see it move", () => {
    expect(ruleFor(".crew-page .crew-read")?.body).toMatch(/opacity:\s*0?\.(8|9)\d*/);
    const read = css.slice(css.indexOf("@keyframes crew-read"));
    const seen = [...read.slice(0, read.indexOf("\n  }")).matchAll(/opacity:\s*([\d.]+)/g)]
      .map((m) => Number(m[1]))
      .filter((value) => value > 0);
    expect(seen.length).toBeGreaterThan(0);
    for (const value of seen) expect(value).toBeGreaterThanOrEqual(0.8);
  });
});

describe("a loop runs only while the figure holds a card (collector#508)", () => {
  it("declares every loop under the working figure, plus the verify scan on a waiting slot, and nowhere else", () => {
    const loops = rules().filter((r) => /animation:\s*crew-(build|scan|read)/.test(r.body));
    expect(loops.map((r) => r.selector).sort()).toEqual([
      ".crew-figure.waiting .crew-scan",
      ".crew-figure.working .crew-art-builder .crew-b1",
      ".crew-figure.working .crew-art-builder .crew-b2",
      ".crew-figure.working .crew-art-builder .crew-b3",
      ".crew-figure.working .crew-read",
      ".crew-figure.working .crew-scan",
    ]);
  });

  it("moves only transform and opacity, on the page's own easing", () => {
    const loops = rules().filter((r) => /animation:\s*crew-(build|scan|read)/.test(r.body));
    for (const loop of loops) expect(loop.body).toMatch(/var\(--ease-(out|in-out)\)/);
    const frames = [...css.matchAll(/@keyframes crew-(build-[123]|scan|read) \{([^@]*?)\n\s{2}\}/g)].map((m) => m[2]);
    expect(frames).toHaveLength(5);
    for (const frame of frames) expect(frame).not.toMatch(/width|height|top:|left:|margin|padding/);
  });

  it("turns every loop off, and holds the still frame, for a reader who asked for less motion", () => {
    const at = css.indexOf("@media (prefers-reduced-motion: reduce) {", css.indexOf(".crew-figure.working"));
    expect(at).toBeGreaterThan(-1);
    const block = css.slice(at, css.indexOf("\n  }", at));
    for (const part of [
      "crew-art-builder .crew-b1",
      "crew-art-builder .crew-b2",
      "crew-art-builder .crew-b3",
      "crew-scan",
      "crew-read",
    ]) {
      expect(block).toContain(`.crew-figure.working .${part}`);
    }
    expect(block).toContain(".crew-figure.waiting .crew-scan");
    expect(block.match(/animation: none;/g)).toHaveLength(1);
  });
});

describe("a waiting slot keeps its motion, smaller (collector#554)", () => {
  const ruleFor = (selector: string) => rules().find((r) => r.selector === selector);

  it("sweeps the verify scan on the gate row", () => {
    const row = crewRows([machine([], [GATE])] as unknown as CrewMachine[], NOW).find((r) => r.position === "gate");
    expect(row?.state).toBe("working");
    expect(row?.figure).toBe("verify");
    expect(ruleFor(".crew-figure.working .crew-scan")?.body).toMatch(/animation:\s*crew-scan /);
  });

  it("keeps the smaller verify scan for a waiting row", () => {
    expect(ruleFor(".crew-figure.waiting .crew-scan")?.body).toMatch(/animation:\s*crew-scan /);
  });

  it("keeps no separate grey dot for a waiting row", () => {
    expect(css).not.toContain(".crew-live.waiting-dot");
  });
});

describe("the machine filter pills answer the press (collector#154)", () => {
  it("eases the transform on the page's press curve", () => {
    expect(ruleFor(".crew-machine")?.body).toContain("transition: transform var(--duration-press) var(--ease-out)");
  });

  it("scales the pressed pill down a little", () => {
    const bodies = rules()
      .filter((r) => r.selector === ".crew-machine:active")
      .map((r) => r.body);
    expect(bodies.some((b) => b.includes("transform: scale(0.97)"))).toBe(true);
  });

  it("keeps a gentler press under reduced motion", () => {
    const flat = css.replace(/\s+/g, " ");
    const at = flat.indexOf("@media (prefers-reduced-motion: reduce) { .crew-live");
    expect(at).toBeGreaterThan(-1);
    const block = flat.slice(at, flat.indexOf(".crew-machines", at));
    expect(block).toContain(".crew-machine:active { transform: scale(0.99); }");
  });
});

describe("the crew queue chevron eases in and out, and stops for less motion (collector#131)", () => {
  const ruleFor = (selector: string) => rules().find((r) => r.selector === selector);

  it("eases in and out as it rotates in place", () => {
    expect(ruleFor(".crew-queued-chev")?.body).toContain(
      "transition: transform var(--duration-press) var(--ease-in-out)",
    );
  });

  it("runs no transition under reduced motion", () => {
    const at = css.indexOf("@media (prefers-reduced-motion: reduce) {", css.indexOf(".crew-queued-chev"));
    expect(at).toBeGreaterThan(-1);
    const block = css.slice(at, css.indexOf("\n  }", at));
    expect(block).toMatch(/\.crew-queued-chev\s*\{\s*transition-duration:\s*0ms;/);
  });
});
