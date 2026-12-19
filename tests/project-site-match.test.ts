import { describe, expect, it } from "vitest";
import { siteForProject, siteHost } from "@/lib/repos";

const EXAMPLE = { name: "example.com", url: "https://example.com" };
const COLLECTOR = { name: "collector.dividendsolo.com", url: "https://collector.dividendsolo.com" };

describe("the site a project row serves", () => {
  it("matches a repo to the site named after it, dot or no dot", () => {
    expect(siteForProject("example", [EXAMPLE])).toEqual(EXAMPLE);
  });

  it("reads a hyphen, a capital and a dot as the same name", () => {
    expect(siteForProject("zero-phase", [{ name: "Zero Phase", url: "https://zerophase.app" }])).toEqual({
      name: "Zero Phase",
      url: "https://zerophase.app",
    });
    expect(siteForProject("collector", [COLLECTOR])).toEqual(COLLECTOR);
  });

  it("takes the site whose own name matches first, then the site its host names", () => {
    const named = { name: "collector-tools", url: "https://tools.example.org" };
    expect(siteForProject("collector-tools", [COLLECTOR, named])).toEqual(named);
    expect(siteForProject("collector", [COLLECTOR, named])).toEqual(COLLECTOR);
  });

  it("takes the named site over a path check on the same host listed before it", () => {
    const status = { name: "Example status", url: "https://example.com/status" };
    const named = { name: "Example", url: "https://example.com" };
    expect(siteForProject("example", [status, named])).toEqual(named);
  });

  it("takes the site itself over a path check on its host listed before it, with no name match", () => {
    const health = { name: "zerophase.app/api/health", url: "https://zerophase.app/api/health" };
    const site = { name: "zerophase.app", url: "https://zerophase.app/" };
    expect(siteForProject("zero-phase", [health, site])).toEqual(site);
    expect(siteForProject("zero-phase", [health])).toEqual(health);
  });

  it("names no site for a repo no site matches, so nothing is guessed", () => {
    expect(siteForProject("library", [EXAMPLE, COLLECTOR])).toBeUndefined();
    expect(siteForProject("", [EXAMPLE])).toBeUndefined();
  });

  it("reads a site's host from its address, without the scheme, the www. or a path", () => {
    expect(siteHost("https://www.example.com/up")).toBe("example.com");
    expect(siteHost("example.com")).toBe("example.com");
  });
});
