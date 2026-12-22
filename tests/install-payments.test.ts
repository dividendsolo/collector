import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { badConfigValues } from "@/lib/server/config";
import { parseEnv } from "@/lib/server/env";
import { frameWorld, read } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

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
