import { describe, expect, it } from "vitest";
import { isMac, type NetworkIn, securityChecks, worst } from "@/lib/checks";
import { checkToasts, forgetFixed, visibleToasts } from "@/lib/toasts";

const levels = (machine: string, net: NetworkIn | null, mac: boolean) =>
  Object.fromEntries(securityChecks(machine, net, mac).map((c) => [c.label, [c.level, c.value]]));

const MAC_FW = {
  tool: "macOS firewall",
  active: true,
  block_all: false,
  stealth: false,
  allow_builtin: true,
  allow_signed: true,
  apps: [
    { path: "/Applications/LocalSend.app", allow: true, interpreter: false },
    { path: "/Users/me/.nvm/versions/node/v22.16.0/bin/node", allow: true, interpreter: true },
    { path: "/usr/bin/python3", allow: true, interpreter: true },
    { path: "/usr/bin/ruby", allow: false, interpreter: true },
  ],
};

describe("the Mac's checks", () => {
  it("flags the weak firewall settings amber, and passes the rest", () => {
    expect(levels("mac", { firewall: MAC_FW, sockets: [], tailnet_acl: [] }, true)).toEqual({
      Firewall: ["green", "macOS firewall on"],
      "Incoming by default": ["green", "allowed apps only"],
      "Downloaded signed apps allowed automatically": ["amber", "yes"],
      "Stealth mode": ["amber", "off"],
      "Apps allowed to accept connections": ["amber", "3, including node, python3"],
      "Tailnet devices that can connect": ["green", "none"],
      "Ports open to the internet": ["green", "0"],
    });
  });

  it("is all green once the three settings are fixed", () => {
    const fixed = {
      ...MAC_FW,
      stealth: true,
      allow_signed: false,
      apps: MAC_FW.apps.map((a) => ({ ...a, allow: !a.interpreter })),
    };
    expect(worst(securityChecks("mac", { firewall: fixed, sockets: [], tailnet_acl: [] }, true))).toBe("green");
  });

  it("is red with the firewall off, and grey (never green) when it could not be read", () => {
    expect(levels("mac", { firewall: { ...MAC_FW, active: false } }, true).Firewall).toEqual([
      "red",
      "macOS firewall off",
    ]);
    expect(levels("mac", { firewall: null }, true).Firewall).toEqual(["grey", "not read"]);
  });

  it("raises no firewall-off toast for a Mac with no reading, and one for a firewall that is really off", () => {
    const unread = checkToasts([{ name: "mac", checks: securityChecks("mac", { firewall: null }, true) }]);
    expect(unread.map((t) => t.key)).not.toContain("check:mac:firewall");
    const off = checkToasts([
      { name: "mac", checks: securityChecks("mac", { firewall: { ...MAC_FW, active: false } }, true) },
    ]);
    expect(off.map((t) => t.title)).toContain("mac: The macOS firewall is off");
  });

  it("still knows a Mac with no firewall reading is a Mac, and gives the Mac's reason", () => {
    const net = { os: "macOS 26.6.2", firewall: null };
    expect(isMac(net)).toBe(true);
    expect(isMac({ os: "Debian 12", firewall: null })).toBe(false);
    const card = securityChecks("mac", net, isMac(net)).find((c) => c.label === "Firewall");
    expect(card?.facts[0][0]).toBe("Why");
    expect(card?.facts[0][1]).toContain("socketfilterfw");
    expect(card?.facts[1]).toEqual(["Fix", "restart Collector from a desktop session"]);
  });
});

describe("the Mac's allow list in the check's card", () => {
  it("splits macOS's own programs from the apps you allowed, each list in alphabetical order", () => {
    const fw = {
      ...MAC_FW,
      apps: [
        { path: "/usr/sbin/smbd", allow: true, interpreter: false },
        { path: "/Applications/Spotify.app", allow: true, interpreter: false },
        { path: "/usr/libexec/rapportd", allow: true, interpreter: false },
        { path: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser", allow: true, interpreter: false },
        {
          path: "/Library/SystemExtensions/420F/io.tailscale.ipn.macsys.network-extension.systemextension",
          allow: true,
          interpreter: false,
        },
        {
          path: "/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter",
          allow: true,
          interpreter: false,
        },
        { path: "/usr/local/libexec/remotepairingdeviced", allow: true, interpreter: false },
        { path: "/usr/bin/ruby", allow: false, interpreter: true },
      ],
    };
    const card = securityChecks("mac", { firewall: fw }, true).find(
      (c) => c.label === "Apps allowed to accept connections",
    );
    expect(card?.facts).toEqual([
      ["macOS system", "ControlCenter, rapportd, smbd"],
      ["Allowed by you", "Brave Browser, remotepairingdeviced, Spotify, Tailscale"],
    ]);
  });

  it("gives System Settings as the runner fix, never a socketfilterfw command", () => {
    const card = securityChecks("mac", { firewall: MAC_FW }, true).find(
      (c) => c.label === "Apps allowed to accept connections",
    );
    const fix = card?.facts.find(([label]) => label === "Fix")?.[1] ?? "";
    for (const step of ["System Settings", "Network", "Firewall", "Options", "Remove"]) expect(fix).toContain(step);
    expect(fix).toContain("https://support.apple.com/guide/mac-help/change-firewall-settings-on-mac-mh11783/mac");
    expect(fix).not.toContain("--blockapp");
    expect(card?.facts).toContainEqual(["Allowed by you", "LocalSend, node"]);
    expect(card?.facts).toContainEqual(["macOS system", "python3"]);
    expect(card?.value).toBe("3, including node, python3");
  });
});

describe("the VPS's checks", () => {
  const net: NetworkIn = {
    firewall: { tool: "ufw", active: true, incoming: "deny" },
    ssh: { source: "sshd -T", passwordauthentication: false, permitrootlogin: false },
    tailnet_acl: [{ ports: [[0, 65535]], protos: [6, 17], from: ["100.64.0.9/32"] }],
    tailnet_peers: { "100.64.0.9": "laptop" },
    sockets: [
      { proto: "udp", port: 41641, reach: "firewalled", process: "tailscaled" },
      { proto: "tcp", port: 22, reach: "tailnet" },
    ],
  };

  it("passes a locked-down VPS, naming the tailnet devices and the firewalled port", () => {
    expect(levels("vps", net, false)).toEqual({
      Firewall: ["green", "ufw on"],
      "Incoming by default": ["green", "deny"],
      "SSH password / root login": ["green", "off / off"],
      "Tailnet devices that can connect": ["green", "laptop"],
      "Ports open to the internet": ["green", "0, and 1 firewalled: udp 41641"],
    });
  });

  it("says why Tailscale's firewalled port is open, and gives no reason for a port it does not know", () => {
    const card = securityChecks("vps", net, false).find((c) => c.label === "Ports open to the internet");
    expect(card?.facts).toEqual([["Why udp 41641 is open", expect.stringContaining("Tailscale (WireGuard)")]]);
    const unknown = { ...net, sockets: [{ proto: "tcp", port: 8443, reach: "firewalled", process: "mystery" }] };
    expect(securityChecks("vps", unknown, false).find((c) => c.label === "Ports open to the internet")?.facts).toEqual(
      [],
    );
  });

  it("is red for an open port, password login, or a firewall that lets everything in", () => {
    const bad: NetworkIn = {
      ...net,
      firewall: { tool: "ufw", active: true, incoming: "allow" },
      ssh: { source: "sshd -T", passwordauthentication: true, permitrootlogin: false },
      sockets: [{ proto: "tcp", port: 5432, reach: "internet" }],
    };
    const l = levels("vps", bad, false);
    expect(l["Incoming by default"][0]).toBe("red");
    expect(l["SSH password / root login"]).toEqual(["red", "password logins on"]);
    expect(l["Ports open to the internet"]).toEqual(["red", "1: tcp 5432"]);
  });

  it("does not judge SSH from the config file alone: grey, not red", () => {
    const fromFile = {
      ...net,
      ssh: { source: "/etc/ssh/sshd_config", passwordauthentication: true, permitrootlogin: true },
    };
    expect(levels("vps", fromFile, false)["SSH password / root login"]).toEqual(["grey", "not read"]);
  });
});

describe("the check toasts", () => {
  const checks = securityChecks(
    "mac",
    { firewall: MAC_FW, sockets: [{ proto: "tcp", port: 3000, reach: "internet" }], tailnet_acl: [] },
    true,
  );
  const toasts = checkToasts([{ name: "mac", checks }]);

  it("raises one per red or amber check: red stays, amber can be dismissed, grey and green make none", () => {
    expect(toasts.map((t) => [t.level, t.dismissible, t.title])).toEqual([
      ["warn", true, "mac: Any signed app may accept connections without asking"],
      ["warn", true, "mac: Stealth mode is off"],
      ["warn", true, "mac: node, python3 may accept connections from your network"],
      ["error", false, "mac: 1 port is open to the internet"],
    ]);
    expect(toasts[1].text).toBe("Stealth mode: off");
  });

  it("hides a dismissed amber toast while its value is the same, and shows it again when it changes", () => {
    const stealth = toasts[1];
    const gone = { [stealth.key]: stealth.state };
    expect(visibleToasts(toasts, gone)).not.toContainEqual(stealth);
    const changed = { ...stealth, state: "amber:something else" };
    expect(visibleToasts([changed], gone)).toEqual([changed]);
  });

  it("never hides a red toast, whatever was dismissed", () => {
    const red = toasts[3];
    expect(visibleToasts([red], { [red.key]: red.state })).toEqual([red]);
  });
});

describe("a dismissed amber toast after its check was fixed (bug, 2026-11-06)", () => {
  const fw = (stealth: boolean) => ({ ...MAC_FW, stealth });
  const at = (stealth: boolean) => [
    { name: "mac", checks: securityChecks("mac", { firewall: fw(stealth), sockets: [], tailnet_acl: [] }, true) },
  ];
  const stealthToast = (stealth: boolean) => checkToasts(at(stealth)).find((t) => t.key.endsWith(":stealth"));

  it("shows the toast again when the same setting breaks again after it was fixed", () => {
    const off = stealthToast(false);
    if (!off) throw new Error("no stealth toast");
    let gone: Record<string, string> = { [off.key]: off.state };
    gone = forgetFixed(gone, at(true));
    expect(visibleToasts(checkToasts(at(false)), gone).map((t) => t.key)).toContain(off.key);
  });

  it("keeps a dismissal while the check is still amber, and for a check it did not read", () => {
    const off = stealthToast(false);
    if (!off) throw new Error("no stealth toast");
    const gone = { [off.key]: off.state };
    expect(forgetFixed(gone, at(false))).toEqual(gone);
    expect(forgetFixed(gone, [])).toEqual(gone);
  });
});
