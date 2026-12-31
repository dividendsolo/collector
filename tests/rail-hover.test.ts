import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NAV, RailItem } from "@/components/app";
import { Edition } from "@/components/edition";
import { ThemeToggle } from "@/components/theme";
import { INSET, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const GATE = "@media (hover: hover) and (pointer: fine) {";

const closeOf = (at: number) => {
  let depth = 0;
  for (let i = at; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return css.length;
};

const splitGate = () => {
  const bodies: string[] = [];
  let rest = "";
  let at = 0;
  for (let found = css.indexOf(GATE); found !== -1; found = css.indexOf(GATE, at)) {
    const end = closeOf(found);
    rest += css.slice(at, found);
    bodies.push(css.slice(found + GATE.length, end));
    at = end + 1;
  }
  return { body: bodies.join("\n"), rest: rest + css.slice(at) };
};

const gated = splitGate();

describe("the rail opens for a mouse and for the keyboard, never for a tap", () => {
  it("keeps every hover style inside the pointer gate", () => {
    expect(gated.body).toContain(".rail:hover {");
    expect(gated.body).toContain(".rail:hover .app-label");
    expect(gated.body).toContain(".rail:hover .tag");
    expect(gated.body).toContain(".rail:hover a.app-item::after");
    expect(gated.body).toContain(".rail a.app-item:hover {");
    expect(gated.body).toContain(".rail a.item:hover svg.app-i");
  });

  it("leaves no hover style outside the gate", () => {
    expect(gated.rest).not.toContain(".rail:hover");
    expect(gated.rest).not.toContain(".rail a.app-item:hover");
  });

  it("opens the rail on the keyboard's own focus", () => {
    expect(gated.rest).toContain(`width: calc(200px + ${ref(INSET.left)});`);
    expect(gated.rest).toMatch(/\.rail:has\(:focus-visible\)\s+\.app-label/);
    expect(gated.rest).toMatch(/\.rail:has\(:focus-visible\)\s+a\.app-item::after/);
  });

  it("hides every text in the rail while it is closed: the GitHub link, each page and the theme", () => {
    const parts = [
      createElement(Edition),
      ...NAV.map((item) => createElement(RailItem, { item, lit: "" })),
      createElement(ThemeToggle),
    ];
    for (const part of parts) {
      const labels = renderToStaticMarkup(part).match(/<span class="label[^"]*">/g);
      expect(labels).toEqual(['<span class="label app-label">']);
    }
    expect(gated.rest).toMatch(/\.rail \.app-label,\s+\.rail \.tag \{\s+opacity: 0;/);
  });

  it("never opens the rail on focus-within, which a tap also matches", () => {
    expect(css).not.toContain(":focus-within");
  });
});
