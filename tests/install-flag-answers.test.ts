import { describe, expect, it, vi } from "vitest";
import { firstFreePort, frameWorld } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh writes the same config.json as main for the flag answers (collector#29)", () => {
  it("with --sites, --projects, --vendors and --payments: writes the file main writes for the same answers", () => {
    const storePort = firstFreePort();
    const w = frameWorld(
      [
        "--container",
        "no",
        "--start-at-login",
        "no",
        "--github",
        "yes",
        "--cards",
        "local",
        "--ai-usage",
        "none",
        "--machines",
        "none",
        "--services",
        "vercel,cloudflare",
        "--sites",
        "example.com,https://docs.example.org",
        "--projects",
        "octo-user/example,octo-user/library",
        "--vendors",
        "github,cloudflare",
        "--payments",
        "octo-user/example:stripe,octo-user/library:polar",
        "--name",
        "ada",
      ],
      "",
      undefined,
      { gh: "signed-in" as const },
    );
    expect(w.code).toBe(0);
    const expected = {
      container: "no",
      start_at_login: "no",
      github: "yes",
      store: { url: `http://127.0.0.1:${storePort}`, key: "CARD_STORE_KEY" },
      cards: "local",
      services: [
        { name: "example.com", url: "https://example.com" },
        { name: "docs.example.org", url: "https://docs.example.org" },
      ],
      projects: { "octo-user/example": {}, "octo-user/library": {} },
      vendors: [
        { name: "GitHub", url: "https://www.githubstatus.com", attention: true, criticality: "critical" },
        { name: "Cloudflare", url: "https://www.cloudflarestatus.com", attention: true, criticality: "critical" },
      ],
      billing: {
        "octo-user/example": [{ provider: "stripe", key: "EXAMPLE_STRIPE_KEY" }],
        "octo-user/library": [{ provider: "polar", key: "LIBRARY_POLAR_TOKEN" }],
      },
    };
    expect(w.cfg()).toEqual(expected);
    expect(w.raw()).toBe(`${JSON.stringify(expected, null, 2)}\n`);
  });
});
