import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INSET, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");
const css = PAGE_CSS.replace(/\s+/g, " ");
const layout = read(path.join("app", "layout.tsx"));

const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
};

const appSheet = read(path.join("app", "panels", "app.css")).replace(/\s+/g, " ");

const ruleInApp = (selector: string) => {
  const at = appSheet.indexOf(`${selector} {`);
  expect(at, `${selector} has a rule in app/panels/app.css`).toBeGreaterThan(-1);
  return appSheet.slice(at, appSheet.indexOf("}", at));
};

const blockAt = (at: number) => {
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(at, i + 1);
    }
  }
  return css.slice(at);
};

describe("the page letterboxes inside the safe area instead of painting edge to edge (collector#177)", () => {
  it("asks the browser for the whole screen, since env(safe-area-inset-*) is 0px without it", () => {
    expect(layout).toMatch(/export const viewport/);
    expect(layout).toMatch(/viewportFit:\s*"cover"/);
    expect(layout).toMatch(/interactiveWidget:\s*"resizes-content"/);
  });

  it("grows the sticky top bar by the top inset and pads its content down by the same", () => {
    const topbar = rule(".topbar");
    expect(topbar).toContain(`height: calc(48px + ${ref(INSET.top)});`);
    expect(topbar).toContain(`padding-top: ${ref(INSET.top)};`);
  });

  it("keeps an open brief's sticky head under the taller top bar", () => {
    expect(rule(".brief-panel > .panel-head")).toContain(`top: calc(48px + ${ref(INSET.top)});`);
  });

  it("pads the rail past the notch on the left and the home indicator below, keeping its own edge", () => {
    const rail = rule(".rail");
    expect(rail).toContain(`padding-left: calc(8px + ${ref(INSET.left)});`);
    expect(rail).toContain(`padding-bottom: calc(16px + ${ref(INSET.bottom)});`);
  });

  it("widens the rail and its column by the left inset, so the padding past the notch keeps every icon inside", () => {
    const wide = `width: calc(var(--sidebar) + ${ref(INSET.left)});`;
    expect(rule(".sidebar")).toContain(wide);
    expect(rule(".rail")).toContain(wide);
    expect(rule(".rail:has(:focus-visible)")).toContain(`width: calc(200px + ${ref(INSET.left)});`);
  });

  it("grows the rail's head by the top inset, so the logo clears the status bar and its line meets the top bar's", () => {
    const home = ruleInApp(".rail .app-home");
    expect(home).toContain(`height: calc(48px + ${ref(INSET.top)});`);
    expect(home).toContain(`padding-top: ${ref(INSET.top)};`);
    expect(home).toContain("flex: none;");
    expect(home).toContain(`margin-left: calc(-8px - ${ref(INSET.left)});`);
    expect(home).toContain(`padding-left: calc(12px + ${ref(INSET.left)});`);
  });

  it("pads the top bar and the content past the inset on the right, so text and panels clear the cutout", () => {
    const right = (size: number) => `padding-right: calc(${size}px + ${ref(INSET.right)});`;
    expect(rule(".topbar")).toContain(right(24));
    expect(rule(".content")).toContain(right(24));
    const narrowRule = (selector: string) => {
      const found = [...css.matchAll(/@media \(max-width: 600px\)/g)]
        .map((match) => blockAt(match.index ?? 0))
        .flatMap((block) => {
          const at = block.indexOf(`${selector} {`);
          return at === -1 ? [] : [block.slice(at, block.indexOf("}", at))];
        })
        .filter((block) => block.includes(right(16)));
      expect(found, `${selector} pads past the right inset at 600px`).not.toHaveLength(0);
      return found[0];
    };
    expect(narrowRule(".content")).toContain(right(16));
    expect(narrowRule(".topbar")).toContain(right(16));
  });

  it("scrolls a panel into view clear of the taller top bar", () => {
    expect(css).toContain(`.panel { scroll-margin-top: calc(64px + ${ref(INSET.top)});`);
  });

  it("lifts the toasts past the home indicator and the inset on the right", () => {
    const toasts = rule(".toasts");
    expect(toasts).toContain(`bottom: calc(16px + ${ref(INSET.bottom)});`);
    expect(toasts).toContain(`right: calc(16px + ${ref(INSET.right)});`);
  });
});
