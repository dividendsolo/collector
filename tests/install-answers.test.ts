import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { badConfigValues } from "@/lib/server/config";
import { parseEnv } from "@/lib/server/env";
import { warnings } from "@/lib/server/warnings";
import { firstFreePort, frameWorld, read } from "./install-helpers";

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
    expect(w.cfg().vendors).toEqual([...chosen, { ...stripe, attention: true }]);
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
    expect(w.cfg().vendors).toEqual([...chosen, { ...google, attention: true }]);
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

describe("install.sh asks about the money each product takes in (collector#21)", () => {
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
    "none",
    "--machines",
    "none",
    "--services",
    "none",
    "--sites",
    "example.com",
    "--projects",
    "octo-user/example,octo-user/library",
  ];
  const world = { gh: "signed-in" as const, payments: true };
  const money = {
    "octo-user/example": [{ provider: "stripe", key: "EXAMPLE_STRIPE_KEY" }],
    "octo-user/library": [{ provider: "polar", key: "LIBRARY_POLAR_TOKEN" }],
  };

  it("asks whether a product takes payments, asks Stripe or Polar per product, and saves each key in .env", () => {
    const w = frameWorld(answers, "\nstripe\nrk_live_example\npolar\npolar_live_token\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Collector reads each product's monthly recurring revenue, subscribers and total revenue from its payment provider, and shows them on the Projects page.",
    );
    expect(w.stdout).toContain("Do any of your products take payments? [Y/n]");
    expect(w.stdout).toContain("Which provider does octo-user/example take payments with (stripe, polar, or none)?");
    expect(w.stdout).toContain("as EXAMPLE_STRIPE_KEY");
    expect(w.stdout).toContain("Which provider does octo-user/library take payments with (stripe, polar, or none)?");
    expect(w.stdout).toContain("as LIBRARY_POLAR_TOKEN");
    expect(w.cfg().billing).toEqual(money);
    expect(w.env()).toContain("EXAMPLE_STRIPE_KEY=rk_live_example");
    expect(w.env()).toContain("LIBRARY_POLAR_TOKEN=polar_live_token");
    expect(w.stdout).toContain("Read your products' money: octo-user/example (Stripe) and octo-user/library (Polar)");
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("writes the key to a .env only this account can read", () => {
    const w = frameWorld(answers, "\nstripe\nrk_live_example\nnone\n", undefined, world);
    expect(w.code).toBe(0);
    expect(fs.statSync(w.envPath).mode & 0o777).toBe(0o600);
  });

  it("leaves each product's key in .env under the name its billing entry gives, for the Projects page to read", () => {
    const w = frameWorld(answers, "\nstripe\nrk_live_example\npolar\npolar_live_token\n", undefined, world);
    const env = parseEnv(w.env());
    const entries = Object.entries(w.cfg().billing) as [string, { provider: string; key: string }[]][];
    expect(entries).toHaveLength(2);
    for (const [repo, accounts] of entries) {
      expect(repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(accounts).toHaveLength(1);
      expect(["stripe", "polar"]).toContain(accounts[0].provider);
      expect(env[accounts[0].key]).toBeTruthy();
    }
  });

  it("takes a product out of the question, and the summary counts only the product that answered", () => {
    const w = frameWorld(answers, "\nstripe\nrk_live_example\nnone\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toEqual({ "octo-user/example": [{ provider: "stripe", key: "EXAMPLE_STRIPE_KEY" }] });
    expect(w.stdout).toContain("Read your products' money: octo-user/example (Stripe)");
  });

  it("with a no to the question: writes no billing entry, and names what stays empty", () => {
    const w = frameWorld(answers, "n\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Which provider does");
    expect(w.cfg().billing).toBeUndefined();
    expect(w.stdout).toContain("[ ] Read your products' money: no");
  });

  it("answers with no prompt from --payments, reads each key already in .env, and names the one that is missing", () => {
    const w = frameWorld(
      [...answers, "--payments", "octo-user/example:stripe,octo-user/library:polar"],
      "",
      undefined,
      {
        gh: "signed-in" as const,
        env: "EXAMPLE_STRIPE_KEY=rk_live_example\n",
      },
    );
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Do any of your products take payments?");
    expect(w.stdout).not.toContain("Which provider does");
    expect(w.cfg().billing).toEqual(money);
    expect(w.stdout).toContain("Collector shows no money for octo-user/library until LIBRARY_POLAR_TOKEN is in");
    expect(w.stdout).not.toContain("Collector shows no money for octo-user/example");
  });

  it("with --payments none: writes no billing entry, and the summary says no", () => {
    const w = frameWorld([...answers, "--payments", "none"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toBeUndefined();
    expect(w.stdout).toContain("[ ] Read your products' money: no");
  });

  it("keeps a billing entry for a product the install did not offer, with its own key name", () => {
    const existing = `${JSON.stringify({
      billing: { "octo-user/old": [{ provider: "stripe", key: "OLD_STRIPE_KEY" }] },
    })}\n`;
    const w = frameWorld(
      [...answers, "--projects", "octo-user/example", "--payments", "octo-user/example:stripe"],
      "",
      existing,
      { gh: "signed-in" as const },
    );
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toEqual({
      "octo-user/old": [{ provider: "stripe", key: "OLD_STRIPE_KEY" }],
      "octo-user/example": [{ provider: "stripe", key: "EXAMPLE_STRIPE_KEY" }],
    });
  });

  it("keeps the provider already in config.json when the answer is Enter, and asks for no second key", () => {
    const existing = `${JSON.stringify({
      projects: { "octo-user/example": {}, "octo-user/library": {} },
      billing: { "octo-user/example": [{ provider: "polar", key: "EXAMPLE_POLAR_TOKEN" }] },
    })}\n`;
    const w = frameWorld(answers, "\n\n\n", existing, {
      gh: "signed-in" as const,
      payments: true,
      env: "EXAMPLE_POLAR_TOKEN=polar_live_token\n",
    });
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toEqual({ "octo-user/example": [{ provider: "polar", key: "EXAMPLE_POLAR_TOKEN" }] });
    expect(w.stdout).toContain("Press Enter to keep Polar");
  });

  it("with a no to the question: takes out the billing an earlier install saved, and the summary says no", () => {
    const existing = `${JSON.stringify({
      projects: { "octo-user/example": {}, "octo-user/library": {} },
      billing: { "octo-user/example": [{ provider: "stripe", key: "EXAMPLE_STRIPE_KEY" }] },
    })}\n`;
    const w = frameWorld(answers, "n\n", existing, world);
    expect(w.code).toBe(0);
    expect(w.cfg().billing).toBeUndefined();
    expect(w.stdout).toContain("[ ] Read your products' money: no");
    expect(w.stdout).not.toContain("[x] Read your products' money");
  });

  it("keeps every account of a product with two on Enter, and the summary names both providers", () => {
    const twoAccounts = [
      { provider: "stripe", key: "EXAMPLE_STRIPE_KEY" },
      { provider: "polar", key: "EXAMPLE_POLAR_TOKEN" },
    ];
    const existing = `${JSON.stringify({
      projects: { "octo-user/example": {}, "octo-user/library": {} },
      billing: { "octo-user/example": twoAccounts },
    })}\n`;
    const w = frameWorld(answers, "\n\n\n", existing, {
      ...world,
      env: "EXAMPLE_STRIPE_KEY=rk_live_example\nEXAMPLE_POLAR_TOKEN=polar_live_token\n",
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Press Enter to keep Stripe and Polar");
    expect(w.stdout).not.toContain("Paste ");
    expect(w.cfg().billing).toEqual({ "octo-user/example": twoAccounts });
    expect(w.stdout).toContain("Read your products' money: octo-user/example (Stripe and Polar)");
  });

  it("refuses a --payments value with no provider, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--payments", "octo-user/example"], "", undefined, { gh: "signed-in" as const });
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("--payments");
    expect(w.cfg()).toBeNull();
  });

  it("refuses a --payments product Collector does not track, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--payments", "octo-user/other:stripe"], "", undefined, {
      gh: "signed-in" as const,
    });
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("--payments names a product Collector does not track: octo-user/other");
    expect(w.cfg()).toBeNull();
  });

  it("asks nothing when the install tracks no product", () => {
    const noProject = [...answers.slice(0, -2), "--projects", "none"];
    const w = frameWorld(noProject, "", undefined, { gh: "signed-in" as const, payments: true });
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Do any of your products take payments?");
    expect(w.cfg().billing).toBeUndefined();
  });
});

describe("install.sh asks for the user's first name (collector#22)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const prompt = "Collector shows your name in the Inbox and on every card it moves. Your first name?";

  it("asks for the first name and saves it where the Inbox, the card moves and collect.py read it", () => {
    const w = frameWorld(answers, "ada\n", undefined, { name: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(prompt);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("ada");
    expect(w.stdout).toContain("Your name: ada");
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("takes the Mac account's first name on Enter", () => {
    const w = frameWorld(answers, "\n", undefined, { account: "Ada Lovelace", name: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(`${prompt} [Ada]`);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("Ada");
    expect(w.stdout).toContain("Your name: Ada");
  });

  it("keeps the name an earlier install saved when the answer is Enter", () => {
    const w = frameWorld(answers, "\n", undefined, { env: "COLLECTOR_OWNER=grace\n", name: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(`${prompt} [grace]`);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("grace");
  });

  it("answers with no prompt from --name", () => {
    const w = frameWorld([...answers, "--name", "Ada"], "");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain(prompt);
    expect(parseEnv(w.env()).COLLECTOR_OWNER).toBe("Ada");
  });

  it("refuses a name that is not one word, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--name", "Ada Lovelace"], "");
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("--name needs a first name");
    expect(w.cfg()).toBeNull();
  });
});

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
      store: { url: `http://127.0.0.1:${storePort}`, key: "CARD_STORE_KEY" },
    };
    expect(w.cfg()).toEqual(expected);
    expect(w.raw()).toBe(`${JSON.stringify(expected, null, 2)}\n`);
  });
});
