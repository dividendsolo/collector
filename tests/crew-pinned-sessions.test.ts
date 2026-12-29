import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const crew = readFileSync(path.join(process.cwd(), "components", "crew.tsx"), "utf8");
const rule = (selector: string) => {
  const at = css.indexOf(`  ${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
};

describe("The owner, 2026-12-09: a gate check that swaps fades, it does not flash", () => {
  it("fades the swapped check in, with no rise, so two running checks read as one calm change", () => {
    expect(rule("table.crew.settled .crew-gate .crew-step")).toContain(
      `transition: opacity ${ref(MOTION.glide)} ${ref(MOTION.easeOut)};`,
    );
    expect(rule("table.crew.settled .crew-gate .crew-step")).not.toContain("translateY");
    expect(rule("table.crew.settled .crew-gate .crew-step")).not.toContain("animation:");
    expect(css).not.toMatch(/@keyframes crew-gate-word/);
  });

  it("holds the word still for a reader who asked for less motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{(?:[^}]*\})*?[^}]*table\.crew\.settled \.crew-gate \.crew-step \{\s*transition: none;/,
    );
  });
});

describe("The owner, 2026-12-09: the interactive sessions stay in view while the agents scroll", () => {
  it("pins a session row to the bottom of the scrolling box, each above the one after it", () => {
    expect(rule("table.crew tr.crew-session td")).toContain("position: sticky");
    expect(rule("table.crew tr.crew-session td")).toContain("bottom: calc(var(--top-row, 41px) * var(--pinned-up, 0))");
    expect(crew).toContain("--pinned-up");
  });

  it("keeps the pinned rows above the rows that scroll under them", () => {
    expect(rule("table.crew tr.crew-session td")).toContain("z-index");
    expect(rule("table.crew tr.crew-session td")).toContain("background");
  });

  it("still sorts every session last, so the pinned block is one run of rows", () => {
    expect(crew).toContain('pinned(r) ? "crew-session" : ""');
    expect(crew).toContain(
      'const pinned = (r?: CrewRow) => Boolean(r && (r.session || r.position === "waiting crew"));',
    );
  });
});
