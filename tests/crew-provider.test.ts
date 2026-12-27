import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { type CrewMachine, crewRows, type ModelFallback, type ModelSwitch, type WorkingCrewRow } from "@/lib/crew";
import { providerMark } from "@/lib/provider-mark";
import { PAGE_CSS } from "./page-css";

const PINNED_MODEL = "deepseek/deepseek-v4.1-flash-1214";
const live: { machines: object[]; crewModel?: string } = { machines: [], crewModel: PINNED_MODEL };
vi.mock("@/components/data", () => ({
  useLive: () => ({ state: { at: 0, machines: live.machines, crew_model: live.crewModel } }),
}));
vi.mock("@/components/kinds-context", () => ({ useKinds: () => ({}) }));

const NOW = Date.parse("2026-12-09T14:00:00Z");
const building = (extra: object) => ({
  name: "buildbox",
  jobs: [],
  crew: {
    paused: false,
    slots: [
      {
        slot: "build-1",
        role: "build",
        state: "held",
        repo: "darndest",
        card: 77,
        step: "building",
        seconds: 90,
        ...extra,
      },
    ],
  },
});

describe("the mark a run wears, read from the model first and its provider after that (collector-private#670)", () => {
  it.each([
    ["claude-opus-5-5", "anthropic", "anthropic"],
    ["claude-opus-5-5", "Claude subscription", "anthropic"],
    ["claude-opus-5-5", null, "anthropic"],
    ["sonnet", "claude-subscription-directsdk-experimental", "anthropic"],
    ["deepseek/deepseek-v4.1-flash", "nous", "deepseek"],
    ["deepseek/deepseek-v4.1-flash", "openrouter", "deepseek"],
    ["google/gemini-2.5-flash", "openrouter", "gemini"],
    ["deepseek/deepseek-v4.1-flash", null, "deepseek"],
    ["MiniMax-M3", "minimax", "minimax"],
    ["kimi-k3", "kimi-coding", "kimi"],
    ["grok-4.5", "xai-oauth", "xai"],
  ])("%s through %s is %s", (model, provider, mark) => {
    expect(providerMark(model, provider)?.id).toBe(mark);
  });

  it("names no provider it does not know", () => {
    expect(providerMark("some-new-model", "someone")).toBeNull();
  });
});

describe("the crew mark names the model, not the provider that serves it (collector-private#670)", () => {
  const PINNED = "deepseek/deepseek-v4.1-flash-1214";

  it("keeps one mark for one model whether or not the provider field has arrived", () => {
    const mark = (provider: string | null) => providerMark(PINNED, provider)?.id;
    expect(mark("nous")).toBe("deepseek");
    expect(mark("nous")).toBe(mark(null));
  });

  it("names the model's own maker through a provider that serves it", () => {
    expect(providerMark("google/gemini-2.5-flash", "openrouter")?.id).toBe("gemini");
  });

  it("keeps the provider's mark when the model names no mark we hold", () => {
    expect(providerMark("some-new-model", "minimax")?.id).toBe("minimax");
    expect(providerMark(null, "anthropic")?.id).toBe("anthropic");
  });

  it("draws the same DeepSeek mark on its crew row whether or not its provider has arrived", async () => {
    const { CrewPanel } = await import("@/components/crew");
    const panel = (extra: object) => {
      live.machines = [building({ model: PINNED, ...extra })];
      return renderToStaticMarkup(createElement(CrewPanel));
    };
    const withProvider = panel({ provider: "nous" });
    const withoutProvider = panel({});
    expect(withProvider).toContain('data-tip-title="DeepSeek"');
    expect(withoutProvider).toContain('data-tip-title="DeepSeek"');
    expect(withProvider).toContain('fill="#4D6BFE"');
    expect(withoutProvider).toContain('fill="#4D6BFE"');
  });
});

describe("the builder's own tooltip says why it runs on a model other than DeepSeek (collector#597)", () => {
  const positionFacts = (html: string): [string, string][] => {
    const cell = html.slice(html.indexOf('class="crew-agent"'));
    const attr = cell.slice(0, cell.indexOf(">")).match(/data-tip-facts="([^"]*)"/)?.[1];
    const decoded = (attr ?? "")
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
      .replace(/&amp;/g, "&");
    return decoded ? JSON.parse(decoded) : [];
  };

  it("names the profile's own default, the profile and the model", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [
      building({
        model: "claude-opus-5-5",
        provider: "anthropic",
        profile: "agent-stack-builder",
        modelReason: "profile default",
      }),
    ];
    const facts = positionFacts(renderToStaticMarkup(createElement(CrewPanel)));
    expect(facts).toContainEqual([
      "Why this model",
      "agent-stack-builder's profile runs on claude-opus-5-5 by default",
    ]);
  });

  it("carries a reason the foreman gave to that same tooltip", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [{ ...building({ model: "claude-opus-5-5", provider: "anthropic", modelReason: "kickback" }) }];
    const facts = positionFacts(renderToStaticMarkup(createElement(CrewPanel)));
    expect(facts).toContainEqual(["Why this model", "a reviewer sent the PR back, so a second try runs on Opus"]);
  });

  it("says nothing about the model when the build runs on the crew's own DeepSeek", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [
      building({
        model: PINNED_MODEL,
        provider: "nous",
        profile: "situation-builder",
        modelReason: "profile default",
      }),
    ];
    const facts = positionFacts(renderToStaticMarkup(createElement(CrewPanel)));
    expect(facts.map(([name]) => name)).toEqual(["Model", "Provider", "Profile"]);
  });

  it("says the step file gives no reason when another model has none", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [building({ model: "claude-opus-5-5", provider: "anthropic", profile: "agent-stack-builder" })];
    const facts = positionFacts(renderToStaticMarkup(createElement(CrewPanel)));
    expect(facts).toContainEqual([
      "Why this model",
      `the step file gives no reason; this run is not on ${PINNED_MODEL}, the crew's default`,
    ]);
  });
});

describe("the crew default model comes from config, not the source (collector-private#659)", () => {
  it("says nothing when the run is on the configured crew_model", async () => {
    const { modelWhy } = await import("@/lib/crew");
    expect(modelWhy({ model: PINNED_MODEL, crewModel: PINNED_MODEL })).toBeUndefined();
  });

  it("says nothing for a profile default when no crew_model is set", async () => {
    const { modelWhy } = await import("@/lib/crew");
    expect(
      modelWhy({ model: "claude-opus-5-5", profile: "agent-stack-builder", modelReason: "profile default" }),
    ).toBeUndefined();
  });

  it("names no hard-coded model when no crew_model is set and the run has no reason", async () => {
    const { modelWhy } = await import("@/lib/crew");
    const why = modelWhy({ model: "claude-opus-5-5", profile: "agent-stack-builder" });
    expect(why).toBe("the step file gives no reason; this run is not on the crew's default model");
    expect(why).not.toContain("deepseek");
  });
});

describe("Crew pulses the model's mark where the live dot was (the owner, 2026-12-23)", () => {
  it("carries the slot's model and provider onto its row", () => {
    const [row] = crewRows(
      [building({ model: "claude-opus-5-5", provider: "anthropic" })] as unknown as CrewMachine[],
      NOW,
    ) as WorkingCrewRow[];
    expect(row.model).toBe("claude-opus-5-5");
    expect(row.provider).toBe("anthropic");
  });

  it("draws the mark once, in Doing now before the step, in place of the dot, with the model and the provider in its hover", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [building({ model: "claude-opus-5-5", provider: "anthropic" })];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html.match(/class="provider-mark/g)).toHaveLength(1);
    expect(html).toMatch(
      /<span class="crew-lead"><span class="provider-mark crew-model" style="animation-delay:-\d+ms"/,
    );
    expect(html.indexOf("crew-model")).toBeLessThan(html.indexOf('class="crew-step"'));
    expect(html).not.toContain('class="crew-live"');
    expect(html).toContain('fill="#D97757"');
    expect(html).toContain('data-tip-title="Anthropic"');
    expect(html).toMatch(/data-tip-facts="[^"]*Model[^"]*claude-opus-5-5[^"]*Provider[^"]*anthropic/);
  });

  it("names why the build runs on a model other than the default in the hover", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [building({ model: "claude-opus-5-5", provider: "anthropic", modelReason: "kickback" })];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toMatch(/data-tip-facts="[^"]*Why this model[^"]*a reviewer sent the PR back/);
  });

  it.each([
    ["opus-build label", "triage marked the card hard (opus-build label)"],
    ["slow build before", "an earlier build of this card took over an hour (slow-build label)"],
    ["kickback", "a reviewer sent the PR back, so a second try runs on Opus"],
    ["something new", "something new"],
  ])("words the reason %s as %s", async (reason, words) => {
    const { modelReasonWords } = await import("@/lib/crew");
    expect(modelReasonWords(reason)).toBe(words);
  });

  it("draws a gradient mark with its own gradient ids, so two rows never share one", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [building({ model: "MiniMax-M3", provider: "minimax" })];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    const id = html.match(/<linearGradient id="(pm-minimax-0[^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(id).not.toBe("pm-minimax-0");
    expect(html).toContain(`fill="url(#${id})"`);
  });

  it("keeps the dot on a working row whose model is not known", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [building({})];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain('class="crew-live"');
    expect(html).not.toContain("provider-mark");
  });

  it("grows and shrinks the mark slowly, and holds it still for a reader who asked for less motion", () => {
    expect(PAGE_CSS).toMatch(/\.crew-model \{[^}]*animation: crew-model var\(--duration-live\) ease-in-out infinite;/);
    expect(PAGE_CSS).toMatch(/@keyframes crew-model \{[^@]*scale\(0\.8\)[^@]*50% \{\s*transform: scale\(1\.15\)/);
    expect(PAGE_CSS).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\.crew-live \{[^}]*\}\s*\.crew-model \{\s*animation: none;/,
    );
  });

  it("draws no mark on a free slot", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [
      {
        name: "buildbox",
        jobs: [],
        crew: { paused: false, slots: [{ slot: "build-1", role: "build", state: "free" }] },
      },
    ];
    expect(renderToStaticMarkup(createElement(CrewPanel))).not.toContain("provider-mark");
  });
});

describe("the crew tooltip names why a run fell back, from the run's own log (collector-private#604)", () => {
  const AT = Math.floor(Date.parse("2026-12-13T09:14:01") / 1000);
  const LOG = "/home/user/.hermes/foreman/build-collector-private-604-20261213-091401.log";
  const fallback = (steps: ModelSwitch[], log: string | null = LOG): ModelFallback => ({
    default: "deepseek/deepseek-v4.1-flash",
    log,
    steps,
  });
  const step = (from: string, to: string, cause: string, extra: Partial<ModelSwitch> = {}): ModelSwitch => ({
    from,
    to,
    cause,
    ...extra,
  });

  it("names each switch of the chain, with the minute the run started", async () => {
    const { modelWhy } = await import("@/lib/crew");
    const { clockTime } = await import("@/lib/clock");
    const why = modelWhy({
      model: "claude-opus-5-5",
      modelFallback: fallback([
        step("deepseek/deepseek-v4.1-flash", "kimi-k3", "login", { at: AT }),
        step("kimi-k3", "claude-opus-5-5", "weekly"),
      ]),
    });
    expect(why).toBe(
      `the default model (deepseek/deepseek-v4.1-flash) refused the login at ${clockTime(AT * 1000)}, then kimi-k3 hit its weekly usage limit`,
    );
  });

  it.each([
    ["login", "refused the login"],
    ["weekly", "hit its weekly usage limit"],
    ["daily", "hit its 5-hour usage limit"],
    ["limit", "hit its usage limit"],
    ["rate", "was rate limited"],
    ["credits", "ran out of credits"],
  ])("words %s as %s", async (cause: string, words: string) => {
    const { modelWhy } = await import("@/lib/crew");
    expect(
      modelWhy({ model: "kimi-k3", modelFallback: fallback([step("deepseek/deepseek-v4.1-flash", "kimi-k3", cause)]) }),
    ).toBe(`the default model (deepseek/deepseek-v4.1-flash) ${words}`);
  });

  it("keeps the provider's own error line in words", async () => {
    const { modelWhy } = await import("@/lib/crew");
    expect(
      modelWhy({
        model: "kimi-k3",
        modelFallback: fallback([
          step("deepseek/deepseek-v4.1-flash", "kimi-k3", "error", { detail: "HTTP 500: the gateway fell over" }),
        ]),
      }),
    ).toBe('the default model (deepseek/deepseek-v4.1-flash) failed with "HTTP 500: the gateway fell over"');
  });

  it("says loudly that the switch is unexplained, and names the log it read", async () => {
    const { modelWhy } = await import("@/lib/crew");
    expect(modelWhy({ model: "claude-opus-5-5", modelFallback: fallback([]) })).toBe(
      `UNEXPLAINED: this run should be on deepseek/deepseek-v4.1-flash, and nothing recorded why it is not (${LOG})`,
    );
  });

  it("says the switch is unexplained when the machine kept no log", async () => {
    const { modelWhy } = await import("@/lib/crew");
    expect(modelWhy({ model: "claude-opus-5-5", modelFallback: fallback([], null) })).toBe(
      "UNEXPLAINED: this run should be on deepseek/deepseek-v4.1-flash, and nothing recorded why it is not",
    );
  });

  it("draws the chain in the Agent cell's hover, with no vague 'failed or ran out'", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [
      building({
        model: "claude-opus-5-5",
        provider: "anthropic",
        modelFallback: fallback([
          step("deepseek/deepseek-v4.1-flash", "kimi-k3", "login", { at: AT }),
          step("kimi-k3", "claude-opus-5-5", "weekly"),
        ]),
      }),
    ];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain("refused the login at");
    expect(html).toContain("hit its weekly usage limit");
    expect(html).not.toContain("failed or ran out");
  });
});
