import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ServiceHealthPanel, type Svc } from "@/components/services";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const rule = (selector: string) => {
  const at = css.indexOf(selector);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

const svc = (name: string, ms: number, roast?: { score: number; at: number }): Svc => ({
  name,
  url: `https://${name.toLowerCase()}.example.com`,
  status: "online",
  ms,
  error: null,
  hosting: "Self-hosted",
  paid: false,
  ...(roast
    ? { full: { url: `https://${name.toLowerCase()}.example.com`, at: roast.at, score: roast.score, fixes: [] } }
    : {}),
});

const NINE = Array.from({ length: 9 }, (_, i) => svc(`Svc${i + 1}`, 500 - i * 10));
const render = (list: Svc[]) => renderToStaticMarkup(createElement(ServiceHealthPanel, { svc: list }));

describe("Service health lists every service (collector#314)", () => {
  it("renders all nine, not the first five", () => {
    const html = render(NINE);
    for (const s of NINE) expect(html).toContain(s.name);
  });

  it("scrolls the list instead of growing the panel past its neighbour", () => {
    const r = rule(".services-health.services-scroll");
    expect(r).not.toBe("");
    expect(r).toMatch(/overflow-y:\s*auto/);
    expect(r).toMatch(/(max-height|flex)/);
  });

  it("gives the list its own column headings, so each field is a column", () => {
    const html = render([svc("Situation", 419, { score: 62, at: Date.parse("2026-11-24") })]);
    expect(html).toContain("Service");
    expect(html).toContain("Hosting");
    expect(html).toContain("Roast");
  });

  it("puts the roast score in its own column, not glued to the url", () => {
    const html = render([svc("Situation", 419, { score: 62, at: Date.parse("2026-11-24") })]);
    expect(html).toMatch(/class="[^"]*col-roast/);
    expect(html).toContain("62");
  });

  it("leaves a service with no roast an empty roast column, not a missing one", () => {
    const html = render([svc("Analytics", 346)]);
    expect(html).toMatch(/class="[^"]*col-roast/);
  });
});
