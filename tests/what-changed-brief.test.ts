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

  it("is not a What Changed brief when the text has no period line", () => {
    expect(parseWhatChanged("# Lead Watch\n\n1. a lead")).toBeNull();
  });

  it("keeps the tick boxes of a brief that opens with a date range but is not What Changed", () => {
    const text = "# Lead Watch\n\n2026-12-03 to 2026-12-04, 2 leads.\n\n1. first lead\n2. second lead\n";
    const html = renderToStaticMarkup(createElement(WhatChanged, { text, ticks: { done: [], onTick: () => {} } }));
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).not.toContain("wc-period");
  });
});
