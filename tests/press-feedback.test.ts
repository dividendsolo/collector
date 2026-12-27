import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS.replace(/\s+/g, " ");

const rule = (selector: string, from = 0) => {
  const found = [`} ${selector} {`, `{ ${selector} {`].map((s) => css.indexOf(s, from)).filter((i) => i > -1);
  const at = found.length ? Math.min(...found) : -1;
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at + 2, css.indexOf("}", at + 2));
};

const pressed = [".btn:active:not(:disabled)", ".seg button:active", ".ui-blur-toggle:active"].join(", ");
const releasePress = ".release-btn:active:not(:disabled)";

describe("a button answers the press", () => {
  it.each([".btn", ".seg button", ".ui-blur-toggle", ".release-btn"])("%s eases its transform", (selector) => {
    expect(rule(selector)).toContain(`transition: transform ${ref(MOTION.press)} ${ref(MOTION.easeOut)};`);
  });

  it("scales every pressable down a little and shows the press on touch", () => {
    const r = rule(pressed);
    expect(r).toContain("transform: scale(0.97);");
    expect(r).toContain("background: var(--hover);");
    const release = rule(releasePress);
    expect(release).toContain("transform: scale(0.97);");
    expect(release).toContain("background: var(--hover);");
  });

  it("keeps a gentler press under reduced motion", () => {
    const media = css.indexOf("@media (prefers-reduced-motion: reduce) { .btn:active");
    expect(media, "a reduced-motion press rule").toBeGreaterThan(-1);
    expect(rule(pressed, media)).toContain("transform: scale(0.99);");
    const release = css.indexOf("@media (prefers-reduced-motion: reduce) { .release-btn:active");
    expect(release, "a reduced-motion press rule for the release button").toBeGreaterThan(-1);
    expect(rule(releasePress, release)).toContain("transform: scale(0.99);");
  });

  it("the kind filter buttons ease their press with the press token", () => {
    expect(rule(".kinds button")).toContain(`transform ${ref(MOTION.press)} ${ref(MOTION.easeOut)};`);
  });

  it("the rail logo link shows the press colour", () => {
    expect(rule(".rail .app-home:active")).toContain("background: var(--hover);");
  });
});
