import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const picker = readFileSync(path.join(process.cwd(), "components", "projects.tsx"), "utf8");

describe("the repo search box on a phone", () => {
  it("is 16px on a touch screen, so iOS does not zoom the page on focus", () => {
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*\.search \{\s*font-size: 16px;\s*\}\s*\}/);
  });

  it("labels the return key as search", () => {
    expect(picker).toMatch(/className="search"[\s\S]*?enterKeyHint="search"[\s\S]*?\/>/);
  });

  it("starts the keyboard in lowercase and turns autocorrect off, so a repo name is kept as typed", () => {
    const input = picker.match(/<input\b[\s\S]*?className="search"[\s\S]*?\/>/)?.[0];
    expect(input).toBeDefined();
    expect(input).toContain('autoCapitalize="none"');
    expect(input).toContain('autoCorrect="off"');
  });
});
