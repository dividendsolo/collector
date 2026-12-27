import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WhatChanged } from "@/components/what-changed";
import { parseWhatChanged } from "@/lib/what-changed";

const BRIEF = `# What Changed

2026-12-03 to 2026-12-04, 9 apps changed.

## Situation

**What you will notice:**
- Buttons and links now dip slightly when pressed.
- On the desk, panels now glide into place.

**Under the hood:** 11 small changes, covering speed.

## Darndest

**What you will notice:**
- Text links now dim when you press them.

## No changes

Abide, Pointy.
`;

describe("the What Changed brief reads like its email (the owner, 2026-12-04)", () => {
  it("reads the period, the summary, each app's changes and its upkeep line", () => {
    expect(parseWhatChanged(BRIEF)).toEqual({
      period: "Dec 3 to Dec 4",
      summary: "9 apps changed",
      apps: [
        {
          name: "Situation",
          notice: ["Buttons and links now dip slightly when pressed.", "On the desk, panels now glide into place."],
          hood: "11 small changes, covering speed.",
        },
        { name: "Darndest", notice: ["Text links now dim when you press them."], hood: "" },
      ],
      quiet: "Abide, Pointy",
    });
  });

  it("draws one card per app, the upkeep line muted, and the quiet apps last", () => {
    const html = renderToStaticMarkup(createElement(WhatChanged, { text: BRIEF }));
    expect(html).toContain('<p class="wc-period">Dec 3 to Dec 4</p>');
    expect(html).toContain('<h2 class="wc-title">What changed this week</h2>');
    expect(html.match(/<section class="wc-app">/g)).toHaveLength(2);
    expect(html).toContain('<p class="wc-hood">Fixes and upkeep: 11 small changes, covering speed.</p>');
    expect(html).toContain('<p class="wc-quiet">No changes this week: Abide, Pointy.</p>');
    expect(html).not.toContain("What you will notice");
  });

  it("splits a linked app title into a name and an http address", () => {
    const text =
      "2026-12-03 to 2026-12-04, 1 app changed.\n\n## [ZeroPhase](https://zerophase.app)\n\n**What you will notice:**\n- New dashboard.\n";
    expect(parseWhatChanged(text)).toEqual({
      period: "Dec 3 to Dec 4",
      summary: "1 app changed",
      apps: [{ name: "ZeroPhase", url: "https://zerophase.app", notice: ["New dashboard."], hood: "" }],
      quiet: "",
    });
    const html = renderToStaticMarkup(createElement(WhatChanged, { text }));
    expect(html).toContain(
      '<h3><a href="https://zerophase.app" target="_blank" rel="noopener noreferrer">ZeroPhase</a></h3>',
    );
    expect(html).not.toContain("[ZeroPhase]");
    expect(html).not.toContain("(https://zerophase.app)");
  });

  it("shows an unlinked title as plain text", () => {
    const text =
      "2026-12-03 to 2026-12-04, 1 app changed.\n\n## Darndest\n\n**What you will notice:**\n- Text links dim.\n";
    const html = renderToStaticMarkup(createElement(WhatChanged, { text }));
    expect(html).toContain("<h3>Darndest</h3>");
    expect(html).not.toContain("<a href");
  });

  it("shows the name alone when the address is not http or https", () => {
    const text =
      "2026-12-03 to 2026-12-04, 1 app changed.\n\n## [ZeroPhase](javascript:alert(1))\n\n**What you will notice:**\n- New dashboard.\n";
    expect(parseWhatChanged(text)).toEqual({
      period: "Dec 3 to Dec 4",
      summary: "1 app changed",
      apps: [{ name: "ZeroPhase", notice: ["New dashboard."], hood: "" }],
      quiet: "",
    });
    const html = renderToStaticMarkup(createElement(WhatChanged, { text }));
    expect(html).toContain("<h3>ZeroPhase</h3>");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<a href");
  });

  it("shows each service under its own linked name with its own items", () => {
    const text =
      "2026-12-03 to 2026-12-04, 2 services changed.\n\n## Services\n\n### [Dog Walking](https://dogs.example.com)\n- Book a walk.\n\n### [Grooming](https://groom.example.com)\n- Pick a date.\n";
    expect(parseWhatChanged(text)).toEqual({
      period: "Dec 3 to Dec 4",
      summary: "2 services changed",
      apps: [],
      services: [
        { name: "Dog Walking", url: "https://dogs.example.com", notice: ["Book a walk."] },
        { name: "Grooming", url: "https://groom.example.com", notice: ["Pick a date."] },
      ],
      quiet: "",
    });
    const html = renderToStaticMarkup(createElement(WhatChanged, { text }));
    expect(html).toContain(
      '<a href="https://dogs.example.com" target="_blank" rel="noopener noreferrer">Dog Walking</a>',
    );
    expect(html).toContain(
      '<a href="https://groom.example.com" target="_blank" rel="noopener noreferrer">Grooming</a>',
    );
    expect(html).toContain("<li>Book a walk.</li>");
    expect(html).toContain("<li>Pick a date.</li>");
    expect(html).not.toContain("Services");
  });

  it("is not a What Changed brief when the text has no period line", () => {
    expect(parseWhatChanged("# Lead Watch\n\n1. a lead")).toBeNull();
  });

  it("keeps the tick boxes of a brief that opens with a date range but is not What Changed", () => {
    const text = "# Lead Watch\n\n2026-12-03 to 2026-12-04, 2 leads.\n\n1. first lead\n2. second lead\n";
    const html = renderToStaticMarkup(createElement(WhatChanged, { text, ticks: { done: [], onTick: () => {} } }));
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).not.toContain("wc-period");
  });

  it("shows a before and after image pair under the bullet it belongs to, before first (collector#86)", () => {
    const text =
      "2026-12-03 to 2026-12-04, 1 app changed.\n\n## Situation\n\n**What you will notice:**\n- Buttons dip.\n  ![After](brief-image:1)\n  ![Before](brief-image:0)\n- Panels glide.\n  ![Before](brief-image:2)\n";
    expect(parseWhatChanged(text)).toEqual({
      period: "Dec 3 to Dec 4",
      summary: "1 app changed",
      apps: [
        {
          name: "Situation",
          notice: ["Buttons dip.", "Panels glide."],
          hood: "",
          images: [
            { item: 0, label: "Before", index: 0 },
            { item: 0, label: "After", index: 1 },
            { item: 1, label: "Before", index: 2 },
          ],
        },
      ],
      quiet: "",
    });
    const html = renderToStaticMarkup(createElement(WhatChanged, { text, machine: "buildbox", file: "what.md" }));
    expect(html).toContain(
      'href="/api/brief/image?machine=buildbox&amp;file=what.md&amp;n=0" target="_blank" rel="noopener noreferrer"',
    );
    expect(html).toContain(
      '<img src="/api/brief/image?machine=buildbox&amp;file=what.md&amp;n=0" alt="Before" loading="lazy"',
    );
    expect(html).toContain('<span class="wc-shot-label">Before</span>');
    expect(html).toContain('<span class="wc-shot-label">After</span>');
    expect(html.indexOf('alt="Before"')).toBeLessThan(html.indexOf('alt="After"'));
    expect(html.indexOf('alt="After"')).toBeLessThan(html.indexOf('alt="Before"', html.indexOf('alt="After"')));
  });

  it("reserves a 16:10 box for every screenshot and shows its top (collector#92)", () => {
    const css = readFileSync(path.join(process.cwd(), "app/panels/what-changed.css"), "utf8");
    const rule = css.match(/\.wc-shot img\s*\{[^}]*\}/)?.[0] ?? "";
    expect(rule).toMatch(/aspect-ratio:\s*16 \/ 10;/);
    expect(rule).toMatch(/object-fit:\s*cover;/);
    expect(rule).toMatch(/object-position:\s*top;/);
    expect(rule).toMatch(/width:\s*100%;/);
    expect(rule).toMatch(/height:\s*auto;/);
  });

  it("says so on the page when a brief is cut off (collector#86)", () => {
    const html = renderToStaticMarkup(createElement(WhatChanged, { text: BRIEF, truncated: true }));
    expect(html).toContain("This brief is cut off before the end");
    const whole = renderToStaticMarkup(createElement(WhatChanged, { text: BRIEF }));
    expect(whole).not.toContain("cut off");
  });
});
