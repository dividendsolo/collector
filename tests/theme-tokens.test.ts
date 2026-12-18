import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INSET, MOTION, TRANSITION } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const globals = read("app/globals.css");
const motion = read("app/motion.css");
const theme = read("app/theme.css");
const layout = read("app/layout.tsx");

const declarations = (css: string) => new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1]));
const used = (css: string) => new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1]));
const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const block = (css: string, selector: string) => {
  const found = css.match(new RegExp(`(^|\\n)\\s*${escaped(selector)}\\s*\\{([^}]*)\\}`));
  expect(found, `${selector} must exist`).not.toBeNull();
  return found?.[2] ?? "";
};

const motionTokens = new Set<string>(
  [...Object.values(MOTION), ...Object.values(INSET), ...Object.values(TRANSITION)].map((token) => token.css),
);
const inlineSet = new Set([
  "--handoff-delay",
  "--handoff-x1",
  "--handoff-x2",
  "--handoff-y1",
  "--handoff-y2",
  "--marquee-gap",
  "--marquee-shift",
  "--marquee-time",
  "--pinned-up",
  "--weeks",
  "--wp-h",
  "--wp-url",
  "--wp-w",
  "--wp-x",
  "--wp-y",
]);
const unresolvedLegacy = new Set(["--text-2"]);

describe("theme tokens live apart from panel rules", () => {
  it("keeps the light and dark token blocks in app/theme.css", () => {
    expect(block(theme, ":root")).toMatch(/--bg:\s*oklch/);
    expect(block(theme, ":root.dark")).toMatch(/--bg:\s*oklch/);
  });

  it("leaves no :root or @theme block in app/globals.css", () => {
    expect(globals).not.toMatch(/(^|\n)\s*:root\s*\{/);
    expect(globals).not.toMatch(/(^|\n)\s*:root\.dark\s*\{/);
    expect(globals).not.toMatch(/@theme\s/);
  });

  it("loads app/theme.css before app/globals.css", () => {
    const themeImport = layout.indexOf('import "./theme.css";');
    const globalsImport = layout.indexOf('import "./globals.css";');
    expect(themeImport).toBeGreaterThan(-1);
    expect(globalsImport).toBeGreaterThan(themeImport);
  });

  it("defines the same theme tokens in both :root and :root.dark", () => {
    const light = declarations(block(theme, ":root"));
    const dark = declarations(block(theme, ":root.dark"));
    expect([...light].filter((name) => !dark.has(name))).toEqual([]);
    expect([...dark].filter((name) => !light.has(name))).toEqual([]);
  });

  it("defines every panel token in both theme blocks, the motion sheet, or locally", () => {
    const light = declarations(block(theme, ":root"));
    const dark = declarations(block(theme, ":root.dark"));
    const local = declarations(PAGE_CSS);
    const missing: string[] = [];
    for (const css of [PAGE_CSS, motion]) {
      for (const name of used(css)) {
        if (name.startsWith("--tw-")) continue;
        if (inlineSet.has(name) || unresolvedLegacy.has(name)) continue;
        if (motionTokens.has(name)) continue;
        if (local.has(name)) continue;
        if (!light.has(name) || !dark.has(name)) missing.push(name);
      }
    }
    expect([...new Set(missing)].sort()).toEqual([]);
  });

  it("keeps every motion token in the generated motion sheet", () => {
    const defined = declarations(motion);
    for (const name of motionTokens) expect(defined.has(name), `${name} missing from app/motion.css`).toBe(true);
  });
});
