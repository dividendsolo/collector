import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Lead, leadProposal } from "@/lib/lead-proposal";
import { editProposalSchema, proposalRecord } from "@/lib/proposal-schema";
import type { Proposal } from "@/lib/proposals";
import { noticeToasts } from "@/lib/toasts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-leads-"));
const before = { config: process.env.COLLECTOR_CONFIG, notices: process.env.COLLECTOR_NOTICES_DIR };
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
process.env.COLLECTOR_NOTICES_DIR = path.join(dir, "notices");

const CONFIG = path.join(dir, "config.json");
const PROPOSALS = path.join(dir, "proposals.json");
const NOTICES = path.join(dir, "notices", "proposals.jsonl");
const MARK = () => path.join(dir, "leads-synced.json");
const SINCE = "2026-12-01T00:00:00.000Z";

let leads: typeof import("@/lib/server/leads");
let proposals: typeof import("@/lib/server/proposals");
let configServer: typeof import("@/lib/server/config");

const lead = (over: Partial<Lead> = {}): Lead => ({
  id: "6f1a1c62-4d1c-4f4a-9d1b-4b1a1b6f6c1e",
  name: "Ada Byron",
  email: "ada@example.com",
  message: "Tier: Verifier Droid ($1,500)\n\nPlease fix our checkout before the launch.",
  at: "2026-12-15T15:04:05.000Z",
  project: "web-app",
  budget: "1k-5k",
  decider: "my-company",
  deadline: "2027-01-15",
  ...over,
});

const TIERS = { "Triage Droid": 500, "Smuggler's Two Cents": 750, "Verifier Droid": 1500 };

const SIX_TIERS = {
  "Triage Droid": 500,
  "Builder Droid": 500,
  "Reviewer Droid": 750,
  "Verifier Droid": 1500,
  "Smuggler's Two Cents": 750,
  "Your Own Droid Crew": 15000,
};

const synced = (rows: Lead[]) => leads.syncLeads(async () => rows);
const kept = () => proposals.listProposals() as Promise<Proposal[]>;

const noticeLines = (): { key: string; level: string; text: string; href: string; at: string }[] =>
  fs.existsSync(NOTICES)
    ? fs
        .readFileSync(NOTICES, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
    : [];

beforeAll(async () => {
  leads = await import("@/lib/server/leads");
  proposals = await import("@/lib/server/proposals");
  configServer = await import("@/lib/server/config");
});

beforeEach(() => {
  fs.rmSync(PROPOSALS, { force: true });
  fs.rmSync(path.join(dir, "notices"), { recursive: true, force: true });
  fs.writeFileSync(MARK(), JSON.stringify({ since: SINCE }));
});

afterAll(() => {
  const restore = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  restore("COLLECTOR_CONFIG", before.config);
  restore("COLLECTOR_NOTICES_DIR", before.notices);
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("a Work with me request becomes a proposal (collector#630)", () => {
  it("adds one draft proposal: the visitor, the tier and its price, the message and the email", async () => {
    const added = await synced([lead()]);
    expect(added).toHaveLength(1);

    const [one] = await kept();
    expect(proposalRecord.safeParse(one).success).toBe(true);
    expect(one).toMatchObject({
      client: "Ada Byron",
      title: "Verifier Droid",
      amount: 1500,
      currency: "USD",
      status: "draft",
      sent_at: "2026-12-15",
      decided_at: null,
      inquiry_at: "2026-12-15",
      lead_id: lead().id,
      email: "ada@example.com",
      what: "web-app",
      budget: "1k-5k",
      decides: "my-company",
      live_by: "2027-01-15",
    });
    expect(one.notes).toContain("ada@example.com");
    expect(one.notes).toContain("Please fix our checkout before the launch.");
    expect(one.notes).not.toContain("Tier:");
  });

  it("prices a named tier from config, 0 with no tier_prices key, and the message price over the config", async () => {
    configServer.writeConfig({ tier_prices: SIX_TIERS });
    await synced([
      lead({ id: "tier-1", at: "2026-12-16T15:04:05.000Z", message: "Tier: Builder Droid\n\nLook at this." }),
    ]);
    expect((await kept()).find((row) => row.lead_id === "tier-1")?.amount).toBe(500);

    fs.rmSync(CONFIG, { force: true });
    await synced([
      lead({ id: "tier-2", at: "2026-12-17T15:04:05.000Z", message: "Tier: Builder Droid\n\nLook at this." }),
    ]);
    expect((await kept()).find((row) => row.lead_id === "tier-2")?.amount).toBe(0);

    configServer.writeConfig({ tier_prices: SIX_TIERS });
    await synced([
      lead({ id: "tier-3", at: "2026-12-18T15:04:05.000Z", message: "Tier: Builder Droid ($900)\n\nLook at this." }),
    ]);
    expect((await kept()).find((row) => row.lead_id === "tier-3")?.amount).toBe(900);
    fs.rmSync(CONFIG, { force: true });
  });

  it("adds it once, however many times the sync runs, and keeps what it carries through an edit", async () => {
    await synced([lead()]);
    await synced([lead()]);
    expect(await kept()).toHaveLength(1);

    const [one] = await kept();
    const parsed = editProposalSchema.parse({
      id: one.id,
      client: one.client,
      title: "Verifier Droid, agreed scope",
      amount: one.amount,
      currency: one.currency,
      status: "pending",
      sent_at: one.sent_at,
      decided_at: null,
      inquiry_at: null,
      notes: one.notes,
    });
    const { id, ...input } = parsed;
    await proposals.editProposal(id, input);
    await synced([lead()]);

    const [after] = await kept();
    expect(await kept()).toHaveLength(1);
    expect(after).toMatchObject({
      lead_id: lead().id,
      status: "pending",
      what: "web-app",
      budget: "1k-5k",
      decides: "my-company",
      live_by: "2027-01-15",
    });
  });

  it("takes the visitor's email as the client's, and none for an address the rule refuses", async () => {
    await synced([
      lead({ id: "6f1a-1" }),
      lead({ id: "6f1a-2", name: "Bob", email: "bob at example", message: "Tier: Triage Droid ($500)" }),
    ]);
    const rows = await kept();
    expect(rows.find((row) => row.lead_id === "6f1a-1")?.email).toBe("ada@example.com");
    expect(rows.find((row) => row.lead_id === "6f1a-2")?.email).toBeNull();
  });

  it("imports nothing the site already held when Collector first starts, and marks the newest of those", async () => {
    fs.rmSync(MARK(), { force: true });

    const added = await synced([lead()]);

    expect(added).toEqual([]);
    expect(await kept()).toEqual([]);
    const mark = JSON.parse(fs.readFileSync(MARK(), "utf8"));
    expect(mark.since).toBe(lead().at);
  });

  it("waits 30 minutes between reads, so the site's database can sleep", () => {
    expect(leads.LEADS_EVERY_S).toBe(1800);
  });

  it("reads through a client the page's own server has, not a Bun global it does not", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "lib/server/leads.ts"), "utf8");
    expect(source).not.toMatch(/\bBun\s*\./);
    expect(source).toMatch(/from "postgres"/);
  });

  it("changes nothing and says one line when the read fails, and leaves the rows it holds alone", async () => {
    await synced([lead()]);
    const held = await kept();

    const added = await leads.syncLeads(async () => {
      throw new Error("no route to host");
    });

    expect(added).toEqual([]);
    expect(await kept()).toEqual(held);
    expect(leads.leadsWhy()).toContain("no route to host");
  });

  it("raises one notice per new proposal, and the notice links to the Proposals page", async () => {
    await synced([lead()]);
    await synced([lead()]);
    const lines = noticeLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: "info",
      text: "New proposal: Ada Byron, Verifier Droid",
      href: "#/proposals",
    });

    const [toast] = noticeToasts([
      {
        name: "buildbox",
        notices: [{ key: lines[0].key, level: lines[0].level, text: lines[0].text, href: lines[0].href }],
      },
    ]);
    expect(toast.href).toBe("#/proposals");
    expect(toast.title).toBe("New proposal: Ada Byron, Verifier Droid");
  });

  it("writes the notice on the host, so the container never mounts the notices folder read-write", () => {
    const was = process.env.COLLECTOR_LOCAL_SSH;
    process.env.COLLECTOR_LOCAL_SSH = "collector@host.docker.internal";
    try {
      const cmd = leads.noticeCommand(leads.noticeLine(leadProposal(lead(), TIERS)));
      expect(cmd[0]).toBe("ssh");
      expect(cmd).toContain("collector@host.docker.internal");
      expect(cmd.join(" ")).toContain("mkdir -p ~/.hermes/notices");
      expect(cmd.join(" ")).toContain(">> ~/.hermes/notices/proposals.jsonl");
      expect(cmd.join(" ")).toContain("New proposal: Ada Byron, Verifier Droid");
      expect(cmd.join(" ")).toContain("#/proposals");
    } finally {
      if (was === undefined) delete process.env.COLLECTOR_LOCAL_SSH;
      else process.env.COLLECTOR_LOCAL_SSH = was;
    }
  });
});

describe("a leads row, read as proposal fields", () => {
  it("takes the price from the tier line, the table when the line carries none, and 0 when there is no tier", () => {
    expect(leadProposal(lead(), TIERS).amount).toBe(1500);
    expect(leadProposal(lead({ message: "Tier: Smuggler's Two Cents\n\nLook at this." }), TIERS).amount).toBe(750);
    expect(leadProposal(lead({ message: "Tier: Brand New Thing\n\nLook at this." }), TIERS)).toMatchObject({
      title: "Brand New Thing",
      amount: 0,
    });
    expect(leadProposal(lead({ message: "Hello!" }), TIERS)).toMatchObject({ title: "Contact form", amount: 0 });
  });

  it("leaves the price empty when config.json names no price for the tier", () => {
    expect(leadProposal(lead({ message: "Tier: Smuggler's Two Cents" }), undefined).amount).toBe(0);
    expect(leadProposal(lead({ message: "Tier: Smuggler's Two Cents" }), {}).amount).toBe(0);
    expect(leadProposal(lead({ message: "Tier: Triage Droid ($500)" }), undefined).amount).toBe(500);
  });

  it("reduces a link in the message to its domain, so the notes pass the page's own schema", () => {
    const one = leadProposal(
      lead({ message: "Tier: Triage Droid\n\nOur site is https://acme.example/path?q=1 and www.other.example/x" }),
      TIERS,
    );
    expect(one.notes).toContain("acme.example");
    expect(one.notes).toContain("other.example");
    expect(one.notes).not.toContain("http");
    expect(proposalRecord.safeParse({ ...one, id: "x", created_at: 1, updated_at: 1 }).success).toBe(true);
  });

  it("carries the answers the site's form sends, and drops one it cannot read", () => {
    expect(
      leadProposal(lead({ project: "agent-crew", budget: "not-sure", decider: "someone-else" }), TIERS),
    ).toMatchObject({
      what: "agent-crew",
      budget: "not-sure",
      decides: "someone-else",
    });

    const odd = leadProposal(lead({ project: "A submarine", budget: "a million", decider: "the cat" }), TIERS);
    expect(odd).toMatchObject({ what: null, budget: null, decides: null });
    expect(proposalRecord.safeParse({ ...odd, id: "x", created_at: 1, updated_at: 1 }).success).toBe(true);
  });

  it("keeps every field the page's schema accepts, whatever the visitor wrote", () => {
    const one = leadProposal(
      lead({ name: "<b>Ada</b>".padEnd(140, "x"), message: "prefix https:// alone", project: "", deadline: "soon" }),
      TIERS,
    );
    expect(one.client).toHaveLength(100);
    expect(one.client).not.toContain("<");
    expect(one.what).toBeNull();
    expect(one.live_by).toBeNull();
    expect(proposalRecord.safeParse({ ...one, id: "x", created_at: 1, updated_at: 1 }).success).toBe(true);
  });
});
