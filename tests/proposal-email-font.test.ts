import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS.replace(/\s+/g, " ");

const blocksFor = (selector: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, sel]) => sel.split(",").some((s) => s.trim() === selector))
    .map(([, , body]) => body);

describe("the proposal email box reads at the same size as every other field on a phone (collector#633)", () => {
  it("lets the coarse-pointer 16px rule reach the tall email box", () => {
    const coarse = css.slice(css.indexOf("@media (pointer: coarse) { .fields input"));
    expect(coarse).toMatch(
      /^@media \(pointer: coarse\) \{ \.fields input, \.fields select, \.fields textarea \{ font-size: 16px; \}/,
    );
    const tall = blocksFor(".fields textarea.tall");
    expect(tall.length).toBeGreaterThan(0);
    for (const body of tall) {
      expect(body).not.toMatch(/(^|;)\s*font(-size)?\s*:/);
    }
  });
});
