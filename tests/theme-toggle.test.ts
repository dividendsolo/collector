import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyTheme, nextTheme, THEMES, themeIcon, themeLabel, themeName, themeOf } from "@/lib/theme";
import { PAGE_CSS } from "./page-css";

const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");

describe("the theme cycles light, dark, system, and light is the default (the owner, 2026-12-07)", () => {
  it("offers the three choices in that order, so light is the resting state", () => {
    expect(THEMES).toEqual(["light", "dark", "system"]);
  });

  it("steps to the next choice and wraps back to light", () => {
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
    expect(nextTheme("system")).toBe("light");
  });

  it("reads light when nothing is saved, so a dark Mac still opens light", () => {
    expect(themeOf(null)).toBe("light");
    expect(themeOf("junk")).toBe("light");
    expect(themeOf("dark")).toBe("dark");
    expect(themeOf("system")).toBe("system");
  });

  it("starts the toggle on light", () => {
    expect(read(path.join("components", "theme.tsx"))).toMatch(/useState<Theme>\("light"\)/);
  });

  it("paints the first frame light when nothing is saved, and follows the system only when system is saved", () => {
    const layout = read(path.join("app", "layout.tsx"));
    expect(layout).toContain('t==="dark"||(t==="system"&&');
    expect(layout).not.toContain('t!=="light"');
  });

  it("names each choice in the rail, where the word sits beside the icon", () => {
    expect(themeName("system")).toBe("System theme");
    expect(themeName("light")).toBe("Light theme");
    expect(themeName("dark")).toBe("Dark theme");
  });

  it("names each choice for the person reading the button", () => {
    expect(themeLabel("system")).toBe("Theme: system");
    expect(themeLabel("light")).toBe("Theme: light");
    expect(themeLabel("dark")).toBe("Theme: dark");
  });

  it("gives each choice its own icon", () => {
    expect(themeIcon("system")).toBe("monitor");
    expect(themeIcon("light")).toBe("sun");
    expect(themeIcon("dark")).toBe("moon");
  });
});

describe("applying a theme", () => {
  const box = (dark: boolean) => {
    const classes = new Set<string>();
    const saved: Record<string, string | null> = {};
    return {
      classes,
      saved,
      root: {
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c),
        },
      },
      store: {
        getItem: (k: string) => saved[k] ?? null,
        setItem: (k: string, v: string) => {
          saved[k] = v;
        },
        removeItem: (k: string) => {
          saved[k] = null;
        },
      },
      prefersDark: dark,
    };
  };

  it("adds the dark class for the dark choice and saves it", () => {
    const b = box(false);
    applyTheme("dark", b.root as any, b.store as any, b.prefersDark);
    expect(b.classes.has("dark")).toBe(true);
    expect(b.saved["collector.theme"]).toBe("dark");
  });

  it("takes the dark class off for the light choice, even when the system is dark", () => {
    const b = box(true);
    applyTheme("light", b.root as any, b.store as any, b.prefersDark);
    expect(b.classes.has("dark")).toBe(false);
    expect(b.saved["collector.theme"]).toBe("light");
  });

  it("follows a dark system for the system choice, and saves that choice", () => {
    const b = box(true);
    b.saved["collector.theme"] = "light";
    applyTheme("system", b.root as any, b.store as any, b.prefersDark);
    expect(b.classes.has("dark")).toBe(true);
    expect(b.saved["collector.theme"]).toBe("system");
  });

  it("stays light for the system choice when the system is light", () => {
    const b = box(false);
    applyTheme("system", b.root as any, b.store as any, b.prefersDark);
    expect(b.classes.has("dark")).toBe(false);
  });
});

describe("the toggle sits in the sidebar rail", () => {
  const app = read(path.join("components", "app.tsx"));
  const toggle = read(path.join("components", "theme.tsx"));
  const ui = read(path.join("components", "ui.tsx"));
  const css = PAGE_CSS;

  it("renders one button at the foot of the rail", () => {
    expect(app).toMatch(/<ThemeToggle\s*\/>/);
    expect(toggle).toMatch(/className="theme-toggle"/);
  });

  it("names the button for a screen reader and a hover, since it is an icon alone", () => {
    expect(toggle).toMatch(/aria-label=\{themeLabel\(/);
    expect(toggle).toMatch(/title=\{themeLabel\(/);
  });

  it("carries the rail's own label span, so the open rail names it like every other row", () => {
    expect(toggle).toMatch(/<span className="label app-label">/);
    expect(toggle).toMatch(/\{themeName\(theme\)\}/);
  });

  it("carries the three icons the button cycles through", () => {
    for (const id of ["i-sun", "i-moon", "i-monitor"]) expect(ui).toContain(`id="${id}"`);
    for (const name of ["sun", "moon", "monitor"]) expect(ui).toMatch(new RegExp(`\\|\\s*"${name}"`));
  });

  it("pushes the button to the foot of the rail and gives it the rail's hover", () => {
    expect(css).toMatch(/\.theme-toggle \{/);
    expect(css).toMatch(/\.theme-toggle:hover \{/);
    expect(css).toMatch(/margin-top: auto/);
  });

  it("gates the toggle's hover styles behind a fine pointer, so a tap leaves no stuck fill", () => {
    const themeCss = read(path.join("app", "panels", "theme.css"));
    const gated = themeCss.match(/@media \(hover: hover\) and \(pointer: fine\) \{[^}]*\{[^}]*\}[^}]*\{[^}]*\}[^}]*\}/);
    expect(gated).not.toBeNull();
    expect(gated?.[0]).toMatch(/\.theme-toggle:hover \{/);
    expect(gated?.[0]).toMatch(/\.theme-toggle:hover svg\.theme-i \{/);
    const outside = themeCss.replace(gated?.[0] ?? "", "");
    expect(outside).not.toMatch(/\.theme-toggle:hover/);
  });
});
