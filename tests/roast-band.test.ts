import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ServiceRows, type Svc } from "@/components/services";
import { roastBand } from "@/lib/roast";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

describe("a roast score is coloured by its band (collector#321)", () => {
  it("is red under 60", () => {
    for (const score of [0, 2, 59]) expect(roastBand(score)).toBe("bad");
  });

  it("is amber from 60 up to but not including 80", () => {
    for (const score of [60, 62, 79]) expect(roastBand(score)).toBe("warn");
  });

  it("is green at 80 and above", () => {
    for (const score of [80, 90, 100]) expect(roastBand(score)).toBe("good");
  });

  it("puts the band on the roast link in the Service health panel", () => {
    const svc = (score: number): Svc => ({
      name: "Site",
      url: "https://site.example.com",
      status: "online",
      ms: 100,
      error: null,
      hosting: "Self-hosted",
      paid: false,
      full: { url: "https://site.example.com", at: Date.parse("2026-11-24"), score, fixes: [] },
    });
    const html = (score: number) => renderToStaticMarkup(createElement(ServiceRows, { list: [svc(score)] }));
    expect(html(2)).toMatch(/class="[^"]*roast[^"]*bad/);
    expect(html(62)).toMatch(/class="[^"]*roast[^"]*warn/);
    expect(html(88)).toMatch(/class="[^"]*roast[^"]*good/);
  });

  it("keeps the band colour on hover: the panel's white hover skips the roast link, which underlines instead", () => {
    expect(css).not.toContain(".health .col-roast a:hover");
    expect(css).toMatch(/\.health \.sub a:not\(\.roast\):hover \{/);
    expect(css).toMatch(/\.health \.sub a\.roast:hover \{\s*text-decoration: underline;/);
  });

  it("colours each band from the app's own tokens, never a raw colour", () => {
    for (const [band, token] of [
      ["bad", "--red"],
      ["warn", "--amber"],
      ["good", "--green"],
    ]) {
      const at = css.indexOf(`.health .col-roast a.services-${band}`);
      expect(at, `${band} has a rule`).toBeGreaterThan(-1);
      expect(css.slice(at, css.indexOf("}", at))).toContain(`var(${token})`);
    }
  });

  it("colours only the number after the fixes by its band, and leaves the arrow grey", () => {
    for (const [band, token] of [
      ["bad", "--red"],
      ["warn", "--amber"],
      ["good", "--green"],
    ]) {
      expect(css).toMatch(
        new RegExp(`\\.health \\.col-roast \\.roast-after \\.services-${band} \\{\\s*color: var\\(${token}\\);`),
      );
    }
    expect(css).toMatch(/\.health \.col-roast \.roast-after \{[^}]*white-space: nowrap;[^}]*margin-left: 6px;/);
    expect(css).toMatch(/\.health \.col-roast \.roast-after \.arrow \{\s*color: var\(--faint\);/);
  });

  it("sets the whole cell in the mono face, with the date grey so only the scores carry colour", () => {
    expect(css).toMatch(/\.health \.col-roast\.services-sub \{[^}]*font-family: var\(--mono\);/);
    expect(css).not.toMatch(/\.health \.col-roast \{[^}]*font-family/);
    expect(css).toMatch(/\.health \.col-roast \.roast-day \{[^}]*color: var\(--faint\);/);
  });
});
