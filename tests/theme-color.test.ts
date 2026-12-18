import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { viewport } from "@/app/layout";

const css = readFileSync(path.join(process.cwd(), "app", "theme.css"), "utf8");

describe("the browser chrome takes the app's color in both themes (collector#176, collector#562)", () => {
  it("gives the light theme its page background, since light is the default", () => {
    expect(viewport?.themeColor).toContainEqual({ media: "(prefers-color-scheme: light)", color: "#fafafa" });
  });

  it("gives the dark theme its page background", () => {
    expect(viewport?.themeColor).toContainEqual({ media: "(prefers-color-scheme: dark)", color: "#131415" });
  });

  it("tells the browser the page handles both themes", () => {
    expect(viewport?.colorScheme).toBe("light dark");
  });

  it("keeps the light --bg token the light theme color was taken from", () => {
    expect(css).toMatch(/:root \{[^}]*--bg: oklch\(0\.985 0\.002 var\(--hue\)\);/);
  });

  it("keeps the dark --bg token the dark theme color was taken from", () => {
    expect(css).toMatch(/:root\.dark \{[^}]*--bg: oklch\(0\.19 0\.0025 var\(--hue\)\);/);
  });
});
