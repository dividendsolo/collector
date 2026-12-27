import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const themeCss = readFileSync(path.join(process.cwd(), "app", "theme.css"), "utf8");

function rule(selector: string, source = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = source.match(new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{[^}]*\\}`));
  expect(found, `${selector} must exist in app/${source === css ? "globals" : "theme"}.css`).not.toBeNull();
  return (found?.[0] ?? "").replace(/\s+/g, " ");
}

describe("motion tokens", () => {
  it("leaves the curves and the durations to the module, so the page has one definition", () => {
    const root = rule(":root", themeCss);
    expect(root).not.toContain("--ease-out:");
    expect(root).not.toContain("--ease-in-out:");
    expect(root).not.toContain("--duration-hover:");
    expect(root).not.toContain("--duration-enter:");
  });

  it("gives every entrance the strong ease-out curve, not a built-in one", () => {
    expect(rule("body.fade-out")).toContain(`opacity ${ref(MOTION.hover)} ${ref(MOTION.easeOut)}`);
    expect(rule("body.fade-in")).toContain(`page-in ${ref(MOTION.pageIn)} ${ref(MOTION.easeOut)}`);
    const toast = rule(".toast");
    expect(toast).toContain(`opacity ${ref(MOTION.enter)} ${ref(MOTION.easeOut)}`);
    expect(toast).toContain(`transform ${ref(MOTION.enter)} ${ref(MOTION.easeOut)}`);
  });

  it("keeps ease on hover and colour changes, with the shared hover duration", () => {
    expect(rule(".money")).toContain(`filter ${ref(MOTION.hover)} ease`);
    const box = rule(".flow-box");
    expect(box).toContain(`opacity ${ref(MOTION.hover)} ease`);
    expect(box).toContain(`border-color ${ref(MOTION.hover)} ease`);
    expect(rule(".flow-edge .flow-line")).toContain(`opacity ${ref(MOTION.hover)} ease`);
    expect(rule("table.fit .chev")).toContain(`opacity ${ref(MOTION.hover)} ease`);
    expect(rule(".check-badge")).toContain(`background ${ref(MOTION.hover)} ease`);
  });

  it("runs hover, colour and fill changes on ease, leaving every transform on the entrance curve", () => {
    expect(rule(".theme-toggle")).toContain(`background ${ref(MOTION.hover)} ease`);
    expect(rule(".settings-tick")).toContain(`background ${ref(MOTION.hover)} ease`);
    expect(rule(".settings-tick .dot")).toContain(`background ${ref(MOTION.hover)} ease`);
    expect(rule(".check-badge")).toContain(`background ${ref(MOTION.hover)} ease`);
    expect(rule(".health.cols li.head button")).toContain(`color ${ref(MOTION.hover)} ease`);
    const update = rule(".update-button");
    expect(update).toContain(`border-color ${ref(MOTION.hover)} ease`);
    expect(update).toContain(`background-color ${ref(MOTION.hover)} ease`);
    const kinds = rule(".kinds button");
    expect(kinds).toContain(`color ${ref(MOTION.hover)} ease`);
    expect(kinds).toContain(`background-color ${ref(MOTION.hover)} ease`);
    expect(rule(".wk-dot-pt")).toContain(`fill ${ref(MOTION.hover)} ease`);
    expect(rule(".wk-bar")).toContain(`filter ${ref(MOTION.hover)} ease`);
    expect(rule(".an-card")).toContain(`border-color ${ref(MOTION.fade)} ease`);
    expect(rule(".an-card")).toContain(`background-color ${ref(MOTION.fade)} ease`);
    expect(rule(".ch-slice")).toContain(`opacity ${ref(MOTION.hover)} ease`);
    expect(rule(".settings-tick")).toContain(`transform ${ref(MOTION.press)} ${ref(MOTION.easeOut)}`);
    expect(update).toContain(`transform ${ref(MOTION.press)} ${ref(MOTION.easeOut)}`);
    expect(kinds).toContain(`transform ${ref(MOTION.press)} ${ref(MOTION.easeOut)}`);
    expect(rule(".an-card")).toContain(`transform ${ref(MOTION.fade)} ${ref(MOTION.easeOut)}`);
    expect(css).toContain(
      `transition:\n        border-color ${ref(MOTION.fade)} ease,\n        background-color ${ref(MOTION.fade)} ease;`,
    );
  });

  it("leaves no built-in ease-out on a transition or a one-shot entrance", () => {
    const builtIn = css.match(/\b(transition|animation):[^;]*\s(ease-out|ease-in)\s*;/g) ?? [];
    expect(builtIn.filter((line) => !line.includes("jump-flash"))).toEqual([]);
  });
});
