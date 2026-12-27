import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewport } from "@/app/layout";
import { applyTheme } from "@/lib/theme";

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

  it("writes the app's resolved theme color to every theme-color tag on toggle (collector#100)", () => {
    const tags = [{ content: "#fafafa" }, { content: "#131415" }];
    const meta = tags.map((tag) => ({
      setAttribute: (name: string, value: string) => {
        if (name === "content") tag.content = value;
      },
    }));
    vi.stubGlobal("document", { querySelectorAll: () => meta });
    afterEach(() => vi.unstubAllGlobals());
    const root = { classList: { add: () => {}, remove: () => {} } };
    const store = { setItem: () => {} };
    applyTheme("dark", root, store, false);
    expect(tags.map((t) => t.content)).toEqual(["#131415", "#131415"]);
    applyTheme("light", root, store, true);
    expect(tags.map((t) => t.content)).toEqual(["#fafafa", "#fafafa"]);
  });

  it("sets the matching theme-color tag in the pre-paint script (collector#100)", () => {
    const layout = readFileSync(path.join(process.cwd(), "app", "layout.tsx"), "utf8");
    expect(layout).toContain('meta[name="theme-color"]');
    expect(layout).toContain('d?"${CHROME.dark}":"${CHROME.light}"');
  });
});
