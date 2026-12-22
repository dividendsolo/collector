import { describe, expect, it, vi } from "vitest";
import { badConfigValues } from "@/lib/server/config";
import { frameWorld, read } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks which sites to monitor (collector#18)", () => {
  const answers = [
    "--container",
    "no",
    "--start-at-login",
    "no",
    "--github",
    "no",
    "--cards",
    "local",
    "--ai-usage",
    "none",
    "--machines",
    "none",
  ];
  const hosted = ["--services", "vercel,cloudflare"];
  const found = ["https://app-one.vercel.app", "https://two.example.com", "https://example.com"];
  const keysInEnv = { env: "VERCEL_TOKEN=test-vercel-token\nCLOUDFLARE_REGISTRAR_TOKEN=test-cloudflare-token\n" };
  const world = { ...keysInEnv, sites: found };

  it("suggests the sites it read from Vercel and Cloudflare, ticks them, and saves the picks to config.json", () => {
    const w = frameWorld([...answers, ...hosted], "\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.sites).toContain("--vercel");
    expect(w.sites).toContain("--cloudflare");
    expect(w.stdout).toContain("Collector opens each site once a minute and warns you when one goes down:");
    expect(w.stdout).toContain("  1. [x] https://app-one.vercel.app");
    expect(w.stdout).toContain("  2. [x] https://two.example.com");
    expect(w.stdout).toContain("  3. [x] https://example.com");
    expect(w.stdout).toContain("Monitor your sites: app-one.vercel.app, two.example.com and example.com");
    expect(w.cfg().services).toEqual([
      { name: "app-one.vercel.app", url: "https://app-one.vercel.app" },
      { name: "two.example.com", url: "https://two.example.com" },
      { name: "example.com", url: "https://example.com" },
    ]);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("unticks a suggested site by its number, and adds a site typed at the prompt", () => {
    const w = frameWorld([...answers, ...hosted], "1,shop.example.com\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.cfg().services.map((s: { url: string }) => s.url)).toEqual([
      "https://two.example.com",
      "https://example.com",
      "https://shop.example.com",
    ]);
    expect(w.cfg().services[2]).toEqual({ name: "shop.example.com", url: "https://shop.example.com" });
  });

  it("answers with no prompt from --sites, and writes the sites it names", () => {
    const w = frameWorld([...answers, "--services", "none", "--sites", "https://a.example.com,b.example.com/up"], "");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector opens each site once a minute");
    expect(w.cfg().services).toEqual([
      { name: "a.example.com", url: "https://a.example.com" },
      { name: "b.example.com", url: "https://b.example.com/up" },
    ]);
  });

  it("with --sites none: watches no site, and the summary says no", () => {
    const w = frameWorld([...answers, "--services", "none", "--sites", "none"], "");
    expect(w.code).toBe(0);
    expect(w.cfg().services).toBeUndefined();
    expect(w.stdout).toContain("[ ] Monitor your sites: no");
  });

  it("with --sites none on a config that holds a site: removes the site, as the answer none at the prompt does", () => {
    const existing = `${JSON.stringify({ services: [{ name: "example.com", url: "https://example.com" }] })}\n`;
    const w = frameWorld([...answers, "--services", "none", "--sites", "none"], "", existing);
    expect(w.code).toBe(0);
    expect(w.cfg().services).toBeUndefined();
    expect(w.stdout).toContain("[ ] Monitor your sites: no");
  });

  it("with --sites on a config that holds sites: watches only the named sites, and keeps a named site's own fields", () => {
    const existing = `${JSON.stringify({
      services: [
        { name: "App one", url: "https://app-one.vercel.app", paid: true, headers: { "x-check": "1" } },
        { name: "api.example.com", url: "https://api.example.com" },
      ],
    })}\n`;
    const w = frameWorld(
      [...answers, "--services", "none", "--sites", "https://app-one.vercel.app,shop.example.com"],
      "",
      existing,
    );
    expect(w.code).toBe(0);
    expect(w.cfg().services).toEqual([
      { name: "App one", url: "https://app-one.vercel.app", paid: true, headers: { "x-check": "1" } },
      { name: "shop.example.com", url: "https://shop.example.com" },
    ]);
  });

  it("keeps a service the user wrote by hand, with its own name and paid flag", () => {
    const existing = `${JSON.stringify({
      services: [
        { name: "App one", url: "https://app-one.vercel.app", paid: true },
        { name: "api.example.com", url: "https://api.example.com" },
      ],
    })}\n`;
    const w = frameWorld([...answers, ...hosted], "\n", existing, { ...keysInEnv, sites: found.slice(0, 2) });
    expect(w.code).toBe(0);
    expect(w.cfg().services).toEqual([
      { name: "App one", url: "https://app-one.vercel.app", paid: true },
      { name: "two.example.com", url: "https://two.example.com" },
      { name: "api.example.com", url: "https://api.example.com" },
    ]);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("asks about no site when Vercel and Cloudflare were not ticked and config.json holds none", () => {
    const w = frameWorld([...answers, "--services", "none"], "\n");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector opens each site once a minute");
    expect(w.cfg().services).toBeUndefined();
  });

  it("refuses a --sites value that is not a site, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--services", "none", "--sites", "not a site"], "");
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--sites needs");
    expect(w.cfg()).toBeNull();
  });
});
