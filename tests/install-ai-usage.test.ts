import { describe, expect, it, vi } from "vitest";
import { readableProviders } from "@/lib/server/ai";
import { badConfigValues } from "@/lib/server/config";
import { frameWorld, read } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks about the AI providers it can read (collector#16)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const claudeAndMinimax = { ai: { found: ["anthropic", "minimax"] } };
  const everyProvider = { ai: { found: ["anthropic", "nous", "minimax", "kimi-coding", "xai-oauth"] } };

  it("lists every provider Collector can read, ticks the ones it found, and saves the ticked ones", () => {
    const w = frameWorld(answers, "\n", undefined, claudeAndMinimax);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Show usage from your AI providers? Collector reads these, and warns you before a limit:",
    );
    expect(w.stdout).toContain(
      "  1. [x] Claude subscription: Collector reads the Claude Code login in the macOS Keychain",
    );
    expect(w.stdout).toContain(
      "  2. [ ] Nous: Collector reads the Nous portal credits with the Hermes login in ~/.hermes",
    );
    expect(w.stdout).toContain(
      "  3. [x] MiniMax: Collector reads the MiniMax coding plan with MINIMAX_API_KEY in ~/.hermes/.env",
    );
    expect(w.stdout).toContain("  4. [ ] Kimi: Collector reads the Kimi coding plan with KIMI_API_KEY");
    expect(w.stdout).toContain("  5. [ ] Grok: Collector reads the Grok login in ~/.hermes/auth.json");
    expect(w.stdout).toContain("Type the numbers to change, or press Enter for the ticked ones:");
    expect(w.cfg().aiProviders).toEqual(["anthropic", "minimax"]);
    expect(w.stdout).toContain("9. [x] Show usage from your AI providers: Claude subscription, MiniMax");
  });

  it("answers with no prompt from --ai-usage, and saves the providers it names", () => {
    const w = frameWorld([...answers, "--ai-usage", "nous,kimi-coding"], "", undefined, claudeAndMinimax);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Show usage from your AI providers?");
    expect(w.cfg().aiProviders).toEqual(["nous", "kimi-coding"]);
  });

  it("with --ai-usage none: shows none, and the summary says no", () => {
    const w = frameWorld([...answers, "--ai-usage", "none"], "", undefined, everyProvider);
    expect(w.code).toBe(0);
    expect(w.cfg().aiProviders).toBeUndefined();
    expect(w.stdout).toContain("[ ] Show usage from your AI providers: no");
  });

  it("in a terminal, asks where the cards live with a vertical menu: the down arrow and Enter pick GitHub issues", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "yes"], "\x1b[B\r", undefined, {
      gh: "signed-in",
      login: "octo-user",
      tty: true,
      menu: true,
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Where do your cards live?");
    expect(w.stdout).not.toContain("Cards live in 1)");
    expect(w.cfg().cards).toBe("github");
  });

  it("in a terminal, shows the providers as a vertical menu: Space takes a tick off, Enter confirms", () => {
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"],
      " \r",
      undefined,
      { ...claudeAndMinimax, tty: true, menu: true },
    );
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Space to tick");
    expect(w.stdout).not.toContain("Type the numbers to change");
    expect(w.cfg().aiProviders).toEqual(["minimax"]);
  });

  it("a typed number toggles a provider off, and the summary follows", () => {
    const w = frameWorld(answers, "1\n", undefined, claudeAndMinimax);
    expect(w.code).toBe(0);
    expect(w.cfg().aiProviders).toEqual(["minimax"]);
    expect(w.stdout).toContain("9. [x] Show usage from your AI providers: MiniMax");
  });

  it("keeps a provider Collector cannot read, and replaces the ones it offers", () => {
    const existing = `${JSON.stringify({ aiProviders: ["openai", "minimax"] })}\n`;
    const w = frameWorld(answers, "\n", existing, everyProvider);
    expect(w.code).toBe(0);
    expect(w.cfg().aiProviders).toEqual(["openai", "minimax"]);
  });

  it("offers exactly the providers Collector has a reader for", () => {
    const w = frameWorld(answers, "\n", undefined, everyProvider);
    expect(w.code).toBe(0);
    expect([...(w.cfg().aiProviders ?? [])].sort()).toEqual([...readableProviders()].sort());
  });

  it("saves a config Collector keeps", () => {
    const w = frameWorld(answers, "\n", undefined, everyProvider);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("refuses a provider Collector cannot read, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--ai-usage", "openai"], "", undefined, everyProvider);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--ai-usage names a provider Collector cannot read: openai");
    expect(w.cfg()).toBeNull();
  });

  it("on a machine with no provider at all: asks, ticks none, and saves no key", () => {
    const w = frameWorld(answers, "\n", undefined, { ai: { found: [] } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  1. [ ] Claude subscription:");
    expect(w.cfg().aiProviders).toBeUndefined();
    expect(w.stdout).toContain("[ ] Show usage from your AI providers: no");
  });
});
