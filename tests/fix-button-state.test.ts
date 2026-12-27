import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const fixes = readFileSync(path.join(process.cwd(), "components", "fixes.tsx"), "utf8");

describe("a disabled fix button is not clickable", () => {
  it("gives every disabled button the not-allowed cursor, so nothing in the row invites a second click", () => {
    const rule = css.match(/\.btn:disabled[^{]*\{[^}]*\}/);
    expect(rule, ".btn:disabled must exist on the page").not.toBeNull();
    expect(rule?.[0]).toMatch(/cursor:\s*not-allowed/);
  });

  it("stops the hover state on a disabled button, so it does not light up under the pointer", () => {
    const hover = css.match(/\.btn:hover(:not\(:disabled\))?\s*\{/);
    expect(hover, ".btn:hover must exist").not.toBeNull();
    expect(hover?.[0]).toContain(":not(:disabled)");
  });

  it("disables the button while the click is in flight", () => {
    expect(fixes).toMatch(/disabled=\{busy\}/);
  });
});

describe("an open session's button", () => {
  it("says the session is open when the session publishes no phase", () => {
    expect(fixes).toContain("Open in tmux");
    expect(fixes).not.toMatch(/stalledFor|STALL_MIN|Stuck: needs you/);
  });

  it("keeps the spinner while the pane is open", () => {
    expect(fixes).toMatch(/open-pane[\s\S]{0,200}spinner/);
    expect(css).toMatch(/\.open-pane \.spinner\s*\{/);
  });

  it("lets the owner close the session from its row", () => {
    expect(fixes).toMatch(/onClick=\{close\}/);
  });

  it("shows the full working step on hover, since the row cuts it short", () => {
    expect(fixes).toMatch(/<span className="open-step" title=\{doing\}>\s*\{doing\}\s*<\/span>/);
  });
});

describe("closing a session", () => {
  const panes = (out: string) => async (cmd: string[]) => {
    calls.push(cmd);
    return { ok: true, stdout: cmd.includes("list-panes") ? out : "", error: null };
  };
  let calls: string[][] = [];

  it("closes the pane that carries that key", async () => {
    calls = [];
    const { closeFixPane } = await import("@/lib/server/debug-fix");
    const r = await closeFixPane(
      "main/workmac/darndest",
      panes("%4|main/workmac/darndest|darndest main · workmac\n") as never,
    );
    expect(r).toEqual({ ok: true });
    expect(calls.at(-1)).toEqual(["tmux", "kill-pane", "-t", "%4"]);
  });

  it("refuses a key no open pane carries, so nothing of the owner's own is ever closed", async () => {
    calls = [];
    const { closeFixPane } = await import("@/lib/server/debug-fix");
    const r = await closeFixPane("%0", panes("%4|main/workmac/darndest|darndest main · workmac\n") as never);
    expect(r).toEqual({ ok: false, why: "that session is not open any more" });
    expect(calls.some((c) => c.includes("kill-pane"))).toBe(false);
  });
});
