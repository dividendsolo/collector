import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { nextSort, ServiceHead, type Svc, sortBy } from "@/components/services";
import { PAGE_CSS } from "./page-css";

const svc = (name: string, over: Partial<Svc> = {}): Svc => ({
  name,
  url: `https://${name.toLowerCase()}.example.com`,
  status: "online",
  ms: 100,
  error: null,
  hosting: null,
  paid: false,
  ...over,
});
const names = (list: Svc[]) => list.map((x) => x.name);
const full = (score: number | null) => ({ url: "u", at: 0, score });

describe("Service health sorts by any column", () => {
  it("sorts by service name, A to Z and back", () => {
    const list = [svc("Situation"), svc("abide"), svc("Darndest")];
    expect(names(sortBy(list, { key: "name", dir: "asc" }))).toEqual(["abide", "Darndest", "Situation"]);
    expect(names(sortBy(list, { key: "name", dir: "desc" }))).toEqual(["Situation", "Darndest", "abide"]);
  });

  it("sorts by hosting, with no hosting read as Self-hosted", () => {
    const list = [svc("A", { hosting: "Vercel" }), svc("B"), svc("C", { hosting: "Cloudflare" })];
    expect(names(sortBy(list, { key: "host", dir: "asc" }))).toEqual(["C", "B", "A"]);
  });

  it("sorts by the roast's current score, and keeps a site with no roast last both ways", () => {
    const list = [
      svc("Low", { full: full(56) }),
      svc("None"),
      svc("High", { full: full(74) }),
      svc("Mid", { full: full(68) }),
    ];
    expect(names(sortBy(list, { key: "roast", dir: "desc" }))).toEqual(["High", "Mid", "Low", "None"]);
    expect(names(sortBy(list, { key: "roast", dir: "asc" }))).toEqual(["Low", "Mid", "High", "None"]);
  });

  it("sorts by response time", () => {
    const list = [svc("A", { ms: 300 }), svc("B", { ms: 100 }), svc("C", { ms: 200 })];
    expect(names(sortBy(list, { key: "ms", dir: "asc" }))).toEqual(["B", "C", "A"]);
    expect(names(sortBy(list, { key: "ms", dir: "desc" }))).toEqual(["A", "C", "B"]);
  });

  it("sorts by status, worst first, then by name", () => {
    const list = [svc("Up"), svc("Down", { status: "down" }), svc("Also up"), svc("Slow", { status: "slow" })];
    expect(names(sortBy(list, { key: "status", dir: "asc" }))).toEqual(["Down", "Slow", "Also up", "Up"]);
    expect(names(sortBy(list, { key: "status", dir: "desc" }))).toEqual(["Also up", "Up", "Slow", "Down"]);
  });

  it("breaks a tie A to Z by name, in either direction", () => {
    const list = [svc("Zed", { ms: 100 }), svc("Abe", { ms: 100 }), svc("Moe", { ms: 300 })];
    expect(names(sortBy(list, { key: "ms", dir: "desc" }))).toEqual(["Moe", "Abe", "Zed"]);
    expect(names(sortBy([svc("Omarchy"), svc("Abide"), svc("Analytics")], { key: "roast", dir: "desc" }))).toEqual([
      "Abide",
      "Analytics",
      "Omarchy",
    ]);
  });

  it("starts a new column in its natural order and flips the same column", () => {
    expect(nextSort({ key: "ms", dir: "desc" }, "name")).toEqual({ key: "name", dir: "asc" });
    expect(nextSort({ key: "name", dir: "asc" }, "roast")).toEqual({ key: "roast", dir: "desc" });
    expect(nextSort({ key: "name", dir: "asc" }, "ms")).toEqual({ key: "ms", dir: "desc" });
    expect(nextSort({ key: "ms", dir: "desc" }, "ms")).toEqual({ key: "ms", dir: "asc" });
  });

  it("makes every heading a button, and marks the sorted one for a screen reader", () => {
    const html = renderToStaticMarkup(
      createElement(ServiceHead, { sort: { key: "roast", dir: "desc" }, onSort: () => {} }),
    );
    for (const label of ["Service", "Hosting", "Roast", "Response", "Status"]) {
      expect(html).toMatch(new RegExp(`<button type="button"[^>]*aria-label="[^"]*${label}[^"]*"[^>]*>${label}`));
    }
    expect(html).toContain('aria-label="Roast, sorted descending"');
    expect(html).toContain('aria-label="Sort by Service"');
    expect(html.match(/sorted (ascending|descending)/g)).toHaveLength(1);
    expect(html).toMatch(/^<li class="head">/);
  });

  it("styles the heading buttons as the plain headings they were, with a hover and a press state", () => {
    const css = PAGE_CSS;
    expect(css).toMatch(/\.health\.cols li\.head button \{[^}]*all: unset;/);
    expect(css).toMatch(/\.health\.cols li\.head button:hover \{/);
    expect(css).toMatch(/\.health\.cols li\.head button:active \{/);
    expect(css).toMatch(/\.health\.cols li\.head button:focus-visible \{/);
    expect(css).toMatch(/\.health\.cols li\.head button \{[^}]*transition: color var\(--duration-hover\) ease;/);
  });
});
