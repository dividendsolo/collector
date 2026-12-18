import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseWallpaperPath, wallpaperFile, wallpaperVersion } from "@/lib/server/wallpaper";
import { keepPlace, pagePlace, wallpaperBox, wallpaperUrl } from "@/lib/wallpaper";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const theme = readFileSync(path.join(process.cwd(), "app", "theme.css"), "utf8");
const rule = (selector: string, source = css) => {
  const at = source.indexOf(`${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return source.slice(at, source.indexOf("}", at));
};
const seeThroughRules = () => css.split("}").filter((block) => block.includes(".see-through"));

describe("the main area shows the desktop wallpaper behind the panels", () => {
  it("places the wallpaper fixed to the screen, at the window's position", () => {
    expect(rule(".app.see-through")).toMatch(
      /--wallpaper:[^;]*var\(--wp-url\)[^;]*var\(--wp-x\) var\(--wp-y\)[^;]*fixed/,
    );
  });

  it("paints the tinted wallpaper behind the main area", () => {
    expect(rule(".see-through .shell")).toMatch(/background:\s*var\(--wp-tint\),\s*var\(--wallpaper\)/);
  });

  it("tints it with the page background at 60% in dark mode", () => {
    expect(rule(".app.see-through")).toMatch(
      /--wp-tint:[^;]*color-mix\(in oklch, var\(--bg\) var\(--wp-wash\), transparent\)/,
    );
    expect(rule("  :root.dark", theme)).toMatch(/--wp-wash:\s*60%/);
  });

  it("keeps the light wash thin, so the wallpaper does not look blurred in light mode (the owner, 2026-12-09)", () => {
    const light = theme.slice(theme.indexOf("  :root {"), theme.indexOf("}", theme.indexOf("  :root {")));
    expect(light).toMatch(/--wp-wash:\s*15%/);
  });

  it("leaves the sidebar and the nav bar as they are", () => {
    const touched = seeThroughRules().join("}");
    expect(touched).not.toMatch(/\.rail/);
    expect(touched).not.toMatch(/\.topbar/);
    expect(touched).not.toMatch(/\.sidebar/);
  });
});

describe("wallpaperBox, the wallpaper laid out like the desktop draws it", () => {
  const screen = { width: 1920, height: 1080 };

  it("fills the screen and moves opposite to the window, so the page looks see-through", () => {
    const box = wallpaperBox({ screen, image: { width: 6144, height: 3456 }, window: { x: 100, y: 50 } });
    expect(box).toEqual({ width: 1920, height: 1080, x: -100, y: -50 });
  });

  it("crops an image taller than the screen from the middle, like Fill Screen", () => {
    const box = wallpaperBox({ screen, image: { width: 1920, height: 1440 }, window: { x: 0, y: 0 } });
    expect(box).toEqual({ width: 1920, height: 1440, x: 0, y: -180 });
  });
});

describe("pagePlace, where the page sits on its monitor, read from macOS (the owner, 2026-12-02)", () => {
  const screens = [
    { x: 0, y: 0, width: 1920, height: 1080 },
    { x: 1920, y: 0, width: 1920, height: 1080 },
  ];
  const brave = { app: "Brave Browser", x: 1928, y: 40, width: 1904, height: 1031 };

  it("puts the page below the browser's own bars and off the monitor's corner", () => {
    const place = pagePlace({ screens, windows: [brave], inner: { width: 1904, height: 950 } });
    expect(place).toEqual({ screen: { width: 1920, height: 1080 }, window: { x: 8, y: 121 } });
  });

  it("picks the browser window the page fills, frontmost first", () => {
    const other = { app: "Brave Browser", x: 10, y: 40, width: 1200, height: 900 };
    const ghostty = { app: "Ghostty", x: 1928, y: 40, width: 1904, height: 1031 };
    const place = pagePlace({ screens, windows: [ghostty, other, brave], inner: { width: 1904, height: 950 } });
    expect(place?.window).toEqual({ x: 8, y: 121 });
  });

  it("gives nothing when no browser window matches, so the page keeps its own guess", () => {
    expect(pagePlace({ screens, windows: [brave], inner: { width: 800, height: 600 } })).toBeNull();
  });
});

describe("keepPlace, the wallpaper holds still when macOS loses the window (the owner, 2026-12-02)", () => {
  const real = { screen: { width: 1920, height: 1080 }, window: { x: 8, y: 121 } };

  it("keeps the last real place while Mission Control or another app hides the browser window", () => {
    expect(keepPlace(real, null)).toEqual(real);
  });

  it("takes a new real place when macOS reports one", () => {
    const moved = { screen: { width: 1920, height: 1080 }, window: { x: 40, y: 121 } };
    expect(keepPlace(real, moved)).toEqual(moved);
  });

  it("has nothing before the first real place, so the page uses its own guess", () => {
    expect(keepPlace(null, null)).toBeNull();
  });
});

describe("wallpaperUrl, the address the page loads the wallpaper from", () => {
  it("names the wallpaper's version, so a new wallpaper is a new address", () => {
    expect(wallpaperUrl("a")).toBe("/api/wallpaper?v=a");
    expect(wallpaperUrl("a")).not.toBe(wallpaperUrl("b"));
  });

  it("escapes a version that is not plain text", () => {
    expect(wallpaperUrl("x y&z")).toBe("/api/wallpaper?v=x%20y%26z");
  });
});

describe("wallpaperVersion, what changes when the theme sets a new wallpaper", () => {
  it("changes with the file", () => {
    expect(wallpaperVersion("/w/a.jpg", 1)).not.toBe(wallpaperVersion("/w/b.jpg", 1));
  });

  it("changes when the same file is written again", () => {
    expect(wallpaperVersion("/w/a.jpg", 1)).not.toBe(wallpaperVersion("/w/a.jpg", 2));
  });
});

describe("parseWallpaperPath, the file System Events names", () => {
  it("takes the first desktop's picture", () => {
    expect(parseWallpaperPath("/Users/user/Pictures/Wallpapers/a.jpg, /Users/user/Pictures/Wallpapers/a.jpg\n")).toBe(
      "/Users/user/Pictures/Wallpapers/a.jpg",
    );
  });

  it("refuses a file that is not an image", () => {
    expect(parseWallpaperPath("/etc/passwd")).toBeNull();
  });
});

describe("wallpaperFile, where the page learns the desktop picture", () => {
  const home = () => mkdtempSync(path.join(tmpdir(), "wallpaper-"));
  const refused = async (): Promise<string> => {
    throw new Error("Not authorized to send Apple events to System Events. (-1743)");
  };

  it("reads the picture the theme switcher wrote, so no System Events permission is needed", async () => {
    const dir = home();
    const picture = path.join(dir, "starship_4-morning-pad.webp");
    writeFileSync(picture, "x");
    const state = path.join(dir, "background");
    writeFileSync(state, `${picture}\n`);
    expect(await wallpaperFile({ stateFile: state, ask: refused })).toBe(picture);
  });

  it("asks System Events only when the theme switcher wrote no picture", async () => {
    const dir = home();
    expect(
      await wallpaperFile({
        stateFile: path.join(dir, "none"),
        ask: async () => "/Users/user/Pictures/a.jpg, /x.jpg\n",
      }),
    ).toBe("/Users/user/Pictures/a.jpg");
  });

  it("skips a written picture that is gone or is not an image", async () => {
    const dir = home();
    const state = path.join(dir, "background");
    writeFileSync(state, "/nowhere/gone.jpg\n");
    expect(await wallpaperFile({ stateFile: state, ask: async () => "/Users/user/Pictures/b.png" })).toBe(
      "/Users/user/Pictures/b.png",
    );
    writeFileSync(state, "/etc/passwd\n");
    expect(await wallpaperFile({ stateFile: state, ask: async () => "/Users/user/Pictures/b.png" })).toBe(
      "/Users/user/Pictures/b.png",
    );
  });
});
