import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { viewport } from "@/app/layout";

const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");
const css = read(path.join("app", "theme.css"));
const layout = read(path.join("app", "layout.tsx"));

const block = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("\n  }", at));
};

describe("light mode is the default theme and dark is the second one (collector#562)", () => {
  it("puts the light tokens on :root, so a page with no theme class is light", () => {
    const root = block(":root");
    expect(root).toMatch(/color-scheme: light/);
    expect(root).toMatch(/--bg: oklch\(0\.985 0\.002 var\(--hue\)\)/);
  });

  it("puts the dark tokens behind a class, so dark is opt-in", () => {
    const dark = block(":root.dark");
    expect(dark).toMatch(/color-scheme: dark/);
    expect(dark).toMatch(/--bg: oklch\(0\.19 0\.0025 var\(--hue\)\)/);
  });

  it("keeps no :root.light block, since light needs no class of its own", () => {
    expect(css).not.toMatch(/:root\.light \{/);
  });

  it("serves the page with no theme class, so the default renders light", () => {
    expect(layout).toMatch(/<html lang="en"[^>]*>/);
    expect(layout).not.toMatch(/<html[^>]*className/);
    expect(layout).not.toMatch(/className="dark"/);
  });

  it("tells the browser chrome the page is light and gives it the light background", () => {
    expect(viewport?.colorScheme).toBe("light dark");
    expect(viewport?.themeColor).toEqual([
      { media: "(prefers-color-scheme: light)", color: "#fafafa" },
      { media: "(prefers-color-scheme: dark)", color: "#131415" },
    ]);
  });
});

describe("the theme follows the system and a saved choice wins over it", () => {
  it("sets the theme before the first paint, so no flash of the wrong theme", () => {
    expect(layout).toMatch(/prefers-color-scheme: dark/);
    expect(layout).toMatch(/collector\.theme/);
    expect(layout).toMatch(/classList\.add\("dark"\)/);
  });

  it("reads the saved choice from localStorage, so it survives a reload", () => {
    expect(layout).toMatch(/localStorage\.getItem\("collector\.theme"\)/);
  });
});
