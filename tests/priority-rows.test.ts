import { describe, expect, it } from "vitest";
import { type PriorityAction, type PrioritySourceRow, priorityRow, priorityRows, rowIdentity } from "@/lib/priority";
import { warnings } from "@/lib/server/warnings";

const NOW = Date.parse("2026-12-04T17:00:00Z") / 1000;
const daysAgo = (d: number) => new Date((NOW - d * 86_400) * 1000).toISOString();

const warning = (over: Partial<PrioritySourceRow> = {}): PrioritySourceRow => ({
  level: "warn",
  text: "a warning",
  group: "jobs",
  ...over,
});

const login = { machine: "workmac", provider: "nous", label: "Sign in to Nous" };
const tailscale = { kind: "post" as const, label: "Start Tailscale", post: "/api/tailscale" };

const actions: [string, PriorityAction][] = [
  ["login", { kind: "login", login }],
  ["post", tailscale],
  ["unblock", { kind: "debug", debug: { unblock: { repo: "example-org/abide", number: 42 } }, label: "Unblock" }],
  ["triage", { kind: "debug", debug: { triage: { repo: "example-org/abide", number: 43 } }, label: "Triage" }],
  ["leftover", { kind: "debug", debug: { leftover: { machine: "buildbox", repo: "beacon", card: 703 } } }],
  ["fixMain", { kind: "debug", debug: { fixMain: { machine: "buildbox", repo: "abide" } } }],
  ["debug", { kind: "debug", debug: { machine: "buildbox", id: "91" } }],
];

const triageCard = (n: number) => ({
  lane: "needs-triage",
  repo: "beacon",
  number: n,
  labels: ["crew-checked"],
});

const p0Card = (n: number) => ({
  lane: "ready-for-human",
  priority: "P0",
  repo: "situation",
  number: n,
  title: `P0 card ${n}`,
  url: `https://github.com/example-org/situation/issues/${n}`,
});

const weekCard = (n: number) => ({
  repo: "pointy",
  number: n,
  lane: "needs-info",
  title: `card ${n}`,
  url: `https://github.com/example-org/pointy/issues/${n}`,
  created: daysAgo(10),
});

describe("the Priority tasks row list", () => {
  it("carries a warning's hover tip onto its row, so the panel can show it", () => {
    const tip = {
      title: "workmac: main is red",
      text: "CI failed on main",
      facts: [["Repo", "collector"]] as [string, string][],
    };
    const { live } = priorityRows({ warnings: [warning({ tip })], now: NOW });
    expect(live[0].tip).toEqual(tip);
  });

  it("puts every source in the owner's group order, whatever order they arrive in", () => {
    const { live } = priorityRows({
      warnings: [warning({ group: "money", text: "Hosting renews in 2 days" })],
      waiting: [p0Card(1), triageCard(2)],
      weekCards: [weekCard(3)],
      inbox: [{ read: false }],
      now: NOW,
    });
    expect(live.map((row) => row.group)).toEqual(["p0", "triage", "money", "stale", "briefs"]);
    expect(live[0].text).toBe("P0: P0 card 1");
    expect(live[1].text).toBe("1 card needs triage");
    expect(live[2].text).toBe("Hosting renews in 2 days");
    expect(live[3].text).toBe("pointy#3 needs-info, 10 days on the board");
  });

  it("splits the acknowledged rows out of the live ones, and keeps the rest", () => {
    const { live, acknowledged } = priorityRows({
      warnings: [
        warning({ ack: { key: "job|1", next: null }, text: "a job failed" }),
        warning({ text: "another job failed", group: "jobs" }),
      ],
      acks: ["job|1"],
      ackTimes: { "job|1": NOW * 1000 - 60_000 },
      now: NOW,
    });
    expect(live.map((row) => row.text)).toEqual(["another job failed"]);
    expect(acknowledged.map((row) => row.text)).toEqual(["a job failed"]);
    expect(acknowledged[0].ack.key).toBe("job|1");
  });

  it("leaves an old acknowledgement out of both lists, since the panel shows today's only", () => {
    const { live, acknowledged } = priorityRows({
      warnings: [warning({ ack: { key: "job|1", next: null } })],
      acks: ["job|1"],
      ackTimes: { "job|1": NOW * 1000 - 48 * 3600_000 },
      now: NOW,
    });
    expect(live).toEqual([]);
    expect(acknowledged).toEqual([]);
  });

  it("gives a row the same view-transition name on both sides of the ack split", () => {
    const row = warning({ ack: { key: "job|1", next: null } });
    const before = priorityRows({ warnings: [row] }).live[0];
    const after = priorityRows({ warnings: [row], acks: ["job|1"], ackTimes: { "job|1": NOW * 1000 }, now: NOW })
      .acknowledged[0];
    expect(after.view).toBe(before.view);
    expect(after.view).toMatch(/^alert-[A-Za-z0-9_-]+$/);
  });

  it("gives every row a name of its own, so two rows that read the same still glide apart", () => {
    const { live } = priorityRows({ warnings: [warning({ text: "same" }), warning({ text: "same" })] });
    expect(new Set(live.map((row) => row.view)).size).toBe(2);
  });

  it("orders server warnings and browser-only sources under the one priority order", () => {
    const { live } = priorityRows({
      warnings: [warning({ group: "money", text: "renewal" }), warning({ group: "security", text: "open port" })],
      inbox: [{ read: false }],
      now: NOW,
    });
    expect(live.map((row) => row.group)).toEqual(["security", "money", "briefs"]);
  });

  it("builds a row's ack key and view name from one identity, different per source", () => {
    const a = rowIdentity("proposal", "p1", "follow-up");
    const b = rowIdentity("tickets", "p1", "follow-up");
    const rows = [priorityRow(warning(), a), priorityRow(warning({ text: "b" }), b)];
    expect(rows[0].ack?.key).toBe(a.key);
    expect(rows[1].ack?.key).toBe(b.key);
    expect(a.key).not.toBe(b.key);
    const { live } = priorityRows({ warnings: rows, mac: false });
    expect(live.map((row) => row.view)).toEqual([a.view, b.view]);
  });

  it("gives a late-start job warning its Debug and fix action on a Mac", () => {
    const due = new Date(Date.now() - 20 * 60_000).toISOString();
    const job = { id: "abc", name: "backup", enabled: true, last_status: "ok", next_run_at: due };
    const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;
    const w = warnings({ ...base, machines: [{ name: "workmac", local: true, jobs: [job] }] });
    const late = w.filter((row) => row.text.includes("didn't start"));
    expect(late).toHaveLength(1);
    expect(late[0].act).toEqual({ kind: "debug", debug: { machine: "workmac", id: "abc" } });
    const { live } = priorityRows({ warnings: w, mac: true });
    expect(live[0].action?.kind).toBe("debug");
  });
});

describe("the action a row carries", () => {
  for (const [kind, act] of actions) {
    it(`carries a ${kind} act on the Mac, and only its ack off the Mac`, () => {
      const onMac = priorityRows({ warnings: [warning({ act })], mac: true }).live[0];
      expect(onMac.action).toEqual(act);
      const offMac = priorityRows({ warnings: [warning({ act })], mac: false }).live[0];
      expect(offMac.action).toBeUndefined();
      const acked = warning({ act, ack: { key: "job|1", next: null } });
      expect(priorityRows({ warnings: [acked], mac: false }).live[0].action).toEqual({ kind: "ack", key: "job|1" });
    });
  }

  it("puts the post action ahead of debug on a failed job with the tailnet down", () => {
    const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;
    const job = {
      id: "abc",
      name: "backup",
      enabled: true,
      ssh_host: "buildbox",
      last_status: "error",
      last_error: "Script exited with code 4",
      last_run_at: "2026-12-04T16:00:00Z",
    };
    const down = warnings({ ...base, machines: [{ name: "workmac", local: true, tailscale: "Stopped", jobs: [job] }] });
    expect(down[0].act).toEqual(tailscale);
    const running = warnings({
      ...base,
      machines: [{ name: "workmac", local: true, tailscale: "Running", jobs: [job] }],
    });
    expect(running[0].act).toEqual({ kind: "debug", debug: { machine: "workmac", id: "abc" } });
  });

  it("offers only Acknowledge on a phone, since a phone cannot start a session there", () => {
    const { live } = priorityRows({
      warnings: [
        warning({ act: tailscale, ack: { key: "job|1", next: null } }),
        warning({ act: tailscale }),
        warning({ ack: { key: "job|2", next: null } }),
      ],
      mac: false,
    });
    expect(live.map((row) => row.action)).toEqual([
      { kind: "ack", key: "job|1" },
      undefined,
      { kind: "ack", key: "job|2" },
    ]);
  });

  it("keeps no act field on the row, only the action tag", () => {
    const { live } = priorityRows({
      warnings: [warning({ act: actions[2][1] })],
      mac: true,
    });
    expect(live[0]).not.toHaveProperty("act");
    expect(live[0].action).toEqual(actions[2][1]);
  });

  it("drops the row whose action was just clicked, until the panel reads state again", () => {
    const { live } = priorityRows({
      warnings: [warning({ act: tailscale, text: "workmac restarted" }), warning({ text: "a job failed" })],
      dismissed: { post: "/api/tailscale" },
      mac: true,
    });
    expect(live.map((row) => row.text)).toEqual(["a job failed"]);
  });
});
