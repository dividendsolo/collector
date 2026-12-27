import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProposalChecks } from "@/components/proposal-checks";
import { MOTION, ref } from "@/lib/motion";
import { type Check, checksOf, DEFAULT_CHECK_RULES } from "@/lib/proposal-checks";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const block = (at: number) => {
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  throw new Error(`block at ${at} is not closed`);
};

const openRowRule = () => {
  const rule = [...css.matchAll(/^\s*tr\.checks-row\s*\{/gm)]
    .map((m) => block(m.index))
    .find((b) => b.includes("@starting-style"));
  expect(rule, "the opened row has its entrance rule").toBeDefined();
  return rule as string;
};

const rules = { ...DEFAULT_CHECK_RULES, minimumBudget: 2_000 };

const draw = (answers: {
  what: string | null;
  budget: string | null;
  decides: string | null;
  live_by: string | null;
}) => renderToStaticMarkup(createElement(ProposalChecks, { checks: checksOf(answers, rules, "2026-12-15") }));

const answered = {
  what: "website",
  budget: "5k-15k",
  decides: "me",
  live_by: "2027-01-02",
};

describe("a proposal's own four checks (collector#632)", () => {
  it("lists each check with its one-line reason, and names the ones that flag", () => {
    const html = draw({ ...answered, budget: "under-1k", decides: "someone-else" });
    for (const reason of [
      "What: A website",
      "Budget: Under $1,000, under your $2,000 minimum",
      "Who decides: Someone else, so ask who signs",
      "Live by: 2027-01-02",
    ])
      expect(html, reason).toContain(reason);
    expect(html).toContain('data-state="flagged"');
    expect(html).toContain('data-state="passed"');
  });

  it("lists the missing answers as the questions to ask in discovery", () => {
    const html = draw({ ...answered, what: null, budget: null, decides: null, live_by: null });
    expect(html).toContain("Ask in discovery");
    for (const question of [
      "What do you want built?",
      "What can you spend on it?",
      "Who decides and pays?",
      "When do you need it live?",
    ])
      expect(html, question).toContain(question);
  });

  it("asks for nothing in discovery when every answer is in hand", () => {
    expect(draw(answered)).not.toContain("Ask in discovery");
  });

  it("draws a flagged check and a missing one differently, so the eye finds the flag first", () => {
    const checks: Check[] = checksOf({ ...answered, budget: "under-1k", live_by: null }, rules, "2026-12-15");
    const html = renderToStaticMarkup(createElement(ProposalChecks, { checks }));
    expect(html).toContain('data-state="flagged"');
    expect(html).toContain('data-state="missing"');
  });

  it("keeps the opened row's text inside the visible table when a phone scrolls the table sideways", () => {
    const rule = (selector: RegExp) => {
      const m = css.match(selector);
      expect(m?.index, String(selector)).toBeDefined();
      return block(m?.index as number);
    };
    expect(rule(/^\s*\.pages-wrap\.proposals\s*\{/m)).toMatch(/container-type:\s*inline-size;/);
    const body = rule(/^\s*\.checks-body\s*\{/m);
    expect(body).toMatch(/position:\s*sticky;/);
    expect(body).toMatch(/left:\s*0;/);
    expect(body).toMatch(/width:\s*100cqi;/);
    expect(body).toMatch(/box-sizing:\s*border-box;/);
    expect(body).toMatch(/white-space:\s*normal;/);
    expect(rule(/^\s*tr\.checks-row td\s*\{/m)).toMatch(/padding:\s*0;/);
  });

  it("fades the opened row in over 200ms on the strong ease-out, from nothing and grown out of the row", () => {
    const rule = openRowRule();
    expect(rule).toContain(`opacity ${ref(MOTION.glide)} ${ref(MOTION.easeOut)}`);
    expect(rule).toContain(`transform ${ref(MOTION.glide)} ${ref(MOTION.easeOut)}`);
    expect(rule).toMatch(/transform-origin:\s*top center;/);
    expect(rule).toMatch(/@starting-style\s*\{\s*opacity: 0;\s*transform: scale\(0\.97\);\s*\}/);
  });

  it("leaves the opened row's entrance untransformed when the reader asks for reduced motion", () => {
    const media = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\)\s*\{/g)]
      .map((m) => block(m.index))
      .find((b) => b.includes("tr.checks-row"));
    expect(media, "the row has a reduced motion rule").toBeDefined();
    const base = css.indexOf(media as string);
    const at = base + (media as string).search(/\btr\.checks-row\s*\{/);
    expect(block(at)).toMatch(/@starting-style\s*\{\s*transform: none;\s*\}/);
  });
});
