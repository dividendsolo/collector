import { describe, expect, it } from "vitest";
import { priorityRows } from "@/lib/priority";
import { kimiReading, nousReading, nousTopup, renewsText } from "@/lib/server/ai";
import { perMonth, polarRevenue, stripeRevenue } from "@/lib/server/billing";
import { daysLeft, parseRdap, parseWhois } from "@/lib/server/domains";
import { parseEnv } from "@/lib/server/env";
import { actionsBilled, mergeMachines } from "@/lib/server/machines";
import { hostFromHeaders } from "@/lib/server/services";
import { gemsOf, near, stackChips } from "@/lib/server/stack";
import { cardText, sentences } from "@/lib/server/text";
import { readFeed } from "@/lib/server/vendors";
import { warnings } from "@/lib/server/warnings";
import { isRead, type MachineRecord, machineRecordSchema } from "@/lib/snapshot";
import { machineSnapshot } from "./fixtures/machine-snapshot";

describe("readFeed", () => {
  const at = Date.parse("2026-11-01T12:00:00Z");
  it("reads Statuspage incidents and a bare status indicator", () => {
    expect(
      readFeed(
        {
          page: {},
          incidents: [
            {
              name: "API errors",
              impact: "major",
              shortlink: "https://status.example.com/incidents/x",
              status: "investigating",
            },
            { name: "old", status: "resolved" },
          ],
        },
        "u",
      ),
    ).toEqual([{ name: "API errors", impact: "major", url: "https://status.example.com/incidents/x" }]);
    expect(readFeed({ page: {}, incidents: [], status: { indicator: "minor", description: "Slow" } }, "u")).toEqual([
      { name: "Slow", impact: "minor", url: "u" },
    ]);
  });
  it("keeps an incident's feed link only when it is a web address", () => {
    const link = (shortlink: string) =>
      readFeed(
        { page: {}, incidents: [{ name: "Incident", impact: "major", status: "investigating", shortlink }] },
        "https://status.example.com",
      )?.[0].url;
    for (const bad of ["javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,<b>x</b>", "/incidents/x"]) {
      expect([bad, link(bad)]).toEqual([bad, "https://status.example.com"]);
    }
    expect(link("http://status.example.com/incidents/y")).toBe("http://status.example.com/incidents/y");
  });
  it("marks an incident with no update in 7 days stale, with its dates, its regions and its components", () => {
    expect(
      readFeed(
        {
          page: {},
          incidents: [
            {
              name: "Impaired Cluster operations in AWS me-central-1 and AWS me-south-1",
              impact: "major",
              status: "monitoring",
              shortlink: "https://status.mongodb.com/incidents/x",
              created_at: "2026-09-03T16:44:43.835Z",
              updated_at: "2026-09-03T16:47:21.743Z",
              components: [{ name: "MongoDB Cloud" }],
              incident_updates: [{ body: "We are continuing to <b>monitor</b>." }],
            },
            {
              name: "Errors loading issues",
              impact: "minor",
              status: "investigating",
              shortlink: "https://www.githubstatus.com/incidents/y",
              created_at: "2026-10-31T20:00:00Z",
              updated_at: "2026-11-01T09:00:00Z",
              components: [{ name: "Issues" }],
            },
          ],
        },
        "u",
        at,
      ),
    ).toEqual([
      {
        name: "Errors loading issues",
        impact: "minor",
        url: "https://www.githubstatus.com/incidents/y",
        opened: "2026-10-31T20:00:00Z",
        updated: "2026-11-01T09:00:00Z",
        stale: false,
        where: ["Issues"],
      },
      {
        name: "Impaired Cluster operations in AWS me-central-1 and AWS me-south-1",
        impact: "major",
        url: "https://status.mongodb.com/incidents/x",
        opened: "2026-09-03T16:44:43.835Z",
        updated: "2026-09-03T16:47:21.743Z",
        stale: true,
        where: ["me-central-1", "me-south-1"],
      },
    ]);
  });
  it("is stale at exactly 7 days without an update, and fresh at 6", () => {
    const feed = (updated: string) => ({
      page: {},
      incidents: [{ name: "n", impact: "minor", status: "investigating", updated_at: updated }],
    });
    expect(readFeed(feed("2026-10-26T11:59:00Z"), "u", at)?.[0].stale).toBe(false);
    expect(readFeed(feed("2026-10-25T12:00:00Z"), "u", at)?.[0].stale).toBe(true);
  });
  it("names what the incident mentions: a cloud region from its own text, else its components", () => {
    expect(
      readFeed({ page: {}, incidents: [{ name: "Network issue in us-east-1", status: "monitoring" }] }, "u", at),
    ).toEqual([{ name: "Network issue in us-east-1", impact: "none", url: "u", where: ["us-east-1"] }]);
    expect(
      readFeed(
        { page: {}, incidents: [{ name: "Errors", status: "monitoring", components: [{ name: "API" }] }] },
        "u",
        at,
      ),
    ).toEqual([{ name: "Errors", impact: "none", url: "u", where: ["API"] }]);
  });
  it("reads Datadog, Better Stack, Stripe, X, and Google Cloud shapes", () => {
    expect(
      readFeed(
        {
          pageType: "x",
          components: [],
          incidents: [{ title: "Down", componentsAffected: [{ status: "major_outage" }] }],
        },
        "u",
      ),
    ).toEqual([{ name: "Down", url: "u", impact: "critical" }]);
    expect(readFeed({ data: { type: "status_page", attributes: { aggregate_state: "operational" } } }, "u")).toEqual(
      [],
    );
    expect(
      readFeed(
        {
          data: { type: "status_page", attributes: { aggregate_state: "degraded" } },
          included: [{ type: "status_page_resource", attributes: { public_name: "API", status: "downtime" } }],
        },
        "u",
      ),
    ).toEqual([{ name: "API: downtime", url: "u", impact: "major" }]);
    expect(readFeed({ largestatus: "up" }, "u")).toEqual([]);
    expect(readFeed({ largestatus: "degraded", message: "m" }, "u")).toEqual([
      { name: "m", url: "u", impact: "minor" },
    ]);
    expect(readFeed({ overall: "degraded" }, "u")).toEqual([{ name: "X API: degraded", url: "u", impact: "minor" }]);
    expect(
      readFeed(
        [
          { begin: "x", external_desc: "GCE", uri: "i/1", severity: "high" },
          { begin: "x", end: "y" },
        ],
        "u",
      ),
    ).toEqual([{ name: "GCE", url: "u/i/1", impact: "major" }]);
    expect(readFeed({ something: 1 }, "u")).toBeNull();
  });
  it("reads the dates and the places a Datadog page and a Google Cloud incident name", () => {
    expect(
      readFeed(
        {
          pageType: "x",
          components: [],
          incidents: [
            {
              title: "Down",
              componentsAffected: [{ status: "partial_outage", name: "Chat (/api/v1/chat/completions)" }],
              publishedDate: "2026-10-31T09:00:00Z",
              lastModifiedAt: "2026-11-01T09:00:00Z",
            },
          ],
        },
        "u",
        at,
      ),
    ).toEqual([
      {
        name: "Down",
        url: "u",
        impact: "major",
        opened: "2026-10-31T09:00:00Z",
        updated: "2026-11-01T09:00:00Z",
        stale: false,
        where: ["Chat (/api/v1/chat/completions)"],
      },
    ]);
    expect(
      readFeed(
        [
          {
            begin: "2026-10-30T09:00:00+00:00",
            modified: "2026-11-01T08:00:00+00:00",
            external_desc: "Degraded in us-central1",
            severity: "high",
            uri: "i/9",
            currently_affected_locations: [{ title: "Iowa (us-central1)" }],
            affected_products: [{ title: "Cloud Run" }],
          },
        ],
        "u",
        at,
      ),
    ).toEqual([
      {
        name: "Degraded in us-central1",
        url: "u/i/9",
        impact: "major",
        opened: "2026-10-30T09:00:00+00:00",
        updated: "2026-11-01T08:00:00+00:00",
        stale: false,
        where: ["Iowa (us-central1)"],
      },
    ]);
  });
});

describe("domains", () => {
  it("reads RDAP events and the registrar's vCard name", () => {
    const j = {
      events: [
        { eventAction: "registration", eventDate: "2020-01-02T00:00:00Z" },
        { eventAction: "expiration", eventDate: "2027-01-02T00:00:00Z" },
      ],
      entities: [
        {
          roles: ["registrar"],
          vcardArray: [
            "vcard",
            [
              ["version", {}, "text", "4.0"],
              ["fn", {}, "text", "Cloudflare, Inc."],
            ],
          ],
        },
      ],
    };
    expect(parseRdap(j)).toEqual({
      registered: true,
      registrar: "Cloudflare, Inc",
      expires: "2027-01-02",
      since: "2020-01-02",
    });
    expect(parseRdap({ events: [] })).toBeNull();
  });
  it("reads whois text", () => {
    expect(
      parseWhois(
        "Registry Expiry Date: 2027-03-04T00:00:00Z\nRegistrar: Example Registrar.\nCreation Date: 2019-05-06",
      ),
    ).toEqual({
      registered: true,
      registrar: "Example Registrar",
      expires: "2027-03-04",
      since: "2019-05-06",
    });
    expect(parseWhois("NOT FOUND")).toEqual({ registered: false });
    expect(parseWhois("Registrar: X")).toEqual({ error: "whois shows no expiry date" });
  });
  it("counts days left to local midnight, counting today", () => {
    const now = new Date(2026, 9, 21, 15, 0).getTime();
    expect(daysLeft("2026-10-22", now)).toBe(1);
    expect(daysLeft("2026-10-31", now)).toBe(10);
    expect(daysLeft(null, now)).toBeNull();
  });
});

describe("billing", () => {
  it("turns prices into monthly amounts", () => {
    expect(perMonth(1200, "year")).toBe(1);
    expect(perMonth(500, "month", 1)).toBe(5);
    expect(perMonth(500, "month", 3)).toBeCloseTo(5 / 3);
    expect(perMonth(500, "lifetime")).toBe(0);
  });
  it("counts Stripe subscriptions, paid charges, and Clerk term charges", () => {
    const now = 1_800_000_000;
    const subs = [
      { items: { data: [{ price: { unit_amount: 1000, recurring: { interval: "month" } }, quantity: 2 }] } },
    ];
    const charges = [
      {
        paid: true,
        status: "succeeded",
        amount: 12000,
        amount_refunded: 0,
        description: "Pro (annual)",
        created: now - 86400,
      },
      { paid: true, status: "succeeded", amount: 500, amount_refunded: 100, description: "one-off", created: now },
      { paid: false, status: "failed", amount: 999, created: now },
    ];
    expect(stripeRevenue(subs, charges, now)).toEqual({ mrr: 30, subscribers: 2, revenue: 124, payments: 2 });
  });
  it("counts Polar subscriptions and paid orders", () => {
    expect(
      polarRevenue(
        [{ amount: 1200, recurring_interval: "year" }],
        [
          { paid: true, total_amount: 1200, refunded_amount: 200 },
          { paid: false, total_amount: 5 },
        ],
      ),
    ).toEqual({ mrr: 1, subscribers: 1, revenue: 10, payments: 1 });
  });
});

describe("projects", () => {
  it("reads a service's platform off its own response headers", () => {
    expect(hostFromHeaders((n) => (n === "fly-request-id" ? "1" : null))).toBe("Fly.io");
    expect(hostFromHeaders(() => null)).toBeNull();
  });
  it("groups stack chips by category, in table order", () => {
    const paths = [
      "package.json",
      "tsconfig.json",
      "bun.lock",
      "web/package.json",
      "a/b/package.json",
      "components.json",
    ];
    expect(near(paths, "package.json")).toEqual(["package.json", "web/package.json"]);
    const chips = stackChips(
      paths,
      new Set(["next", "react", "@radix-ui/react-dialog", "stripe"]),
      gemsOf("gem 'rails'\n"),
      "Vercel",
    );
    expect(chips).toEqual([
      { category: "Language", items: ["TypeScript"] },
      { category: "Runtime", items: ["Bun"] },
      { category: "Framework", items: ["Next.js", "Rails", "React"] },
      { category: "UI", items: ["shadcn/ui", "Radix"] },
      { category: "Payments", items: ["Stripe"] },
      { category: "Hosting", items: ["Vercel"] },
    ]);
  });
});

describe("text", () => {
  it("keeps prose sentences only", () => {
    expect(
      sentences("# Head\n> quote\nForeman on laptop: **Built** it. See /a/b/c/d.\n- [ ] box\n- It costs $5. Done!"),
    ).toEqual(["Built it.", "Done!"]);
  });
  it("prefers the Agent Brief summary for a card", () => {
    expect(cardText("## Agent Brief\n**Summary:** Replace the server. Keep the look.\n## What\nOther.")).toBe(
      "Replace the server. Keep the look.",
    );
    expect(cardText("## What\nFix the bar. It is red.\n## Why\nNo.")).toBe("Fix the bar. It is red.");
  });
});

describe("env and AI", () => {
  it("parses .env lines", () => {
    expect(parseEnv("# c\nA=1\nB = \"two\"\nC='3'\nnot a pair\n")).toEqual({ A: "1", B: "two", C: "3" });
  });
  it("formats reset times and renewals in local time", () => {
    expect(renewsText(new Date(2026, 9, 30, 12).toISOString(), new Date(2026, 9, 21, 12))).toBe("in 9 days (Oct 30)");
  });
});

describe("warnings", () => {
  it("lists the rows in the owner's group order and tags each job with its machine and note", () => {
    const machines = [
      {
        name: "m1",
        jobs: [
          { name: "a", enabled: true, last_status: "error", last_error: "boom", script: "x.py", failure_streak: 2 },
          { name: "b", enabled: true, last_status: "ok", script: "x.py" },
        ],
      },
    ];
    const w = priorityRows({
      warnings: warnings({
        machines: machines as unknown as MachineRecord[],
        github: { graphql: { used: 4800, limit: 5000, reset: 0 } },
        cfg: { jobs: { a: "Does A" }, work_script: { label: "Foreman" } },
        services: [],
        domains: [{ name: "x.com", registered: true, days: 5, expires: "2026-10-26", registrar: "R", ssl_days: 40 }],
        ticketsError: "board down",
        x: { credits: { total: 2, free: 0, prepaid: 2, free_expires: null } },
        ai: [],
      }),
    }).live;
    expect(w.map((x) => x.group)).toEqual(["cant-work", "cant-work", "cant-work", "jobs", "money", "money"]);
    expect(w.find((x) => x.group === "jobs")?.text).toBe("A failed on m1: hover for the error");
    expect(w.some((x) => x.text.startsWith("2 routines on m1 start the same script: A, B"))).toBe(true);
    expect(machines[0].jobs[0]).toMatchObject({ machine: "m1", what: "Does A" });
  });
  it("says every routine that reads X stops when the X API credits run out", () => {
    const text = (total: number) =>
      warnings({
        machines: [],
        github: {},
        cfg: {},
        services: [],
        domains: [],
        ticketsError: null,
        x: { credits: { total, free: 0, prepaid: total, free_expires: null } },
        ai: [],
      }).map((x) => x.text);
    expect(text(0)).toEqual(["Every routine that reads X has stopped: the X API credits ran out"]);
    expect(text(2)).toEqual(["Every routine that reads X will stop soon: $2.00 of X API credits left"]);
    expect(text(20)).toEqual([]);
  });
  it("does not call two container services the same script, because one image can run both", () => {
    const machines = [
      {
        name: "workmac",
        jobs: [
          { name: "web", scheduler: "docker", enabled: true, last_status: "ok", script: "sure:stable" },
          { name: "worker", scheduler: "docker", enabled: true, last_status: "ok", script: "sure:stable" },
        ],
      },
    ];
    const w = warnings({
      machines: machines as unknown as MachineRecord[],
      github: {},
      cfg: {},
      services: [],
      domains: [],
      ticketsError: null,
      x: {},
      ai: [],
    });
    expect(w.some((x) => x.text.includes("same script"))).toBe(false);
  });
  it("raises a job on Priority tasks from its first failed run", () => {
    const at = (failure_streak: number) =>
      warnings({
        machines: [
          {
            name: "buildbox",
            jobs: [
              {
                name: "analytics-gsc-inspect",
                enabled: true,
                last_status: "error",
                last_error: "Script timed out after 3600s",
                failure_streak,
              },
            ],
          },
        ],
        github: {},
        cfg: {},
        services: [],
        domains: [],
        ticketsError: null,
        x: null,
        ai: [],
      } as never).filter((x) => x.group === "jobs");
    for (const streak of [1, 2])
      expect(at(streak).map((x) => x.text)).toEqual(["Analytics GSC inspect failed on buildbox: it timed out"]);
  });
  it("raises the GitHub REST limit in Needs attention, as it does GraphQL", () => {
    const w = warnings({
      machines: [],
      github: { core: { used: 5000, limit: 5000, reset: 0 }, graphql: { used: 10, limit: 5000, reset: 0 } },
      cfg: {},
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    } as never);
    expect(w.map((x) => [x.level, x.text])).toContainEqual(["error", "GitHub REST limit nearly gone: 0 of 5000 left"]);
  });
  it("raises open incidents only for vendors marked attention", () => {
    const inc = (name: string) => ({
      name,
      url: `https://${name}.example.com`,
      state: "minor",
      incidents: [{ name: "Errors loading issues", impact: "minor", url: "" }],
    });
    const w = warnings({
      machines: [],
      github: {},
      cfg: {
        vendors: [
          { name: "GitHub", url: "", attention: true },
          { name: "OpenAI", url: "" },
        ],
      },
      services: [],
      domains: [],
      ticketsError: null,
      vendors: [inc("GitHub"), inc("OpenAI")],
      x: null,
      ai: [],
    });
    expect(w.map((x) => x.text)).toEqual(["GitHub incident: Errors loading issues (minor)"]);
  });
  it("shows a host-broken marker as a row with the repo, the host and the marker's line", () => {
    const w = warnings({
      machines: [
        { name: "laptop", host_broken: [{ repo: "collector", line: "bun run build: base 7f3a2b1" }] },
      ] as unknown as MachineRecord[],
      github: {},
      cfg: {},
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    });
    expect(w).toEqual([
      {
        group: "cant-work",
        level: "error",
        text: "laptop can't build collector cards: main's build fails",
        tip: {
          title: "laptop can't build collector cards: main's build fails",
          text: "Before laptop builds a card, it runs main's checks. They fail, so laptop builds no collector cards until they pass again.",
          facts: [["Commit", "7f3a2b1"]],
        },
        act: { kind: "debug", debug: { fixMain: { machine: "laptop", repo: "collector" } } },
      },
    ]);
  });
  it("names the error from the failure log when there is one (the owner, 2026-11-11: 'not a great error')", () => {
    const w = warnings({
      machines: [
        {
          name: "buildbox",
          host_broken: [
            {
              repo: "quarry",
              line: "ci: base 37f16da67b6a54130d1645b8f6061dfa40468096",
              error: "Error: Cannot find module '/home/user/code/quarry/.worktrees/base-37f16da67b6a/test'",
            },
          ],
        },
      ] as unknown as MachineRecord[],
      github: {},
      cfg: {},
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    });
    expect(w[0].tip?.facts).toContainEqual(["Error", "Error: Cannot find module 'test'"]);
  });
  it("shows no host-broken row without a marker", () => {
    const w = warnings({
      machines: [{ name: "laptop" }, { name: "vps", host_broken: [] }] as unknown as MachineRecord[],
      github: {},
      cfg: {},
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    });
    expect(w).toEqual([]);
  });
  const netWarnings = (machines: unknown[]) =>
    warnings({
      machines: machines as unknown as MachineRecord[],
      github: {},
      cfg: {},
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    });
  const port = (p: number, reach: string, proto = "tcp") => ({
    proto,
    port: p,
    addresses: ["0.0.0.0"],
    process: null,
    pid: null,
    reach,
    tailnet: reach === "internet" || reach === "lan",
  });
  it("puts a machine's ports open to the internet in one error row, and the two sshd settings (collector#65)", () => {
    const network = {
      networks: { lan: [], internet: ["203.0.113.5"], tailnet: null },
      sockets: [port(5432, "internet"), port(5353, "internet", "udp"), port(8080, "machine"), port(49375, "tailnet")],
      ssh: { source: "sshd -T", passwordauthentication: true, permitrootlogin: true },
    };
    expect(netWarnings([{ name: "vps", network }]).map((x) => [x.level, x.text])).toEqual([
      ["error", "2 ports on vps are open to anyone on the internet: tcp 5432, udp 5353"],
      ["error", "SSH on vps: password authentication is on"],
      ["error", "SSH on vps: root login is on"],
    ]);
    const fromFile = { ...network, ssh: { ...network.ssh, source: "/etc/ssh/sshd_config" } };
    expect(netWarnings([{ name: "vps", network: fromFile }]).map((x) => x.text)).toEqual([
      "2 ports on vps are open to anyone on the internet: tcp 5432, udp 5353",
    ]);
  });
  it("warns about the internet's ports only, never the local network's (collector#65)", () => {
    const network = {
      networks: { lan: ["192.168.1.0/24"], internet: [], tailnet: "100.64.0.9" },
      sockets: [port(7000, "lan"), port(5000, "lan"), port(22, "internet"), port(4000, "machine")],
      ssh: null,
    };
    expect(netWarnings([{ name: "laptop", network }]).map((x) => [x.level, x.text])).toEqual([
      ["error", "1 port on laptop is open to anyone on the internet: tcp 22"],
    ]);
  });
  it("names the first ten ports and counts the rest, so one busy machine cannot bury the panel (collector#65)", () => {
    const sockets = Array.from({ length: 13 }, (_, i) => port(5000 + i, "internet", "udp"));
    expect(netWarnings([{ name: "vps", network: { networks: {}, sockets, ssh: null } }])).toEqual([
      {
        group: "security",
        level: "error",
        text: "13 ports on vps are open to anyone on the internet: udp 5000, udp 5001, udp 5002, udp 5003, udp 5004, udp 5005, udp 5006, udp 5007, udp 5008, udp 5009, and 3 more (see the Network page)",
        parts: {
          fact: "13 ports on vps are open to anyone on the internet: udp 5000, udp 5001, udp 5002, udp 5003, udp 5004, udp 5005, udp 5006, udp 5007, udp 5008, udp 5009, and 3 more (see the Network page)",
        },
      },
    ]);
  });
  it("alarms on nothing when every port is the machine's or its tailnet's, or when there is no network read (collector#65)", () => {
    const network = {
      networks: { lan: [], internet: ["203.0.113.5"], tailnet: "100.64.0.10" },
      sockets: [port(5432, "machine"), port(11434, "tailnet")],
      ssh: { source: "sshd -T", passwordauthentication: false, permitrootlogin: false },
    };
    expect(netWarnings([{ name: "vps", network }, { name: "laptop" }])).toEqual([]);
  });
  it("says nothing about a machine's connections: a process or a destination never seen before is no row (collector#75)", () => {
    const connections = [
      {
        proto: "tcp",
        address: "198.51.100.1",
        port: 443,
        process: "curl",
        pid: "1",
        bytes_sent: 0,
        bytes_received: 0,
        host: "downloads.example.com",
      },
      {
        proto: "tcp",
        address: "203.0.113.9",
        port: 443,
        process: "nc",
        pid: "9",
        bytes_sent: 0,
        bytes_received: 0,
        host: "drop.example.net",
      },
    ];
    const marks = [
      {
        id: "process:nc",
        kind: "process",
        process: "nc",
        pid: "9",
        host: "drop.example.net",
        address: "203.0.113.9",
        port: 443,
        bytes: null,
        at: 1,
      },
      {
        id: "destination:curl:example.net",
        kind: "destination",
        process: "curl",
        pid: "9",
        host: "drop.example.net",
        address: "203.0.113.9",
        port: 443,
        bytes: null,
        at: 1,
      },
    ];
    const network = { networks: { lan: [], internet: [], tailnet: null }, sockets: [], ssh: null, connections, marks };
    expect(netWarnings([{ name: "buildbox", network }])).toEqual([]);
    expect(netWarnings([{ name: "buildbox", network: { ...network, marks: [] } }])).toEqual([]);
  });
  it("puts the month's Actions bill on the right of the Actions row", () => {
    const w = warnings({
      machines: [],
      github: { actions: { used: 2100, limit: 2000, billed: 0.51 } },
      cfg: {},
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    });
    expect(w).toEqual([
      {
        group: "money",
        level: "error",
        text: "GitHub Actions: 2,100 of 2,000 included minutes used this month (each extra minute is billed)",
        url: "https://github.com/settings/billing",
        aside: "$0.51 billed",
      },
    ]);
  });
  it("says $0.00 billed on the Actions row when nothing is billed yet, and sets no other row's aside", () => {
    const w = priorityRows({
      warnings: warnings({
        machines: [],
        github: { actions: { used: 1900, limit: 2000 } },
        cfg: {},
        services: [],
        domains: [],
        ticketsError: "board down",
        x: null,
        ai: [],
      }),
    }).live;
    expect(w.map((x) => [x.level, x.aside])).toEqual([
      ["warn", undefined],
      ["warn", "$0.00 billed"],
    ]);
  });
});

describe("actionsBilled", () => {
  it("sums netAmount over the Actions items of a usage report and leaves other products out", () => {
    expect(
      actionsBilled({
        usageItems: [
          { product: "Actions", sku: "actions_linux", unitType: "minutes", grossQuantity: 1000, netAmount: 8 },
          { product: "Actions", sku: "actions_macos", unitType: "minutes", grossQuantity: 70, netAmount: 0.51 },
          { product: "Packages", sku: "packages_storage", unitType: "gigabyte-hours", netAmount: 3.2 },
        ],
      }),
    ).toBe(8.51);
  });
  it("is zero for a report with no Actions items, for an empty report, and for no report at all", () => {
    expect(actionsBilled({ usageItems: [{ product: "Copilot", netAmount: 12 }] })).toBe(0);
    expect(actionsBilled({ usageItems: [] })).toBe(0);
    expect(actionsBilled(undefined)).toBe(0);
  });
});

describe("a machine whose read fails keeps its last good read, marked stale (card #41)", () => {
  const buildbox = {
    ...machineSnapshot({
      running: [{ repo: "dividend-solo", kind: "agent", card: 140, type: "build", name: null, seconds: 60 }],
    }),
    name: "buildbox",
    local: false,
    error: null,
  };
  const workmac = { ...machineSnapshot({ host: "workmac" }), name: "workmac", local: true, error: null };
  const down = (error: string) => ({ name: "buildbox", local: false, error });
  it("stamps every good read with its time", () => {
    expect(mergeMachines(undefined, [buildbox], 100)).toEqual([{ ...buildbox, read_at: 100, stale: false }]);
  });
  it("keeps the last good read, with the error and its own time, when a read fails", () => {
    const prev = mergeMachines(undefined, [buildbox, workmac], 100);
    const next = mergeMachines(prev, [down("timed out after 20 s"), workmac], 400);
    expect(next[0]).toEqual({ ...buildbox, error: "timed out after 20 s", read_at: 100, stale: true });
    expect(next[1]).toEqual({ ...workmac, read_at: 400, stale: false });
    expect(mergeMachines(next, [down("exit 255")], 700)[0]).toMatchObject({ read_at: 100, stale: true });
  });
  it("says a machine never read is stale, with no read time", () => {
    expect(mergeMachines(undefined, [down("exit 255")], 100)).toEqual([
      { name: "buildbox", local: false, error: "exit 255", read_at: null, stale: true },
    ]);
  });
  it("gives a record the machine type holds, for a failed first read and a failed later read (card #651)", () => {
    const first = mergeMachines(undefined, [down("ssh: connect to host buildbox port 22")], 100);
    const later = mergeMachines(mergeMachines(undefined, [buildbox], 100), [down("exit 255")], 400);
    for (const m of [...first, ...later]) expect(machineRecordSchema.safeParse(m).error?.issues ?? []).toEqual([]);
    expect(isRead(first[0])).toBe(false);
    expect(isRead(later[0])).toBe(true);
  });
  it("refuses a never-read record that claims snapshot keys, and a read record without them", () => {
    const never = { name: "buildbox", local: false, error: "exit 255", read_at: null, stale: true };
    expect(machineRecordSchema.safeParse({ ...never, jobs: [] }).success).toBe(false);
    expect(machineRecordSchema.safeParse({ ...never, read_at: 100 }).success).toBe(false);
  });
});

describe("nousTopup", () => {
  it("reads the balance as the share of the current $25 top-up used", () => {
    expect(nousTopup(15.35)).toMatchObject({ label: "Top-up ($25)", used: 39, left: "$15.35 of $25 left" });
  });
  it("shows the whole balance left, with no top-ups waiting", () => {
    expect(nousTopup(25.071492236524648)).toMatchObject({ used: 0, left: "$25.07 of $25 left" });
    expect(nousTopup(40)).toMatchObject({ used: 0, left: "$40.00 of $25 left" });
  });
  it("shows a spent top-up as 100% used", () => {
    expect(nousTopup(0)).toMatchObject({ used: 100, left: "$0.00 of $25 left" });
  });
});

describe("nousReading", () => {
  const gauge = (id: string, label: string, used: number, at: number) => ({
    id,
    scope: "all",
    label,
    used_bp: used,
    resets_at_ms: at,
  });
  const day = 1794585910086;
  const week = 1795104310086;
  const month = 1795183622000;
  const portal = {
    logged_in: true,
    plan: "Hermes Plus",
    usable: 25.071492236524648,
    monthly: 0,
    charge: 20,
    plan_left: 0,
    topup: 25.071492236524648,
    renews: "2026-11-20T14:07:02.000Z",
    usage_window: {
      gauges: [
        gauge("day", "Today", 6549, day),
        gauge("week", "This week", 1868, week),
        gauge("month", "This month", 622, month),
      ],
      keep_going_on_credits: false,
    },
  };
  it("shows the portal's three limits and the top-up, and no plan bar at 0 plan credits", () => {
    const r = nousReading(portal);
    expect(r.plan).toBe("Hermes Plus ($20/month)");
    expect(r.windows).toEqual([
      { label: "Today", limit: true, used: 65, resets: new Date(day).toISOString() },
      { label: "This week", limit: true, used: 18, resets: new Date(week).toISOString() },
      { label: "This month", limit: true, used: 6, resets: new Date(month).toISOString() },
      { label: "Top-up ($25)", used: 0, resets: null, left: "$25.07 of $25 left" },
    ]);
    expect(r.windows?.some((w) => w.label.startsWith("Plan"))).toBe(false);
    expect(r.detail).toBe("Past a limit, Hermes waits for the reset; the top-up is not used.");
    expect(r.low).toBe(false);
    expect(r.out).toBe(false);
  });
  it("keeps the plan bar while the plan still has credits", () => {
    const r = nousReading({ ...portal, monthly: 100, plan_left: 40 });
    expect(r.windows?.[0]).toMatchObject({ label: "Plan ($20/month)", used: 60, resets: portal.renews });
    expect(r.windows?.length).toBe(5);
  });
  it("reads a gauge at 90% or more as low", () => {
    const r = nousReading({
      ...portal,
      usage_window: { ...portal.usage_window, gauges: [gauge("day", "Today", 9200, day)] },
    });
    expect(r.low).toBe(true);
    expect(r.out).toBe(false);
  });
  it("reads a limit used up with keep-going off as out, and not with it on", () => {
    const gauges = [gauge("day", "Today", 10000, day)];
    const off = nousReading({ ...portal, usage_window: { gauges, keep_going_on_credits: false } });
    expect(off.out).toBe(true);
    const on = nousReading({ ...portal, usage_window: { gauges, keep_going_on_credits: true } });
    expect(on.out).toBe(false);
    expect(on.detail).toBe("Past a limit, Hermes keeps going on the top-up.");
  });
  it("reads an older payload with no usage_window as the top-up alone", () => {
    const r = nousReading({ ...portal, usage_window: undefined });
    expect(r.windows).toEqual([{ label: "Top-up ($25)", used: 0, resets: null, left: "$25.07 of $25 left" }]);
    expect(r.detail).toBeUndefined();
  });
  it("reads an unplaceable reset time as no reset", () => {
    const r = nousReading({
      ...portal,
      usage_window: {
        gauges: [{ ...gauge("day", "Today", 6549, day), resets_at_ms: 1e300 }],
        keep_going_on_credits: false,
      },
    });
    expect(r.windows?.[0]).toMatchObject({ label: "Today", limit: true, used: 65, resets: null });
  });
});

describe("kimiReading", () => {
  it("reads the 5-hour and 7-day limits from Kimi's usage endpoint", () => {
    const r = kimiReading({
      usages: {
        limit_5h: { used_ratio: 1, reset_time: "2026-11-09T23:48:05Z" },
        limit_7d: { used_ratio: 0.8449, reset_time: "2026-11-13T18:48:05Z" },
      },
    });
    expect(r).toMatchObject({
      plan: "Coding plan",
      left: "0%",
      detail: "of this 5-hour window, 16% of the week",
      low: true,
    });
    expect(r.windows).toEqual([
      { label: "5-hour window", used: 100, resets: "2026-11-09T23:48:05Z" },
      { label: "Week", used: 84, resets: "2026-11-13T18:48:05Z" },
    ]);
    expect(kimiReading({})).toEqual({ note: "Kimi returned no plan" });
  });
});
