import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INSET, MOTION, motionCss, ref, TRANSITION, TRANSITION_EMPTY } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("the motion sheet the page loads", () => {
  it("is written from the module, so the file and the constants cannot disagree", () => {
    expect(read("app/motion.css")).toBe(motionCss());
  });

  it("is loaded beside the page's own rules", () => {
    expect(read("app/layout.tsx")).toContain('import "./motion.css";');
  });
});

describe("the values the page moves with", () => {
  it("holds the page's strong ease-out and its glide curve", () => {
    expect(MOTION.easeOut.value).toBe("cubic-bezier(0.23, 1, 0.32, 1)");
    expect(MOTION.easeInOut.value).toBe("cubic-bezier(0.77, 0, 0.175, 1)");
  });

  it("holds one duration for each role it moves", () => {
    expect(
      [
        MOTION.hover,
        MOTION.enter,
        MOTION.pageIn,
        MOTION.tip,
        MOTION.fade,
        MOTION.press,
        MOTION.glide,
        MOTION.handoff,
        MOTION.flash,
        MOTION.live,
        MOTION.jump,
      ].map((token) => token.value),
    ).toEqual(["0.15s", "0.18s", "0.25s", "125ms", "150ms", "160ms", "200ms", "240ms", "250ms", "2s", "1.6s"]);
  });

  it("holds the four safe-area insets, each as the browser's own expression", () => {
    expect(Object.values(INSET).map((token) => token.value)).toEqual([
      "env(safe-area-inset-top, 0px)",
      "env(safe-area-inset-right, 0px)",
      "env(safe-area-inset-bottom, 0px)",
      "env(safe-area-inset-left, 0px)",
    ]);
  });

  it("names the transitions the page names", () => {
    expect(Object.values(TRANSITION).map((token) => token.value)).toEqual([
      "waiting-rows",
      "waiting-head",
      "acked-rule",
      "proposal-lanes",
      "inbox-rows",
      "inbox-head",
    ]);
    expect(TRANSITION_EMPTY).toBe("attention-empty");
  });

  it("hands every one of them to the page through one custom property each", () => {
    for (const token of [...Object.values(MOTION), ...Object.values(INSET), ...Object.values(TRANSITION)]) {
      expect(token.css).toMatch(/^--[a-z0-9-]+$/);
      expect(ref(token)).toBe(`var(${token.css})`);
    }
    const properties = [...Object.values(MOTION), ...Object.values(INSET), ...Object.values(TRANSITION)].map(
      (t) => t.css,
    );
    expect(new Set(properties).size).toBe(properties.length);
  });
});

describe("globals.css, now that the motion lives in the module", () => {
  it("keeps no second copy of a duration or an inset", () => {
    const css = read("app/globals.css");
    for (const token of [...Object.values(MOTION), ...Object.values(INSET)]) {
      expect(css, `${token.css} is still written out in app/globals.css`).not.toMatch(
        new RegExp(`(?<![\\w.-])${escaped(token.value)}(?![\\w])`),
      );
    }
  });

  it("assigns the transition names the module assigns, and names their groups", () => {
    const css = PAGE_CSS;
    for (const name of [TRANSITION.waitingRows, TRANSITION.waitingHead, TRANSITION.ackedRule]) {
      expect(css).toContain(`view-transition-name: ${ref(name)};`);
    }
    expect(css).toContain(`::view-transition-group(${TRANSITION.waitingRows.value})`);
    expect(css).toContain(`::view-transition-group(${TRANSITION.waitingHead.value})`);
  });
});
