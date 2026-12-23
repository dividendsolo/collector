import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Crumb, NAV, PAGES, route } from "@/components/app";

const src = readFileSync(path.join(process.cwd(), "components", "app.tsx"), "utf8");

const crumb = (hash: string) => renderToStaticMarkup(createElement(Crumb, { r: route(hash) }));

describe("the page table", () => {
  it("names every page once, each with a hash of its own or a matcher", () => {
    const names = PAGES.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    expect(PAGES.filter((p) => !p.hash && !p.match)).toEqual([]);
  });

  it("routes a page's own hash to that page, lit where its entry says", () => {
    for (const page of PAGES) {
      if (!page.hash) continue;
      const r = route(page.hash);
      expect([page.hash, r.page, r.lit]).toEqual([page.hash, page.name, page.lit]);
    }
  });

  it("routes a child page from the matcher beside its entry", () => {
    const children = [
      ["#/card/one/1", "card", "work"],
      ["#/card/acme/one/1", "card", "work"],
      ["#/projects/acme/one", "project", "projects"],
      ["#/agents/buildbox/lead-watch", "agent", "agents"],
      ["#/cron/buildbox/lead-watch", "job", "cron"],
      ["#/briefs/buildbox/lead-watch.md", "brief", "briefs"],
      [`#/roast/${encodeURIComponent("https://acme.example")}`, "roast", "services"],
      ["#/analytics/acme.example", "analytics-site", "analytics"],
      ["#/history/opened", "history", "work"],
    ];
    for (const [hash, page, lit] of children) {
      expect([hash, route(hash).page, route(hash).lit]).toEqual([hash, page, lit]);
    }
    const reached = new Set([...PAGES.filter((p) => p.hash).map((p) => p.name), ...children.map(([, page]) => page)]);
    expect([...reached].sort()).toEqual(PAGES.map((p) => p.name).sort());
  });

  it("sends an address no entry claims to the Dashboard, a child page's params missing too", () => {
    for (const hash of ["#/", "#/nothing", "#/keys/nope", "#/roast/", "#/card/one"]) {
      expect([hash, route(hash).page]).toEqual([hash, "dashboard"]);
    }
  });

  it("sends the bare name of a page with no hash of its own to the Dashboard", () => {
    const bare = PAGES.filter((p) => !p.hash).map((p) => `#/${p.name}`);
    expect(bare).toEqual(expect.arrayContaining(["#/card", "#/history"]));
    for (const hash of bare) {
      expect([hash, route(hash).page, route(hash).lit]).toEqual([hash, "dashboard", "dashboard"]);
    }
  });

  it("makes the rail of the entries that hold a nav row, each opening its own page", () => {
    expect(NAV.map((n) => n.page)).toEqual(PAGES.filter((p) => p.rail).map((p) => p.name));
    for (const item of NAV) {
      expect([item.href, route(item.href).page, route(item.href).lit]).toEqual([item.href, item.page, item.page]);
    }
  });

  it("keeps every page's old crumb", () => {
    expect(crumb("#/keys")).toBe("Projects / Payment keys");
    expect(crumb("#/week")).toBe("Work / Week in code");
    expect(crumb("#/analytics/all")).toBe("Analytics / All sites");
    expect(crumb("#/card/one/1")).toContain('aria-label="one#1"');
    expect(crumb("#/card/one/1")).toContain("Work / Card / ");
    expect(crumb("#/agents/buildbox/lead-watch")).toBe("Agents / lead-watch");
    expect(crumb("#/history/merged")).toBe("Work / PRs merged");
    expect(crumb("#/domains")).toBe("Domains");
  });

  it("holds no second register of a page: no switch case, no set of names", () => {
    expect(src).not.toMatch(/\bcase "/);
    expect(src).not.toMatch(/new Set\(\[/);
  });
});
