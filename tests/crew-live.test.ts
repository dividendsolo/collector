import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { type CrewMachine, crewRows, ticking, type WorkingCrewRow } from "@/lib/crew";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const live = vi.hoisted(() => ({ machines: [] as unknown[] }));
vi.mock("@/components/data", () => ({ useLive: () => ({ state: { at: 0, machines: live.machines } }) }));

const css = PAGE_CSS;
const src = readFileSync(path.join(process.cwd(), "components", "app.tsx"), "utf8");
const rule = (selector: string) => {
  const at = css.indexOf(`  ${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
};

const NOW = Date.parse("2026-12-04T19:00:00Z");
const machine = {
  name: "workmac",
  jobs: [],
  crew: {
    paused: false,
    slots: [
      { slot: "build-1", role: "build", state: "held", repo: "northwind", card: 986, step: "building", seconds: 187 },
      { slot: "build-2", role: "build", state: "free" },
    ],
  },
};

describe("the Crew panel shows the work moving", () => {
  it("draws the same blue pulse on a verifying row as on a building one", async () => {
    const { CrewPanel } = await import("@/components/crew");
    const slots = [
      { slot: "build-1", role: "build", state: "held", repo: "northwind", card: 986, step: "building", seconds: 9 },
      { slot: "build-2", role: "build", state: "held", repo: "agent-stack", card: 883, step: "verifying", seconds: 9 },
    ];
    live.machines = [{ ...machine, crew: { paused: false, slots } }];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html.match(/class="crew-live"/g)).toHaveLength(2);
  });

  it("draws a live dot on a busy row only", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [machine];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html.match(/class="crew-live"/g)).toHaveLength(1);
  });

  it("pulses the dot slowly, and holds it still for a reader who asked for less motion", () => {
    expect(rule(".crew-live")).toContain(`animation: crew-live ${ref(MOTION.live)} ease-in-out infinite`);
    expect(rule(".crew-live")).toMatch(/background:\s*var\(--blue\);/);
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{(?:[^}]*\})*?[^}]*\.crew-live \{\s*animation: none;/,
    );
  });

  it("counts the time on a card in seconds, from the snapshot's own count", () => {
    expect(ticking(187, 0)).toBe("3:07");
    expect(ticking(187, 5)).toBe("3:12");
    expect(ticking(3840, 0)).toBe("1 h 04 min");
    const [row] = crewRows([machine] as unknown as CrewMachine[], NOW) as WorkingCrewRow[];
    expect(row.seconds).toBe(187);
  });

  it("fades a new step in with a 2 px rise and scales a swapped icon in, with the strong ease-out, under 300 ms", () => {
    const glide = `var(--duration-glide) ${ref(MOTION.easeOut)}`;
    const text = (selector: string) => rule(selector).replace(/\s+/g, " ");
    expect(text("table.crew.settled .crew-step")).toContain(`transition: opacity ${glide}, transform ${glide};`);
    expect(text("table.crew.settled .crew-step")).toContain(
      "@starting-style { opacity: 0; transform: translateY(2px);",
    );
    expect(text("table.crew.settled td.position svg.crew-i")).toContain(
      `transition: opacity ${glide}, transform ${glide};`,
    );
    expect(text("table.crew.settled td.position svg.crew-i")).toContain(
      "@starting-style { opacity: 0; transform: scale(0.9);",
    );
    expect(rule("table.crew.settled .crew-step")).not.toMatch(/animation:/);
    expect(rule("table.crew.settled td.position svg.crew-i")).not.toMatch(/animation:/);
  });

  it("plays no motion on the first draw, only when a row changes after it", () => {
    expect(rule("table.crew td.position svg.crew-i")).not.toMatch(/animation/);
    const crew = readFileSync(path.join(process.cwd(), "components", "crew.tsx"), "utf8");
    expect(crew).toMatch(/className=\{settled \? "crew settled" : "crew"\}/);
  });

  it("keys the step and the icon on the step, so a change remounts them and plays the motion once", () => {
    const crew = readFileSync(path.join(process.cwd(), "components", "crew.tsx"), "utf8");
    expect(crew).toMatch(/<span className="crew-step" key=\{r\.step\}/);
    expect(crew).toMatch(/<Icon key=\{r\.icon\}/);
  });
});

describe("the top bar", () => {
  it("shows Updated with no dot beside it", () => {
    const bar = src.slice(src.indexOf("function Topbar"), src.indexOf("function Page"));
    expect(bar).not.toContain('className="pulse"');
    expect(bar).toContain('<span id="updated">');
  });
});

describe("Doing now names the foreman's gate check and shows how far the gate is (the owner, 2026-12-08)", () => {
  const gating = {
    ...machine,
    crew: {
      paused: false,
      slots: [],
      gates: [
        {
          repo: "collector",
          card: 883,
          seconds: 40,
          doing: "linting",
          checks: ["typechecking", "linting", "building", "verifying dashboard"],
          at: 1,
        },
      ],
    },
  };

  it("shows the check running now as the step word, named as the gate's, not verifying", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [gating];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toMatch(/<span class="crew-step-text"><span class="crew-step-one">linting<\/span><\/span>/);
  });

  it("draws one segment per check: the done ones filled, the one running now marked", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [gating];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html.match(/class="crew-seg(?: [a-z]+)?"/g)).toEqual([
      'class="crew-seg done"',
      'class="crew-seg now"',
      'class="crew-seg"',
      'class="crew-seg"',
    ]);
    expect(html).toContain('aria-label="check 2 of 4: linting"');
  });

  it("lists every check in the hover, marked done, now, on deck or queued", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [gating];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    const items = html.match(/data-tip-items="([^"]*)"/)?.[1].replaceAll("&quot;", '"') ?? "[]";
    expect(JSON.parse(items)).toEqual([
      ["typechecking", "done"],
      ["linting", "running now"],
      ["building", "on deck"],
      ["verifying dashboard", "queued"],
    ]);
  });

  it("drops the pulsing dot on a row whose gate bar pulses (the owner, 2026-12-09)", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [gating];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).not.toContain('class="crew-live"');
    expect(html).not.toContain('class="crew-live-slot"');
  });

  it("loops the marquee without a stop: it slides from the name to its copy and starts again (the owner, 2026-12-09)", () => {
    const at = css.indexOf("  @keyframes crew-marquee {");
    const frames = css.slice(at, css.indexOf("\n  }\n", at));
    expect(frames).toMatch(/from \{\s*transform: translateX\(0\);\s*\}/);
    expect(frames).toMatch(/to \{\s*transform: translateX\(var\(--marquee-shift, 0px\)\);\s*\}/);
    expect(frames).not.toMatch(/\d+%/);
    expect(css).toMatch(/\.crew-step\.overflow \.crew-step-one \{[^}]*padding-right:/);
  });

  it("keeps the pulsing dot on a building row, which has no gate bar", async () => {
    const { CrewPanel } = await import("@/components/crew");
    const slot = {
      slot: "build-1",
      role: "build",
      state: "held",
      repo: "collector",
      card: 883,
      step: "building",
      seconds: 40,
    };
    live.machines = [{ ...machine, crew: { paused: false, slots: [slot], gates: [] } }];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toContain('class="crew-live"');
    expect(html).not.toContain("crew-live-slot");
  });

  it("scrolls a check name that does not fit, instead of cutting it with an ellipsis", () => {
    const at = css.indexOf("  .crew-gate .crew-step {");
    const rule = css.slice(at, css.indexOf("}", at));
    expect(rule).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(css).toMatch(/\.crew-step\.overflow \.crew-step-text \{[^}]*animation: crew-marquee [^;]* linear infinite/);
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.crew-step\.overflow \.crew-step-text \{\s*animation: none;/,
    );
  });

  it("draws no bar on a row that holds no gate checks", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [machine];
    expect(renderToStaticMarkup(createElement(CrewPanel))).not.toContain("crew-seg");
  });
});

describe("a crew row whose run waits on a rate limit says so (the owner, 2026-12-09)", () => {
  it("names what it waits on and when it tries again, in place of the step", async () => {
    const { CrewPanel } = await import("@/components/crew");
    const until = Date.parse("2026-12-04T19:30:00Z") / 1000;
    live.machines = [
      {
        ...machine,
        crew: {
          paused: false,
          slots: [
            {
              slot: "build-1",
              role: "build",
              state: "held",
              repo: "collector",
              card: 883,
              step: "building",
              seconds: 40,
              wait: { on: "Anthropic", why: "rate limit", until },
            },
          ],
        },
      },
    ];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toMatch(/waiting on Anthropic \(rate limit\), retry at/);
  });
});

describe("the gate bar splits the code checks from the features with a gap (the owner, 2026-12-08)", () => {
  const grouped = {
    ...machine,
    crew: {
      paused: false,
      slots: [],
      gates: [
        {
          repo: "collector",
          card: 562,
          seconds: 40,
          doing: "verifying inbox",
          checks: [
            "typechecking",
            "linting",
            "unit testing on Jog",
            "verifying cron",
            "verifying inbox",
            "verifying work",
          ],
          groups: {
            code: ["typechecking", "linting", "unit testing on Jog"],
            features: ["verifying cron", "verifying inbox", "verifying work"],
          },
          also: ["unit testing on Jog"],
          at: 4,
        },
      ],
    },
  };

  it("draws two groups, the unit tests on Jog running alongside the feature verified now", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [grouped];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html.match(/class="crew-seg-group" style="flex:3"/g)).toHaveLength(2);
    expect(html.match(/class="crew-seg(?: [a-z]+)?"/g)).toEqual([
      'class="crew-seg done"',
      'class="crew-seg done"',
      'class="crew-seg now"',
      'class="crew-seg done"',
      'class="crew-seg now"',
      'class="crew-seg"',
    ]);
  });

  it("names the feature check for two pulses, then the unit tests on Jog for two, then back (the owner, 2026-12-09)", async () => {
    const { gateLabel } = await import("@/lib/crew");
    const [row] = crewRows([grouped] as unknown as CrewMachine[], NOW) as WorkingCrewRow[];
    const gate = row.gate;
    if (!gate) throw new Error("no gate");
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((pulse) => gateLabel(gate, pulse))).toEqual([
      "verifying inbox",
      "verifying inbox",
      "unit testing on Jog",
      "unit testing on Jog",
      "verifying inbox",
      "verifying inbox",
      "unit testing on Jog",
      "unit testing on Jog",
    ]);
  });

  it("starts the row on the check the foreman names", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [grouped];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    expect(html).toMatch(/<span class="crew-step-text"><span class="crew-step-one">verifying inbox<\/span><\/span>/);
  });

  it("lists both checks that run now as running in the hover", async () => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [grouped];
    const html = renderToStaticMarkup(createElement(CrewPanel));
    const items = html.match(/data-tip-items="([^"]*)"/)?.[1].replaceAll("&quot;", '"') ?? "[]";
    expect(JSON.parse(items)).toEqual([
      ["typechecking", "done"],
      ["linting", "done"],
      ["unit testing on Jog", "running now"],
      ["verifying cron", "done"],
      ["verifying inbox", "running now"],
      ["verifying work", "on deck"],
    ]);
  });
});

describe("the running check fills section by section (collector#567)", () => {
  const held = (checks: string[], at: number, parts?: { done: number; total: number }) => ({
    name: "workmac",
    jobs: [],
    crew: {
      paused: false,
      slots: [],
      gates: [
        {
          repo: "collector",
          card: 567,
          seconds: 40,
          doing: checks[at],
          checks,
          at,
          ...(parts ? { parts } : {}),
        },
      ],
    },
  });
  const checks = ["typechecking", "unit tests", "building", "verifying desk"];
  const html = async (m: unknown) => {
    const { CrewPanel } = await import("@/components/crew");
    live.machines = [m];
    return renderToStaticMarkup(createElement(CrewPanel));
  };

  it("splits the running segment into sections: the filled ones solid, the next pulsing, the rest grey", async () => {
    const panel = await html(held(checks, 1, { done: 40, total: 100 }));
    expect(panel.match(/class="crew-seg(?: [a-z ]+)?"/g)).toEqual([
      'class="crew-seg done"',
      'class="crew-seg now split"',
      'class="crew-seg"',
      'class="crew-seg"',
    ]);
    expect(panel.match(/class="crew-part(?: [a-z]+)?"/g)).toEqual([
      'class="crew-part done"',
      'class="crew-part done"',
      'class="crew-part now"',
      'class="crew-part"',
      'class="crew-part"',
      'class="crew-part"',
    ]);
  });

  it("reads how far the running check is to a screen reader and in the hover", async () => {
    const panel = await html(held(checks, 1, { done: 40, total: 100 }));
    expect(panel).toContain('aria-label="check 2 of 4: unit tests, 40 of 100 done"');
    const items = panel.match(/data-tip-items="([^"]*)"/)?.[1].replaceAll("&quot;", '"') ?? "[]";
    expect(JSON.parse(items)[1]).toEqual(["unit tests", "running now, 40 of 100 done"]);
  });

  it("keeps the whole pulse on a check it cannot count", async () => {
    const panel = await html(held(checks, 1));
    expect(panel).not.toContain("crew-part");
    expect(panel).toContain('aria-label="check 2 of 4: unit tests"');
  });

  it("draws the bar for a card with only one check, its sections filling", async () => {
    const panel = await html(held(["verifying desk"], 0, { done: 3, total: 7 }));
    expect(panel.match(/class="crew-seg(?: [a-z ]+)?"/g)).toEqual(['class="crew-seg now split"']);
    expect(panel.match(/class="crew-part done"/g)).toHaveLength(2);
    expect(panel).toContain('aria-label="check 1 of 1: verifying desk, 3 of 7 done"');
  });

  it("draws no sections on a check already done", async () => {
    const panel = await html(held(checks, 2, { done: 4, total: 9 }));
    expect(panel.match(/<span class="crew-seg done"><\/span>/g)).toHaveLength(2);
    expect(panel.match(/class="crew-part done"/g)).toHaveLength(2);
    expect(panel.match(/class="crew-part/g)).toHaveLength(6);
  });
});
