import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_CSS } from "./page-css";

const hooks = vi.hoisted(() => ({
  index: 0,
  states: [] as unknown[],
}));

vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useState: () => {
      const value = hooks.states[hooks.index++];
      return [value, vi.fn()];
    },
  };
});

const { UpdateNotice } = await import("@/components/update-notice");

const css = PAGE_CSS;

const rule = (selector: string) => {
  const at = css.indexOf(`\n  ${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("\n  }", at));
};

const base = {
  available: true,
  served: "aaaaaaa",
  latest: "bbbbbbb",
  why: "",
  running: false,
  ready: false,
  run: null,
};

const draw = (view: unknown, posting = false) => {
  hooks.index = 0;
  hooks.states = [view, posting, ""];
  return renderToStaticMarkup(createElement(UpdateNotice));
};

describe("the update bar moves while an update is running (collector#61)", () => {
  beforeEach(() => {
    hooks.index = 0;
  });

  it("marks the bar as working while the server says the update is running", () => {
    const html = draw({ ...base, available: false, latest: null, running: true });
    expect(html).toContain('class="update-bar working"');
    expect(html).toContain("Updating Collector.");
  });

  it("marks the bar as working while the Update click is still posting", () => {
    const html = draw(null, true);
    expect(html).toContain('class="update-bar working"');
  });

  it("stops marking it once the update is ready, failed, or only available", () => {
    expect(draw({ ...base, ready: true })).toContain('class="update-bar"');
    expect(draw({ ...base, run: { phase: "failed", why: "broke", at: "2026-12-22T00:00:00Z" } })).toContain(
      'class="update-bar"',
    );
    expect(draw(base)).toContain('class="update-bar"');
    for (const html of [
      draw({ ...base, ready: true }),
      draw({ ...base, run: { phase: "failed", why: "broke", at: "2026-12-22T00:00:00Z" } }),
      draw(base),
    ]) {
      expect(html).not.toContain("update-bar working");
    }
  });

  it("draws the sheen as a positioned overlay that does not take layout space", () => {
    const bar = rule(".update-bar.working");
    expect(bar).toContain("position: relative;");
    expect(bar).toContain("overflow: hidden;");
    const sheen = rule(".update-bar.working::after");
    expect(sheen).toContain("position: absolute;");
    expect(sheen).toContain("pointer-events: none;");
    expect(sheen).toMatch(/animation:\s*update-sheen\s+\S+\s+var\(--ease-in-out\)\s+infinite;/);
    expect(sheen).toContain("var(--blue)");
    expect(sheen).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|oklch\(/i);
  });

  it("moves only the sheen's transform across the bar", () => {
    const at = css.indexOf("@keyframes update-sheen {");
    expect(at).toBeGreaterThan(-1);
    const frames = css.slice(at, css.indexOf("\n  }", at));
    expect(frames).toMatch(/from \{\s*transform: translateX\(-100%\);/);
    expect(frames).toMatch(/to \{\s*transform: translateX\(350%\);/);
    expect(frames).not.toMatch(/width|height|top:|left:|margin|padding/);
  });

  it("eases the hover colors and keeps ease-out on the press (collector#129)", () => {
    const button = rule(".update-button");
    expect(button).toContain("border-color var(--duration-hover) ease,");
    expect(button).toContain("background-color var(--duration-hover) ease,");
    expect(button).toContain("transform var(--duration-press) var(--ease-out);");
  });

  it("keeps the bar still for a reader who asked for less motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.update-bar\.working::after \{\s*animation: none;\s*opacity: 0;\s*\}/,
    );
  });
});
