import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

const block = (source: string, at: number) => {
  let depth = 0;
  for (let i = source.indexOf("{", at); i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(at, i + 1);
  }
  throw new Error(`block at ${at} is not closed`);
};

const forms = [
  ["the New card form", "app/panels/waiting.css", /\.waiting-fields\.new-ticket-form\s*\{/],
  [
    "the Add provider and Add fallback forms",
    "app/panels/ai.css",
    /\.ai-fields\.provider-show,\s*\.ai-fields\.provider-fallback\s*\{/,
  ],
] as const;

describe("the New card, Add provider and Add fallback forms", () => {
  it.each(forms)(
    "%s fades and scales in from 0.97 over 200ms on the strong ease-out, from the top right",
    (_form, file, selector) => {
      const sheet = read(file);
      const rule = [...sheet.matchAll(new RegExp(`^\\s*${selector.source}`, "gm"))]
        .map((m) => block(sheet, m.index as number))
        .find((b) => b.includes("@starting-style"));
      expect(rule, `${file} gives the form an entrance`).toBeDefined();
      expect(rule).toMatch(/transform-origin:\s*top right;/);
      expect(rule).toContain(`opacity ${ref(MOTION.glide)} ${ref(MOTION.easeOut)},`);
      expect(rule).toContain(`transform ${ref(MOTION.glide)} ${ref(MOTION.easeOut)};`);
      expect(rule).toMatch(/@starting-style\s*\{\s*opacity:\s*0;\s*transform:\s*scale\(0\.97\);\s*\}/);
      expect(rule).not.toMatch(/scale\(0\)/);
    },
  );

  it.each(forms)("only fades %s under reduced motion", (_form, file, selector) => {
    const sheet = read(file);
    const reduced = [...sheet.matchAll(/@media \(prefers-reduced-motion: reduce\)/g)]
      .map((m) => block(sheet, m.index as number))
      .find((b) => selector.test(b));
    expect(reduced, `${file} has a reduced-motion block for the form`).toBeDefined();
    expect(reduced).toMatch(/@starting-style\s*\{\s*transform:\s*none;\s*\}/);
    expect(reduced).not.toMatch(/opacity/);
  });

  it("leave the always-present .fields forms without an entrance", () => {
    const plain = [...css.matchAll(/^\s*\.fields\s*\{/gm)].map((m) => block(css, m.index as number));
    for (const rule of plain) expect(rule).not.toMatch(/@starting-style|transition/);
  });
});
