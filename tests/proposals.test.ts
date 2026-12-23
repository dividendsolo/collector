import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Proposal, pipelineValue } from "@/lib/proposals";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-proposals-"));
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
const FILE = path.join(dir, "proposals.json");
const REPO_FILE = path.join(process.cwd(), "proposals.json");
const stamp = (p: string) => {
  try {
    const s = fs.statSync(p);
    return `${s.size}:${s.mtimeMs}`;
  } catch {
    return "missing";
  }
};

type Handler = (req: Request) => Response | Promise<Response>;
let GET: Handler;
let POST: Handler;
let PUT: Handler;
let DELETE: Handler;

beforeAll(async () => {
  const route = await import("@/app/api/proposals/route");
  GET = route.GET;
  POST = route.POST;
  PUT = route.PUT;
  DELETE = route.DELETE;
});

beforeEach(() => fs.rmSync(FILE, { force: true }));

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };

const post = (body: unknown, headers: Record<string, string> = PAGE) =>
  POST(new Request(`http://${HOST}/api/proposals`, { method: "POST", headers, body: JSON.stringify(body) }));
const put = (body: unknown, headers: Record<string, string> = PAGE) =>
  PUT(new Request(`http://${HOST}/api/proposals`, { method: "PUT", headers, body: JSON.stringify(body) }));
const del = (id: string, headers: Record<string, string> = PAGE) =>
  DELETE(new Request(`http://${HOST}/api/proposals?id=${encodeURIComponent(id)}`, { method: "DELETE", headers }));
const read = () => GET(new Request(`http://${HOST}/api/proposals`, { headers: { host: HOST } }));

const stored = (): Proposal[] => JSON.parse(fs.readFileSync(FILE, "utf8"));
const count = () => (fs.existsSync(FILE) ? stored().length : 0);
const one = async (over: Record<string, unknown> = {}) => {
  const r = await post({ ...valid, ...over });
  expect(r.status, JSON.stringify(over)).toBe(200);
  return (await r.json()).proposals.find((p: Proposal) => p.title === (over.title ?? valid.title)) as Proposal;
};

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

describe("what the route refuses before it stores anything (collector#77)", () => {
  it("refuses a client that carries markup and a link, and stores nothing", async () => {
    const r = await post({ ...valid, client: '<h1><a href="https://evil.com">Enter</a></h1>' });
    expect(r.status).toBe(400);
    expect((await r.json()).why).toContain("client");
    expect(count()).toBe(0);
  });

  it("refuses a title of 101 characters, and the same title at 100", async () => {
    expect((await post({ ...valid, title: "t".repeat(101) })).status).toBe(400);
    expect((await post({ ...valid, title: "t".repeat(100) })).status).toBe(200);
    expect(stored()[0].title).toBe("t".repeat(100));
  });

  it("refuses a status outside the five", async () => {
    expect((await post({ ...valid, status: "won" })).status).toBe(400);
    for (const status of ["draft", "pending", "approved", "rejected", "signed"]) {
      expect((await post({ ...valid, status, title: `a ${status} one` })).status, status).toBe(200);
    }
  });

  it("keeps a client's emailed brief in the notes word for word, quote marks and all", async () => {
    const brief = `> We bought Salesforce to streamline.\n\n* **Diagram:** Lead \u2192 Discovery \u2192 Close\n${"x".repeat(15_000)}`;
    const r = await post({ ...valid, notes: brief });
    expect(r.status).toBe(200);
    expect(stored()[0].notes).toBe(brief);
  });

  it("refuses an amount outside 0..10,000,000, a currency that is not three letters, and notes past 20,000", async () => {
    for (const amount of [-1, 10_000_001, Number.NaN, "5000"]) {
      expect((await post({ ...valid, amount })).status, String(amount)).toBe(400);
    }
    expect((await post({ ...valid, currency: "USDD" })).status).toBe(400);
    expect((await post({ ...valid, notes: "n".repeat(20_001) })).status).toBe(400);
    expect((await post({ ...valid, notes: "see https://example.com" })).status).toBe(400);
    expect(count()).toBe(0);
  });

  it("refuses a date that is not a real day", async () => {
    expect((await post({ ...valid, sent_at: "2026-02-31" })).status).toBe(400);
    expect((await post({ ...valid, sent_at: "1 November" })).status).toBe(400);
    expect((await post({ ...valid, decided_at: "2026-13-01" })).status).toBe(400);
    expect(count()).toBe(0);
  });

  it("refuses a body that is not JSON, and an edit with no id", async () => {
    const empty = new Request(`http://${HOST}/api/proposals`, { method: "POST", headers: { host: HOST } });
    expect((await POST(empty)).status).toBe(400);
    expect((await put(valid)).status).toBe(400);
    expect(count()).toBe(0);
  });

  it("refuses a write that says it comes from another site", async () => {
    const r = await post(valid, { host: HOST, origin: "https://evil.example.com", "sec-fetch-site": "cross-site" });
    expect(r.status).toBe(403);
    expect((await r.json()).why).toBe("a write comes from this page only");
    expect(count()).toBe(0);
  });
});

describe("adding, editing and deleting (collector#77)", () => {
  it("stores a proposal the page sends, and the file holds what the route returned", async () => {
    const repoBefore = stamp(REPO_FILE);
    const r = await post({ ...valid, client: "  Acme Corp  ", currency: "usd", notes: "  the site, not the app  " });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.proposals).toHaveLength(1);
    const [p] = body.proposals;
    expect(p.client).toBe("Acme Corp");
    expect(p.currency).toBe("USD");
    expect(p.notes).toBe("the site, not the app");
    expect(p.id).toBeTruthy();
    expect(stored()).toEqual(body.proposals);
    expect(stamp(REPO_FILE)).toBe(repoBefore);
  });

  it("edits a row, keeping its id and its created time, and the file follows", async () => {
    const before = await one();
    const r = await put({ ...valid, id: before.id, amount: 7_500, status: "approved" });
    expect(r.status).toBe(200);
    const [p] = (await r.json()).proposals;
    expect(p).toMatchObject({ id: before.id, amount: 7_500, status: "approved", created_at: before.created_at });
    expect(stored()).toEqual([{ ...p }]);
  });

  it("keeps the written email with the row, and an edit that does not name it keeps it (collector#633)", async () => {
    const letter = "Subject: Proposal for Acme Corp: Website rebuild\n\nHi Acme Corp,\n\nTBD: the scope.\n\nAda";
    const before = await one({ letter });
    expect(before.letter).toBe(letter);
    expect(stored()[0].letter).toBe(letter);
    const r = await put({ ...valid, id: before.id, status: "approved" });
    expect(r.status).toBe(200);
    const [p] = (await r.json()).proposals;
    expect(p).toMatchObject({ id: before.id, status: "approved", letter });
    expect(stored()).toEqual([p]);
    expect((await post({ ...valid, title: "past the limit", letter: "x".repeat(24_001) })).status).toBe(400);
  });

  it("keeps the client's email with the row, and an edit that does not name it keeps it (collector#634)", async () => {
    const before = await one({ email: "ada@example.com" });
    expect(before.email).toBe("ada@example.com");
    expect(stored()[0].email).toBe("ada@example.com");

    const r = await put({ ...valid, id: before.id, status: "approved" });
    expect(r.status).toBe(200);
    expect((await r.json()).proposals[0]).toMatchObject({ email: "ada@example.com", status: "approved" });
    expect(stored()[0].email).toBe("ada@example.com");

    expect((await post({ ...valid, title: "not an address", email: "ada at example" })).status).toBe(400);
    expect((await post({ ...valid, title: "a field's address", email: "ada@mail.example.co.uk" })).status).toBe(200);
  });

  it("answers 404 and changes nothing for an id that is not there", async () => {
    await one();
    const before = fs.readFileSync(FILE, "utf8");
    expect((await put({ ...valid, id: "nope" })).status).toBe(404);
    expect((await del("nope")).status).toBe(404);
    expect(fs.readFileSync(FILE, "utf8")).toBe(before);
  });

  it("deletes a row, and the file follows", async () => {
    const { id } = await one();
    const r = await del(id);
    expect(r.status).toBe(200);
    expect((await r.json()).proposals).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it("lists the newest first: sent proposals by their sent date, the unsent after them", async () => {
    await one({ title: "old", sent_at: "2026-09-01" });
    await one({ title: "unsent", sent_at: null });
    await one({ title: "new", sent_at: "2026-11-05" });
    const body = await (await read()).json();
    expect(body.proposals.map((p: Proposal) => p.title)).toEqual(["new", "old", "unsent"]);
    expect(stored().map((p) => p.title)).toEqual(["new", "old", "unsent"]);
  });

  it("answers the open pipeline beside the list, from the same read", async () => {
    await one({ title: "open one", amount: 5_000, status: "pending" });
    await one({ title: "open two", amount: 1_000, status: "draft", currency: "EUR" });
    await one({ title: "lost", amount: 90_000, status: "rejected" });
    const body = await (await read()).json();
    expect(body.pipeline).toEqual([
      { currency: "EUR", total: 1_000 },
      { currency: "USD", total: 5_000 },
    ]);
  });

  it("says the rows are kept in proposals.json when config.json names no store", async () => {
    await one();
    const body = await (await read()).json();
    expect(body.kept).toBe("proposals.json beside config.json");
    expect(body.proposals).toHaveLength(1);
  });
  it("keeps a row the file is hand-edited out of, instead of crashing on it", async () => {
    await one();
    const good = stored();
    fs.writeFileSync(FILE, JSON.stringify([...good, { id: "x", client: "<script>" }], null, 2));
    const body = await (await read()).json();
    expect(body.proposals).toEqual(good);
  });

  it("asks nothing about the answers on a row that states none", async () => {
    const p = await one({ title: "bare" });
    expect(p).toMatchObject({ what: null, budget: null, decides: null, live_by: null });
  });
});

describe("a proposal keeps the client's whole email (collector-private#641)", () => {
  const SOURCE_DIR = path.join(dir, "proposals");
  const SPEC = [
    "# Build specification",
    "",
    "## 1. What we need",
    "",
    "> We bought Salesforce to streamline.",
    "",
    "* **Diagram:** Lead → Discovery → Close",
    "  <br> and a <script> tag in the client's own words",
    "",
    "x".repeat(30_000),
    "",
    "Ada Lovelace",
    "555 0100",
    "1 Main Street",
  ].join("\n");

  let saveIt: Handler;
  let readIt: Handler;

  beforeAll(async () => {
    const route = await import("@/app/api/proposals/source/route");
    saveIt = route.PUT;
    readIt = route.GET;
  });

  afterEach(() => fs.rmSync(SOURCE_DIR, { recursive: true, force: true }));

  const URL_AT = `http://${HOST}/api/proposals/source`;
  const save = (body: unknown, headers: Record<string, string> = PAGE) =>
    saveIt(new Request(URL_AT, { method: "PUT", headers, body: JSON.stringify(body) }));
  const served = (at: string, headers: Record<string, string> = { host: HOST }) =>
    readIt(new Request(`${URL_AT}?path=${encodeURIComponent(at)}`, { headers }));

  it("writes the whole email beside proposals.json and points the row at it, past any cap", async () => {
    const row = await one();
    const r = await save({ id: row.id, text: SPEC });
    expect(r.status).toBe(200);

    const at = `proposals/${row.id}.md`;
    expect((await r.json()).proposals.find((p: Proposal) => p.id === row.id).source).toBe(at);
    expect(fs.readFileSync(path.join(SOURCE_DIR, `${row.id}.md`), "utf8")).toBe(SPEC);
    expect(stored()[0].source).toBe(at);

    const text = await served(at);
    expect(text.status).toBe(200);
    expect(await text.text()).toBe(SPEC);
  });

  it("leaves a proposal without an email as it is, and refuses a path outside the folder", async () => {
    const row = await one();
    expect(row.source).toBeNull();
    for (const bad of ["../../etc/passwd", "/etc/passwd", "proposals/../config.json", "config.json", ""]) {
      const r = await served(bad);
      expect(r.status, bad).toBe(400);
      expect((await r.json()).why).toContain("proposals");
    }
    expect((await served(`proposals/${row.id}.md`)).status).toBe(404);
  });

  it("keeps the saved email through an edit that does not name it, and drops it with the row", async () => {
    const row = await one();
    expect((await save({ id: row.id, text: SPEC })).status).toBe(200);
    expect((await put({ ...valid, id: row.id, amount: 7_500 })).status).toBe(200);
    expect(stored()[0]).toMatchObject({ amount: 7_500, source: `proposals/${row.id}.md` });

    expect((await del(row.id)).status).toBe(200);
    expect(fs.existsSync(path.join(SOURCE_DIR, `${row.id}.md`))).toBe(false);
  });

  it("answers 404 for an id that is not there, and refuses a write from another site", async () => {
    expect((await save({ id: "nope", text: "hi" })).status).toBe(404);
    const row = await one();
    const cross = await save({ id: row.id, text: "hi" }, { host: HOST, origin: "https://evil.example.com" });
    expect(cross.status).toBe(403);
    expect(fs.existsSync(SOURCE_DIR)).toBe(false);
  });
});

describe("the four checks on a proposal (collector#632)", () => {
  const CONFIG = path.join(dir, "config.json");
  const rules = (body: unknown) => fs.writeFileSync(CONFIG, JSON.stringify(body));
  const checksOf = async (id: string) => (await (await read()).json()).checks[id];

  afterEach(() => fs.rmSync(CONFIG, { force: true }));

  it("stores what the visitor answered, and answers one passed check for each answer", async () => {
    const p = await one({ title: "answered", what: "website", budget: "5k-15k", decides: "me", live_by: "2099-01-01" });
    expect(p).toMatchObject({ what: "website", budget: "5k-15k", decides: "me", live_by: "2099-01-01" });
    expect(await checksOf(p.id)).toEqual([
      { name: "what", state: "passed", reason: "What: A website" },
      { name: "budget", state: "passed", reason: "Budget: $5,000 to $15,000" },
      { name: "decides", state: "passed", reason: "Who decides: Me" },
      { name: "live_by", state: "passed", reason: "Live by: 2099-01-01" },
    ]);
  });

  it("answers missing for the answers nobody gave", async () => {
    const p = await one({ title: "nothing answered" });
    expect((await checksOf(p.id)).map((c: { reason: string }) => c.reason)).toEqual([
      "What: not stated",
      "Budget: not stated",
      "Who decides: not stated",
      "Live by: not stated",
    ]);
  });

  it("marks the answers against the rules in config.json", async () => {
    rules({ proposal_checks: { minimum_budget: 2_000, takes: ["website"] } });
    const p = await one({
      title: "off the rules",
      what: "web-app",
      budget: "under-1k",
      decides: "someone-else",
      live_by: "2020-01-01",
    });
    expect((await checksOf(p.id)).map((c: { state: string; reason: string }) => [c.state, c.reason])).toEqual([
      ["flagged", "What: A web app, a kind of work you do not take"],
      ["flagged", "Budget: Under $1,000, under your $2,000 minimum"],
      ["flagged", "Who decides: Someone else, so ask who signs"],
      ["flagged", "Live by: 2020-01-01 has passed"],
    ]);
  });

  it("refuses an answer the site's form does not ask", async () => {
    expect((await post({ ...valid, what: "a blog" })).status).toBe(400);
    expect((await post({ ...valid, budget: "lots" })).status).toBe(400);
    expect((await post({ ...valid, decides: "the board" })).status).toBe(400);
    expect((await post({ ...valid, live_by: "2026-02-31" })).status).toBe(400);
    expect(count()).toBe(0);
  });
});

describe("a proposals.json the route cannot read whole is never written over (PR #79 review)", () => {
  const everyWrite = async (id: string) => {
    for (const r of [await post(valid), await put({ ...valid, id }), await del(id)]) {
      expect(r.status).toBe(409);
      expect((await r.json()).why).toContain(FILE);
    }
  };

  it("refuses every write while the file does not parse, and leaves it byte for byte", async () => {
    const { id } = await one();
    await one({ title: "second" });
    const broken = fs.readFileSync(FILE, "utf8").replace(/}\s*\]\s*$/, "},\n]\n");
    fs.writeFileSync(FILE, broken);
    await everyWrite(id);
    expect(fs.readFileSync(FILE, "utf8")).toBe(broken);
    const body = await (await read()).json();
    expect(body.proposals).toEqual([]);
    expect(body.why).toContain(FILE);
  });

  it("refuses every write while the file holds a row the schema refuses, and leaves it byte for byte", async () => {
    const { id } = await one();
    const odd = JSON.stringify([...stored(), { id: "x", client: "<script>" }], null, 2);
    fs.writeFileSync(FILE, odd);
    await everyWrite(id);
    expect(fs.readFileSync(FILE, "utf8")).toBe(odd);
    const body = await (await read()).json();
    expect(body.proposals).toHaveLength(1);
    expect(body.why).toContain(FILE);
  });

  it("writes through a temp file, so no half-written file or stray temp is left beside it", async () => {
    await one();
    await one({ title: "second" });
    expect(stored()).toHaveLength(2);
    expect(fs.readdirSync(dir).filter((f: string) => f.startsWith("proposals"))).toEqual(["proposals.json"]);
  });
});

describe("the open pipeline (collector#77)", () => {
  const at = (over: Partial<Proposal>): Proposal => ({
    id: "x",
    client: "Acme",
    title: "t",
    amount: 100,
    currency: "USD",
    email: null,
    status: "draft",
    sent_at: null,
    decided_at: null,
    inquiry_at: null,
    notes: "",
    what: null,
    budget: null,
    decides: null,
    live_by: null,
    letter: null,
    source: null,
    lead_id: null,
    created_at: 1,
    updated_at: 1,
    ...over,
  });

  it("counts draft, pending and approved, per currency, and leaves rejected and signed out", () => {
    expect(
      pipelineValue([
        at({ status: "draft", amount: 100 }),
        at({ status: "pending", amount: 200 }),
        at({ status: "approved", amount: 300.5 }),
        at({ status: "rejected", amount: 1_000 }),
        at({ status: "signed", amount: 5_000 }),
        at({ status: "pending", amount: 1_000, currency: "EUR" }),
      ]),
    ).toEqual([
      { currency: "EUR", total: 1_000 },
      { currency: "USD", total: 600.5 },
    ]);
  });

  it("answers nothing for no proposals, and nothing when every proposal is decided", () => {
    expect(pipelineValue([])).toEqual([]);
    expect(pipelineValue([at({ status: "signed" }), at({ status: "rejected" })])).toEqual([]);
  });
});
