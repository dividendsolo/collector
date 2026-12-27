import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { isMac, securityChecks } from "@/lib/checks";
import { checkToasts, securityFix, visibleToasts } from "@/lib/toasts";
import { PAGE_CSS } from "./page-css";

const MAC_FW = {
  tool: "macOS firewall",
  active: true,
  block_all: false,
  stealth: true,
  allow_builtin: true,
  allow_signed: false,
  apps: [
    { path: "/Applications/LocalSend.app", allow: true, interpreter: false },
    { path: "/Users/me/.nvm/versions/node/v22.16.0/bin/node", allow: true, interpreter: true },
  ],
};

const machine = (name: string, firewall: unknown) => ({
  name,
  network: { firewall, sockets: [], tailnet_acl: [] },
});

const runner = machine("buildbox", MAC_FW);

const fixed = machine("buildbox", {
  ...MAC_FW,
  apps: MAC_FW.apps.map((a) => ({ ...a, allow: !a.interpreter })),
});

const firewallOff = machine("buildbox", { ...MAC_FW, active: false });

const rail = async (machines: unknown[]) => {
  const { NAV, RailItem, networkTag } = await import("@/components/app");
  const item = NAV.find((x) => x.page === "network");
  if (!item) throw new Error("no Network item in NAV");
  const tag = networkTag(machines as never);
  return renderToStaticMarkup(createElement(RailItem, { item, tag, lit: "dashboard" }));
};

describe("the Network dot on the sidebar (collector#629)", () => {
  const css = PAGE_CSS;

  it("draws a yellow dot while a machine has a check worth fixing, and names it on hover", async () => {
    const html = await rail([runner]);
    expect(html).toContain('class="tag fix"');
    expect(html).toMatch(/<a class="item app-item"[^>]*data-tip-title="buildbox: Apps allowed to accept connections"/);
    const at = css.indexOf(".rail a.app-item:has(.tag.fix)::after {");
    expect(at).toBeGreaterThan(-1);
    expect(css.slice(at, css.indexOf("}", at))).toMatch(/background:\s*var\(--amber\)/);
  });

  it("draws a red dot for a red check", async () => {
    const html = await rail([firewallOff]);
    expect(html).toContain('class="tag hot app-hot"');
    expect(html).toMatch(/<a class="item app-item"[^>]*data-tip-title="buildbox: Firewall"/);
  });

  it("keeps red above yellow when both are present", async () => {
    const html = await rail([runner, firewallOff]);
    expect(html).toContain('class="tag hot app-hot"');
    expect(html).not.toContain("tag fix");
    expect(securityFix([runner, firewallOff] as never)).toEqual({
      machine: "buildbox",
      label: "Firewall",
      level: "red",
    });
  });

  it("draws no dot when no check on any machine is yellow or red", async () => {
    const html = await rail([fixed]);
    expect(html).toContain('class="tag"');
    expect(html).not.toContain("tag fix");
    expect(html).not.toContain("tag hot");
    expect(securityFix([fixed] as never)).toBeNull();
  });

  it("keeps the dot after the check's toast is dismissed", async () => {
    const checks = securityChecks("buildbox", runner.network as never, isMac(runner.network as never));
    const toasts = checkToasts([{ name: "buildbox", checks }]);
    const dismissed = Object.fromEntries(toasts.map((t) => [t.key, t.state]));
    expect(toasts.length).toBeGreaterThan(0);
    expect(visibleToasts(toasts, dismissed)).toEqual([]);
    expect(await rail([runner])).toContain("tag fix");
  });
});
