import { describe, expect, it, vi } from "vitest";
import { badConfigValues } from "@/lib/server/config";
import { warnings } from "@/lib/server/warnings";
import { frameWorld } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks which status pages to watch (collector#20)", () => {
  const answers = [
    "--container",
    "no",
    "--start-at-login",
    "no",
    "--github",
    "yes",
    "--cards",
    "local",
    "--ai-usage",
    "anthropic,nous",
    "--machines",
    "none",
    "--services",
    "vercel,cloudflare",
    "--sites",
    "none",
    "--projects",
    "none",
  ];
  const world = { gh: "signed-in" as const, vendors: true };
  const chosen = [
    { name: "GitHub", url: "https://www.githubstatus.com", attention: true, criticality: "critical" },
    { name: "Claude", url: "https://status.claude.com", attention: true, criticality: "high" },
    { name: "Vercel", url: "https://www.vercel-status.com", attention: true, criticality: "critical" },
    { name: "Cloudflare", url: "https://www.cloudflarestatus.com", attention: true, criticality: "critical" },
  ];

  it("ticks the status page of every service already chosen, and saves them", () => {
    const w = frameWorld(answers, "\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Collector reads each service's public status page and warns you when it shows an incident:",
    );
    expect(w.stdout).toContain("  1. [x] GitHub (https://www.githubstatus.com)");
    expect(w.stdout).toContain("  2. [x] Claude (https://status.claude.com)");
    expect(w.stdout).toContain("  3. [x] Vercel (https://www.vercel-status.com)");
    expect(w.stdout).toContain("  4. [x] Cloudflare (https://www.cloudflarestatus.com)");
    expect(w.stdout).toContain("Watch your services' status pages: 4 pages");
    expect(w.cfg().vendors).toEqual(chosen);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("warns on an incident at every page it ticks", () => {
    const w = frameWorld(answers, "\n", undefined, world);
    const cfg = w.cfg();
    const rows = (cfg.vendors || []).map((page: { name: string; url: string }) => ({
      name: page.name,
      url: page.url,
      state: "major",
      incidents: [{ name: "API errors", impact: "major", url: page.url }],
    }));
    const found = warnings({
      machines: [],
      github: {},
      cfg,
      services: [],
      domains: [],
      ticketsError: null,
      vendors: rows,
      x: null,
      ai: [],
    } as never);
    expect(found.map((row) => row.text).filter((text) => text.includes(" incident: "))).toEqual([
      "GitHub incident: API errors (major)",
      "Claude incident: API errors (major)",
      "Vercel incident: API errors (major)",
      "Cloudflare incident: API errors (major)",
    ]);
  });

  it("unticks a page by its number, and the summary counts the rest", () => {
    const w = frameWorld(answers, "4\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.cfg().vendors.map((page: { name: string }) => page.name)).toEqual(["GitHub", "Claude", "Vercel"]);
    expect(w.stdout).toContain("Watch your services' status pages: GitHub, Claude and Vercel");
  });

  it("answers with no prompt from --vendors, and writes only the pages it names", () => {
    const w = frameWorld([...answers, "--vendors", "github,cloudflare"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector reads each service's public status page");
    expect(w.cfg().vendors).toEqual([chosen[0], chosen[3]]);
  });

  it("with --vendors none: watches no status page, and the summary says no", () => {
    const w = frameWorld([...answers, "--vendors", "none"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).toBe(0);
    expect(w.cfg().vendors).toBeUndefined();
    expect(w.stdout).toContain("[ ] Watch your services' status pages: no");
  });

  it("keeps a status page the user wrote by hand, with its own feed and criticality", () => {
    const stripe = {
      name: "Stripe",
      url: "https://www.stripe-status.com",
      feed: "https://www.stripe-status.com/current",
      criticality: "high",
    };
    const existing = `${JSON.stringify({ vendors: [stripe] })}\n`;
    const w = frameWorld(answers, "\n", existing, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  5. [x] Stripe (https://www.stripe-status.com)");
    expect(w.cfg().vendors).toEqual([{ ...stripe }, ...chosen]);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("ticks the X API page through --services x, its name whole with its space", () => {
    const withX = answers.map((answer) => (answer === "vercel,cloudflare" ? "x" : answer));
    const w = frameWorld(withX, "\n", undefined, { ...world, env: "X_BEARER_TOKEN=test-x-token\n" });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  3. [x] X API (https://docs.x.com/status)");
    expect(w.stdout).toContain("Watch your services' status pages: GitHub, Claude and X API");
    expect(w.cfg().vendors).toEqual([
      chosen[0],
      chosen[1],
      {
        name: "X API",
        url: "https://docs.x.com/status",
        feed: "https://developer.x.com/api/status",
        attention: true,
        criticality: "medium",
      },
    ]);
  });

  it("keeps a hand-written page whose name holds a space, and adds no other entry", () => {
    const google = { name: "Google Cloud", url: "https://status.cloud.google.com", criticality: "high" };
    const existing = `${JSON.stringify({ vendors: [google] })}\n`;
    const w = frameWorld(answers, "\n", existing, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  5. [x] Google Cloud (https://status.cloud.google.com)");
    expect(w.cfg().vendors).toEqual([{ ...google }, ...chosen]);
  });

  it("offers each page once on a second install, when config.json already holds it", () => {
    const existing = `${JSON.stringify({ vendors: chosen })}\n`;
    const w = frameWorld(answers, "\n", existing, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  4. [x] Cloudflare (https://www.cloudflarestatus.com)");
    expect(w.stdout).not.toContain("  5. [x]");
    expect(w.cfg().vendors).toEqual(chosen);
  });

  it("asks about no status page when no answer chose a service and config.json holds none", () => {
    const noService = answers.map((answer) =>
      answer === "anthropic,nous" ? "none" : answer === "vercel,cloudflare" ? "none" : answer === "yes" ? "no" : answer,
    );
    const w = frameWorld(noService, "", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector reads each service's public status page");
    expect(w.cfg().vendors).toBeUndefined();
  });

  it("refuses a --vendors value Collector does not offer, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--vendors", "stripe"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--vendors names a status page Collector does not offer: stripe");
    expect(w.cfg()).toBeNull();
  });
});
