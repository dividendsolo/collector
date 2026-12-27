import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import {
  githubToasts,
  internetPortCount,
  networkToasts,
  serviceToasts,
  sortToasts,
  sshToasts,
  type Toast,
  withLeaving,
} from "@/lib/toasts";
import { PAGE_CSS } from "./page-css";

const svc = (status: string, error: string | null = null) => ({
  name: "Situation",
  url: "https://situation.example.com",
  status,
  error,
});
const vps = (ports: [string, number, string][]) => ({
  name: "vps",
  network: { sockets: ports.map(([proto, port, reach]) => ({ proto, port, reach })) },
});

describe("a service toast", () => {
  it("shows for a service that turns Slow or Down, with the error, and none for one Online", () => {
    expect(serviceToasts([svc("online")])).toEqual([]);
    const [down] = serviceToasts([svc("down", "HTTP 502")]);
    expect(down).toMatchObject({
      level: "error",
      title: "Situation is Down",
      text: "the server answered with error 502",
      href: "#/services?to=service%3Ahttps%3A%2F%2Fsituation.example.com",
    });
    const [slow] = serviceToasts([svc("slow")]);
    expect(slow).toMatchObject({ level: "warn", title: "Situation is Slow", text: "situation.example.com" });
  });

  it("stays while the service is bad, and is gone once it is Online again: no toast for a recovery", () => {
    expect(serviceToasts([svc("down", "502")])).toHaveLength(1);
    expect(serviceToasts([svc("slow")])).toHaveLength(1);
    expect(serviceToasts([svc("online")])).toEqual([]);
  });
});

describe("a network toast", () => {
  it("names a machine's ports open to the internet, once each, and none for the local network or the tailnet", () => {
    const [t] = networkToasts([
      vps([
        ["tcp", 22, "internet"],
        ["tcp", 22, "internet"],
        ["udp", 5353, "internet"],
        ["tcp", 5000, "lan"],
        ["tcp", 11434, "tailnet"],
        ["tcp", 5432, "machine"],
        ["udp", 41641, "firewalled"],
      ]),
    ]);
    expect(t).toMatchObject({
      key: "network:vps",
      level: "error",
      title: "2 ports on vps open to the internet",
      text: "tcp 22, udp 5353",
      href: "#/network?to=ports%3Avps%3Ainternet",
    });
    expect(networkToasts([vps([["tcp", 5000, "lan"]])])).toEqual([]);
    expect(networkToasts([{ name: "laptop" }])).toEqual([]);
  });

  it("names the first six ports and counts the rest", () => {
    const ports = Array.from({ length: 9 }, (_, i) => ["udp", 40000 + i, "internet"] as [string, number, string]);
    expect(networkToasts([vps(ports)])[0].text).toBe(
      "udp 40000, udp 40001, udp 40002, udp 40003, udp 40004, udp 40005, and 3 more",
    );
  });

  it("is gone once no port on the machine is open to the internet", () => {
    expect(networkToasts([vps([["tcp", 22, "internet"]])])).toHaveLength(1);
    expect(networkToasts([vps([["tcp", 22, "machine"]])])).toEqual([]);
  });
});

describe("an SSH toast", () => {
  const ssh = (source: string, pw: boolean, root: boolean) => ({
    name: "vps",
    network: { sockets: [], ssh: { source, passwordauthentication: pw, permitrootlogin: root } },
  });
  it("shows when sshd really allows passwords or root, and never from the config file alone", () => {
    expect(sshToasts([ssh("sshd -T", true, true)])).toMatchObject([
      { key: "ssh:vps", level: "error", title: "SSH on vps allows password logins and root login" },
    ]);
    expect(sshToasts([ssh("sshd -T", false, false)])).toEqual([]);
    expect(sshToasts([ssh("/etc/ssh/sshd_config", true, true)])).toEqual([]);
  });
});

describe("the Network count in the sidebar", () => {
  it("counts the ports open to the internet across every machine, once each, and nothing else", () => {
    expect(
      internetPortCount([
        vps([
          ["tcp", 22, "internet"],
          ["tcp", 22, "internet"],
          ["udp", 5353, "internet"],
          ["tcp", 5000, "lan"],
        ]),
        { name: "laptop", network: { sockets: [{ proto: "tcp", port: 22, reach: "internet" }] } },
        { name: "mac" },
      ]),
    ).toBe(3);
    expect(internetPortCount(null)).toBe(0);
  });
});

describe("the alert sound", () => {
  it("is gone: no page code makes a sound", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const files = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? files(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
      });
    const loud = [...files("components"), ...files("lib"), ...files("app")].filter((f) =>
      /AudioContext|createOscillator|new Audio\(|newAlarms/.test(fs.readFileSync(f, "utf8")),
    );
    expect(loud).toEqual([]);
  });
});

describe("the stack", () => {
  it("puts errors first", () => {
    const all = [...serviceToasts([svc("slow")]), ...networkToasts([vps([["tcp", 22, "internet"]])])];
    expect(sortToasts(all).map((t) => t.level)).toEqual(["error", "warn"]);
  });
});

describe("the page change that scrolls to the top (collector#67 bug)", () => {
  it("is the same page with or without a query, so taking the query off scrolls nothing", async () => {
    const { pageOf } = await import("@/components/app");
    expect(pageOf("#/network?to=ports%3Avps%3Ainternet")).toBe(pageOf("#/network"));
    expect(pageOf("#/network")).not.toBe(pageOf("#/"));
    expect(pageOf("#/cron/buildbox/abc")).toBe("cron/buildbox/abc");
  });
});

describe("githubToasts", () => {
  const at = (s: number) => `t${s}`;
  const limit = (core: number, graphql = 0) => ({
    core: { used: core, limit: 5000, reset: 100 },
    graphql: { used: graphql, limit: 5000, reset: 200 },
  });
  it("raises an amber toast with Dismiss when the REST limit is used up, linked to its panel on the APIs page", () => {
    expect(githubToasts(limit(5000), at)).toEqual([
      {
        key: "github:core",
        state: "out",
        level: "warn",
        title: "GitHub REST limit used up",
        text: "0 of 5,000 left. Resets t100.",
        href: "#/apis?to=github-limit",
        dismissible: true,
      },
    ]);
  });
  it("raises it when under 500 are left, for REST and GraphQL alike", () => {
    const t = githubToasts(limit(4600, 4700), at);
    expect(t.map((x) => [x.key, x.state, x.title])).toEqual([
      ["github:core", "low", "GitHub REST limit nearly gone"],
      ["github:graphql", "low", "GitHub GraphQL limit nearly gone"],
    ]);
    expect(t[0].text).toBe("400 of 5,000 left. Resets t100.");
  });
  it("raises nothing with 500 or more left, or with no reading", () => {
    expect(githubToasts(limit(4500, 0), at)).toEqual([]);
    expect(githubToasts({ error: "gh failed" }, at)).toEqual([]);
    expect(githubToasts(undefined, at)).toEqual([]);
  });
});

const toast = (key: string): Toast => ({ key, level: "warn", title: key, text: "", href: "#/", state: key });

describe("a toast that goes away", () => {
  it("stays in its place, marked leaving, when the poll drops it", () => {
    const prev = withLeaving([], [toast("a"), toast("b"), toast("c")]);
    expect(withLeaving(prev, [toast("a"), toast("c")]).map((t) => [t.key, t.leaving])).toEqual([
      ["a", false],
      ["b", true],
      ["c", false],
    ]);
  });

  it("keeps the first one first when it leaves", () => {
    const prev = withLeaving([], [toast("a"), toast("b")]);
    expect(withLeaving(prev, [toast("b")]).map((t) => [t.key, t.leaving])).toEqual([
      ["a", true],
      ["b", false],
    ]);
  });

  it("is no longer leaving when it comes back mid-exit", () => {
    const leaving = withLeaving(withLeaving([], [toast("a")]), []);
    expect(leaving.map((t) => t.leaving)).toEqual([true]);
    expect(withLeaving(leaving, [toast("a")]).map((t) => t.leaving)).toEqual([false]);
  });

  it("fades and sinks back down through the bottom edge, with a transition a returning toast retargets", () => {
    const css = PAGE_CSS;
    const toastRule = css.slice(css.indexOf(".toast {"), css.indexOf("}", css.indexOf(".toast {")));
    expect(toastRule).toContain(`opacity ${ref(MOTION.enter)} ${ref(MOTION.easeOut)},`);
    expect(toastRule).toContain(`transform ${ref(MOTION.enter)} ${ref(MOTION.easeOut)};`);
    expect(css).toMatch(
      /\.toast\.leaving \{[^}]*opacity:\s*0;[^}]*transform:\s*translateY\(8px\);[^}]*pointer-events:\s*none/,
    );
    const leaving = css.slice(css.indexOf(".toast.leaving {"));
    expect(leaving.slice(0, leaving.indexOf("}"))).toContain(`transition-duration: ${ref(MOTION.fade)}`);
    expect(css).not.toMatch(/animation:\s*toast-in/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*?\.toast\.leaving \{\s*transform:\s*none/);
  });

  it("is dismissed on the click, so a cancelled fade never loses it, while leaving still plays the fade", () => {
    const src = readFileSync(path.join(process.cwd(), "components", "toasts.tsx"), "utf8");
    expect(src).toMatch(
      /onClick=\{\(\) => \(t\.acknowledges \? setAck\(t\.key, true\) : dismiss\(t\.key, t\.state\)\)\}/,
    );
    expect(src).not.toMatch(/dismissing/);
    expect(src).toMatch(/onTransitionEnd/);
    expect(src).toMatch(/propertyName !== "opacity" \|\| !t\.leaving\) return;/);
    expect(src).toMatch(/\{t\.leaving \? " leaving" : ""\}/);
  });
});
