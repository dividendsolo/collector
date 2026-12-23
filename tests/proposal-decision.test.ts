import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decisionEdit, rejectedNotes } from "@/lib/proposal-decision";
import type { Proposal } from "@/lib/proposals";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-decide-"));
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
const FILE = path.join(dir, "proposals.json");

type Handler = (req: Request) => Response | Promise<Response>;
let GET: Handler;
let POST: Handler;
let PUT: Handler;

beforeAll(async () => {
  const route = await import("@/app/api/proposals/route");
  GET = route.GET;
  POST = route.POST;
  PUT = route.PUT;
});

beforeEach(() => fs.rmSync(FILE, { force: true }));

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const HOST_HEADERS = { host: HOST };

const post = (body: unknown) =>
  POST(new Request(`http://${HOST}/api/proposals`, { method: "POST", headers: PAGE, body: JSON.stringify(body) }));
const put = (body: unknown) =>
  PUT(new Request(`http://${HOST}/api/proposals`, { method: "PUT", headers: PAGE, body: JSON.stringify(body) }));
const read = async () => (await GET(new Request(`http://${HOST}/api/proposals`, { headers: HOST_HEADERS }))).json();
const stored = (): Proposal[] => JSON.parse(fs.readFileSync(FILE, "utf8"));

const valid = {
  client: "Acme Corp",
  title: "Website rebuild",
  amount: 5000,
  currency: "USD",
  status: "pending",
  sent_at: "2026-11-01",
  decided_at: null,
  inquiry_at: null,
  notes: "",
};

const row = async (over: Record<string, unknown> = {}): Promise<Proposal> => {
  const answered = await (await post({ ...valid, ...over })).json();
  const title = (over.title as string) ?? valid.title;
  return answered.proposals.find((p: Proposal) => p.title === title) as Proposal;
};

const DAY = new Date(2026, 11, 15, 23, 30);

describe("a decision's edit body (collector#635)", () => {
  const at = (over: Partial<Proposal> = {}): Proposal => ({
    id: "6f1c",
    client: "Acme",
    title: "Website rebuild",
    amount: 5000,
    currency: "USD",
    email: "ada@example.com",
    status: "pending",
    sent_at: "2026-11-01",
    decided_at: null,
    inquiry_at: null,
    notes: "",
    what: null,
    budget: null,
    decides: null,
    live_by: null,
    lead_id: null,
    letter: null,
    source: null,
    created_at: 1,
    updated_at: 1,
    ...over,
  });

  it("approves: the status, the day it was decided, and nothing else touched", () => {
    expect(decisionEdit(at(), "approved", "", DAY)).toEqual({
      client: "Acme",
      title: "Website rebuild",
      amount: 5000,
      currency: "USD",
      email: "ada@example.com",
      status: "approved",
      sent_at: "2026-11-01",
      decided_at: "2026-12-15",
      inquiry_at: null,
      notes: "",
      what: null,
      budget: null,
      decides: null,
      live_by: null,
      lead_id: null,
    });
  });

  it("dates the decision on the machine's own day, evening and all", () => {
    const late = new Date(2026, 11, 15, 23, 59);
    expect(decisionEdit(at(), "approved", "", late).decided_at).toBe("2026-12-15");
    expect(decisionEdit(at(), "approved", "", new Date(2027, 0, 1, 0, 1)).decided_at).toBe("2027-01-01");
  });

  it("rejects: the status, the day, and the reason after the client's brief", () => {
    const brief = "> We bought Salesforce to streamline.\n\n* **Diagram:** Lead \u2192 Close";
    const edit = decisionEdit(at({ notes: brief }), "rejected", "  They went with the cheaper option.  ", DAY);
    expect(edit.status).toBe("rejected");
    expect(edit.decided_at).toBe("2026-12-15");
    expect(edit.notes).toBe(`${brief}\n\nRejected: They went with the cheaper option.`);
    expect(rejectedNotes("", "Too soon")).toBe("Rejected: Too soon");
    expect(rejectedNotes("", "   ")).toBe("");
    expect(rejectedNotes("a brief", "")).toBe("a brief");
  });
});

describe("the page's two buttons write through the route", () => {
  it("rejects a proposal and its amount leaves the open pipeline at once", async () => {
    const row1 = await row({ notes: "the brief" });
    expect((await read()).pipeline).toEqual([{ currency: "USD", total: 5000 }]);

    const r = await put({ id: row1.id, ...decisionEdit(row1, "rejected", "They went with the cheaper option.", DAY) });
    expect(r.status).toBe(200);
    const answer = await r.json();
    expect(answer.proposals[0]).toMatchObject({
      status: "rejected",
      decided_at: "2026-12-15",
      notes: "the brief\n\nRejected: They went with the cheaper option.",
    });
    expect(answer.pipeline).toEqual([]);
    expect(stored()[0]).toMatchObject({ status: "rejected", decided_at: "2026-12-15" });
  });

  it("approves a proposal, which stays in the open pipeline, and the row keeps its five answers", async () => {
    const row1 = await row({ what: "web-app", budget: "5k-15k", decides: "me", live_by: "2026-12-01" });
    const r = await put({ id: row1.id, ...decisionEdit(row1, "approved", "", DAY) });
    expect(r.status).toBe(200);
    const answer = await r.json();
    expect(answer.proposals[0]).toMatchObject({
      status: "approved",
      decided_at: "2026-12-15",
      what: "web-app",
      budget: "5k-15k",
      decides: "me",
      live_by: "2026-12-01",
    });
    expect(answer.pipeline).toEqual([{ currency: "USD", total: 5000 }]);
  });

  it("refuses a reason that is a link, and the row stays pending", async () => {
    const row1 = await row();
    const r = await put({ id: row1.id, ...decisionEdit(row1, "rejected", "see https://example.com", DAY) });
    expect(r.status).toBe(400);
    expect(stored()[0].status).toBe("pending");
  });
});
