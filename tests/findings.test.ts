import { describe, expect, it } from "vitest";
import { securityChecks } from "@/lib/checks";
import { aiPlanFindings, GITHUB_LOW, githubLimitFindings, portsFinding, sshFinding } from "@/lib/findings";
import { warnings } from "@/lib/server/warnings";
import { githubToasts, networkToasts, sshToasts } from "@/lib/toasts";

const port = (p: number, reach: string, proto = "tcp") => ({
  proto,
  port: p,
  addresses: ["0.0.0.0"],
  process: null,
  pid: null,
  reach,
  tailnet: reach === "internet" || reach === "lan",
});

const base = {
  github: {},
  cfg: {},
  services: [],
  domains: [],
  ticketsError: null,
  x: null,
  ai: [],
  machines: [],
} as never;

describe("one finding for a machine's open ports", () => {
  const sockets = [
    ...Array.from({ length: 12 }, (_, i) => port(5000 + i, "internet", "udp")),
    port(5000, "internet", "udp"),
    port(7000, "lan"),
  ];
  const network = { networks: { lan: [], internet: [], tailnet: null }, sockets, ssh: null };

  it("dedupes and sorts the internet-reachable ports into one finding", () => {
    const found = portsFinding("vps", network);
    expect(found?.key).toBe("ports:vps");
    expect(found?.count).toBe(12);
    expect(found?.ports).toHaveLength(12);
    expect(found?.ports[0]).toBe("udp 5000");
  });

  it("states the same count in the warnings row, the network toast and the security check", () => {
    const [row] = warnings({ ...(base as object), machines: [{ name: "vps", network }] } as never).filter(
      (r) => r.group === "security",
    );
    expect(row.text).toContain("12 ports on vps are open to anyone on the internet");
    const [toast] = networkToasts([{ name: "vps", network }]);
    expect(toast.title).toBe("12 ports on vps open to the internet");
    const check = securityChecks("vps", network, false).find((c) => c.id === "check:vps:internet");
    expect(check?.problem).toBe("12 ports are open to the internet");
  });

  it("gives no finding for a machine with no internet-reachable port", () => {
    expect(portsFinding("vps", { sockets: [port(7000, "lan"), port(22, "tailnet")] })).toBeNull();
    expect(portsFinding("vps", { sockets: [] })).toBeNull();
    expect(portsFinding("vps", null)).toBeNull();
  });
});

describe("one threshold for a GitHub limit", () => {
  const limit = (left: number) => ({
    core: { used: 5000 - left, limit: 5000, reset: 100 },
    graphql: { used: 5000 - left, limit: 5000, reset: 200 },
  });

  it("exports the one threshold", () => {
    expect(GITHUB_LOW).toBe(500);
  });

  it("is not low with 501 left and low with 499 left, in the toast and the warnings row", () => {
    const high = limit(501);
    expect(githubLimitFindings(high).map((f) => [f.key, f.low])).toEqual([
      ["github:core", false],
      ["github:graphql", false],
    ]);
    expect(githubToasts(high, (s) => `t${s}`)).toEqual([]);
    const highWarnings = warnings({ ...(base as object), github: high } as never);
    expect(highWarnings.filter((r) => r.text.startsWith("GitHub"))).toEqual([]);

    const low = limit(499);
    expect(githubLimitFindings(low).map((f) => [f.key, f.low])).toEqual([
      ["github:core", true],
      ["github:graphql", true],
    ]);
    expect(githubToasts(low, (s) => `t${s}`).map((t) => [t.key, t.state])).toEqual([
      ["github:core", "low"],
      ["github:graphql", "low"],
    ]);
    const lowWarnings = warnings({ ...(base as object), github: low } as never);
    expect(lowWarnings.filter((r) => r.text.startsWith("GitHub")).map((r) => r.text)).toEqual([
      "GitHub REST limit nearly gone: 499 of 5000 left",
      "GitHub GraphQL limit nearly gone: 499 of 5000 left",
    ]);
  });
});

describe("one finding for sshd's two flags", () => {
  it("gives one ssh finding with the flag that is on, and none from the config file alone", () => {
    const net = {
      sockets: [],
      ssh: { source: "sshd -T", passwordauthentication: true, permitrootlogin: false },
    };
    const found = sshFinding("vps", net);
    expect(found).toEqual({
      key: "ssh:vps",
      kind: "ssh",
      machine: "vps",
      flags: ["passwordauthentication"],
    });
    expect(sshToasts([{ name: "vps", network: net }]).map((t) => t.key)).toEqual(["ssh:vps"]);
    const rows = warnings({ ...(base as object), machines: [{ name: "vps", network: net }] } as never).filter(
      (r) => r.group === "security",
    );
    expect(rows.map((r) => r.text)).toEqual(["SSH on vps: password authentication is on"]);
    expect(
      sshFinding("vps", {
        ssh: { source: "/etc/ssh/sshd_config", passwordauthentication: true, permitrootlogin: true },
      }),
    ).toBeNull();
  });

  it("gives a finding with no flags when both are off, and no toast or row", () => {
    const net = {
      sockets: [],
      ssh: { source: "sshd -T", passwordauthentication: false, permitrootlogin: false },
    };
    expect(sshFinding("vps", net)?.flags).toEqual([]);
    expect(sshToasts([{ name: "vps", network: net }])).toEqual([]);
    const rows = warnings({ ...(base as object), machines: [{ name: "vps", network: net }] } as never);
    expect(rows).toEqual([]);
  });
});

describe("one finding per AI plan", () => {
  it("keeps the row's key and values", () => {
    const found = aiPlanFindings([
      { provider: "nous", low: true, out: false, left: "$4.00", windows: [], link: "https://ai.example" },
    ]);
    expect(found).toEqual([
      {
        key: "ai:nous",
        kind: "ai",
        provider: "nous",
        low: true,
        out: false,
        left: "$4.00",
        windows: [],
        link: "https://ai.example",
        waits: false,
      },
    ]);
  });
});
