import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { API_CRITICALITIES } from "@/lib/server/config";
import { readFeed } from "@/lib/server/vendors";
import { STATUS_PAGES, statusPagesFor } from "@/lib/vendor-pages";

const summary = JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests/fixtures/statuspage-summary.json"), "utf8"));

describe("the status pages the install offers (collector#20)", () => {
  it("offers a page only for the services the answers chose", () => {
    expect(statusPagesFor({ github: false, ai: [], services: [] })).toEqual([]);
    expect(statusPagesFor({ github: true, ai: ["anthropic"], services: ["vercel"] }).map((page) => page.name)).toEqual([
      "GitHub",
      "Claude",
      "Vercel",
    ]);
    expect(
      statusPagesFor({ github: false, ai: ["minimax", "kimi-coding"], services: ["cloudflare"] }).map(
        (page) => page.name,
      ),
    ).toEqual(["MiniMax", "Kimi", "Cloudflare"]);
  });

  it("offers one page per answer, in the install's own order, and names each slug once", () => {
    const slugs = STATUS_PAGES.map((page) => page.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(statusPagesFor({ github: true, ai: ["minimax", "minimax"], services: [] }).map((page) => page.slug)).toEqual(
      ["github", "minimax"],
    );
  });

  it("offers only a page the reader reads: the page's own summary, a feed, or a probe", () => {
    for (const page of STATUS_PAGES) {
      if (page.probe) {
        expect(page.probe).toMatch(/^https:\/\/[^\s]+$/);
        continue;
      }
      expect(readFeed(page.feed ? { overall: "degraded" } : summary, page.feed ?? page.url)).not.toBeNull();
    }
  });

  it("names a status page's host, so the reader finds the summary under it", () => {
    for (const page of STATUS_PAGES.filter((one) => !one.feed && !one.probe))
      expect(new URL(page.url).pathname).toBe("/");
  });

  it("gives every page a name, a url and a criticality the config accepts", () => {
    for (const page of STATUS_PAGES) {
      expect(page.name.trim()).not.toBe("");
      expect(page.url).toMatch(/^https:\/\//);
      expect(API_CRITICALITIES).toContain(page.criticality);
    }
  });
});
