import { describe, expect, it, vi } from "vitest";
import { badConfigValues } from "@/lib/server/config";
import { frameWorld, read } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks about the other paid services (collector#17)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const inEnv = { env: "X_BEARER_TOKEN=test-x-token\nJOG_TOKEN=test-jog-token\n" };

  it("lists the six services, ticks the ones whose key is in .env, and asks for no key it already has", () => {
    const w = frameWorld(answers, "\n", undefined, { ...inEnv, services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Show other services you pay for? Collector reads each one from a key in .env, and warns you as it does today:",
    );
    expect(w.stdout).toContain("  1. [x] X API: Collector reads the X API's credit balance");
    expect(w.stdout).toContain("  2. [ ] Vercel: Collector reads your Vercel domains' auto-renew with VERCEL_TOKEN");
    expect(w.stdout).toContain("  3. [ ] Cloudflare: Collector reads your Cloudflare domains' auto-renew");
    expect(w.stdout).toContain("  4. [x] Jog: Collector reads this month's Jog runner minutes with JOG_TOKEN");
    expect(w.stdout).toContain(
      "  5. [ ] YouTube: Collector charts your channel's views and subscribers with the Google token on the machine that holds it",
    );
    expect(w.stdout).toContain("  6. [ ] Analytics: Collector reads your sites' visitors and pageviews");
    expect(w.stdout).not.toContain("Paste the X API app's bearer token");
    expect(w.stdout).toContain("Show other services you pay for: X API, Jog");
  });

  it("writes a typed key to .env, never to config.json, and the summary names the service", () => {
    const w = frameWorld(answers, "1\ntest-x-bearer\n", undefined, { services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Paste the X API app's bearer token");
    expect(w.env()).toContain("X_BEARER_TOKEN=test-x-bearer");
    expect(w.raw()).not.toContain("test-x-bearer");
    expect(w.stdout).toContain("[x] Show other services you pay for: X API");
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("takes Enter at a key prompt as a skip, writes nothing, and says what stays empty", () => {
    const w = frameWorld(answers, "3\n\n", undefined, { services: true });
    expect(w.code).toBe(0);
    expect(w.env()).not.toContain("CLOUDFLARE_REGISTRAR_TOKEN=");
    expect(w.stdout).toContain("[x] Show other services you pay for: Cloudflare");
    expect(w.stdout).toContain("Collector shows nothing for Cloudflare until CLOUDFLARE_REGISTRAR_TOKEN is in ");
  });

  it("answers with no prompt from --services, and takes no key from a flag", () => {
    const w = frameWorld([...answers, "--services", "x,vercel"], "", undefined, inEnv);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Show other services you pay for? Collector reads each one");
    expect(w.stdout).not.toContain("Paste a Vercel access token");
    expect(w.stdout).toContain("[x] Show other services you pay for: X API, Vercel");
    expect(w.stdout).toContain("Collector shows nothing for Vercel until VERCEL_TOKEN is in ");
  });

  it("with --services none: ticks none, saves nothing, and the summary says no", () => {
    const w = frameWorld([...answers, "--services", "none"], "", undefined, inEnv);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("[ ] Show other services you pay for: no");
    expect(w.cfg().youtube).toBeUndefined();
    expect(w.env()).not.toContain("VERCEL_TOKEN=");
  });

  it("asks for a YouTube channel ID and saves it in config.json, with no key", () => {
    const channel = "UC1234567890abcdefghijkl";
    const w = frameWorld(answers, "5\nnot-a-channel\nUC1234567890abcdefghijkl\n", undefined, { services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("a YouTube channel ID is 24 characters and starts with UC");
    expect(w.cfg().youtube).toEqual({ machine: "this machine", channel });
    expect(w.env()).not.toContain(channel);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("keeps the machine an existing YouTube answer already names", () => {
    const existing = `${JSON.stringify({
      machines: [{ name: "this machine" }, { name: "vps", ssh: "vps" }],
      youtube: { machine: "vps", channel: "UCaaaaaaaaaaaaaaaaaaaaaa" },
    })}\n`;
    const w = frameWorld(answers, "\n", existing, { services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  5. [x] YouTube:");
    expect(w.stdout).not.toContain("Your YouTube channel's ID");
    expect(w.cfg().youtube).toEqual({ machine: "vps", channel: "UCaaaaaaaaaaaaaaaaaaaaaa" });
  });

  it("refuses a --services value it does not know, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--services", "stripe"], "", undefined, {});
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--services names a service Collector cannot read: stripe");
    expect(w.cfg()).toBeNull();
  });
});
