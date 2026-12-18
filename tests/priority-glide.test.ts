import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION, ref, TRANSITION, TRANSITION_EMPTY } from "@/lib/motion";
import { transitionNames } from "@/lib/priority";
import { PAGE_CSS } from "./page-css";

const root = path.join(__dirname, "..");
const priorityTasks = readFileSync(path.join(root, "components", "priority-tasks.tsx"), "utf8");
const briefsPanel = readFileSync(path.join(root, "components", "briefs-panel.tsx"), "utf8");
const panels = priorityTasks + briefsPanel;
const css = PAGE_CSS;

describe("a Priority tasks row's view transition name", () => {
  it("is its ack key, else its text, as a CSS ident", () => {
    const names = transitionNames([
      { ack: { key: "host-a|job|2026-11-02T13:21:52+00:00" }, text: "x" },
      { text: "3 cards" },
    ]);
    expect(names).toEqual(["alert-host-a_job_2026-11-02T13_21_52_00_00", "alert-3_cards"]);
    for (const n of names) expect(n).toMatch(/^[A-Za-z_-][A-Za-z0-9_-]*$/);
  });

  it("is unique even when two rows read the same", () => {
    const names = transitionNames([{ text: "a b" }, { text: "a_b" }, { text: "a_b-1" }, { text: "a b" }]);
    expect(new Set(names).size).toBe(4);
  });

  it("stays the same when a row is acknowledged, since it does not depend on the row's side of the rule", () => {
    const rows = [
      { text: "one", ack: { key: "k1" } },
      { text: "two", ack: { key: "k2" } },
    ];
    expect(transitionNames(rows)).toEqual(transitionNames(rows.map((r) => ({ ...r }))));
  });
});

describe("Acknowledge and Undo glide the row", () => {
  it("both clicks run in a view transition", () => {
    expect(priorityTasks).toContain("withViewTransition(() => setAck(action.key, true))");
    expect(priorityTasks).toContain("withViewTransition(() => setAck(x.ack.key, false))");
    expect(priorityTasks).not.toMatch(/onClick=\{\(\) => setAck\(/);
  });

  it("open rows, acked rows and the rule carry a view transition name", () => {
    expect(priorityTasks.match(/viewTransitionName: x\.view/g)?.length).toBe(2);
    expect(css).toContain(`view-transition-name: ${ref(TRANSITION.ackedRule)};`);
  });

  it("the empty state the panel swaps in carries its own name, so it enters inside the same transition", () => {
    expect(priorityTasks).toContain('className="empty" style={{ viewTransitionName: TRANSITION_EMPTY }}');
    expect(priorityTasks.match(/TRANSITION_EMPTY/g)?.length).toBe(2);
  });

  it("gives the empty state no rule of its own, so it inherits the 200ms group timing", () => {
    expect(css).not.toContain(TRANSITION_EMPTY);
  });

  it("names no other empty state, so a panel that loads with nothing shows at once", () => {
    expect(panels.match(/className="empty"/g)?.length).toBe(2);
    expect(panels.match(/style=\{\{ viewTransitionName: TRANSITION_EMPTY \}\}/g)?.length).toBe(1);
  });

  it("moves for the glide on the strong ease-in-out, with the page itself not animated", () => {
    const group = css.slice(css.indexOf("::view-transition-group(*)"));
    const block = group.slice(0, group.indexOf("}")).replace(/\s+/g, " ");
    expect(block).toContain(`animation-duration: ${ref(MOTION.glide)};`);
    expect(block).toContain(`animation-timing-function: ${ref(MOTION.easeInOut)};`);
    expect(css).toMatch(/::view-transition-old\(root\),\s*::view-transition-new\(root\) \{\s*animation: none;/);
  });

  it("drops the movement under reduced motion and keeps the 200ms crossfade, which inherits the group's duration", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*::view-transition-group\(\*\) \{\s*animation-name: none;\s*\}/,
    );
  });
});
