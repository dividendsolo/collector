import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isEmail, mailOf, sentEdit } from "@/lib/proposal-email";
import type { Proposal } from "@/lib/proposals";

const api = vi.hoisted(() => ({ data: {} as Record<string, any> }));

vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return {
    ...actual,
    useApi: (key: string) => ({ data: api.data[key], mutate: async () => {} }),
  };
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-send-"));
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
const envPathBefore = process.env.COLLECTOR_ENV;
const emptyEnv = path.join(dir, "empty.env");
fs.writeFileSync(emptyEnv, "");
process.env.COLLECTOR_ENV = emptyEnv;
const FILE = path.join(dir, "proposals.json");

type Handler = (req: Request) => Response | Promise<Response>;
type SendModule = typeof import("@/lib/server/proposal-send");
type SendProposal = (
  input: { id: string },
  mailer?: Parameters<SendModule["sendProposalRequest"]>[1],
) => Promise<Response>;

let POST: Handler;
let send: SendProposal;
let ProposalSendError: SendModule["ProposalSendError"];
let seam: typeof import("@/lib/server/route").write;
let sendSchema: SendModule["sendSchema"];

const sent: { to: string[]; subject: string; text: string }[] = [];
let refuse = "";

const fake = async (mail: { to: string[]; subject: string; text: string }) => {
  if (refuse) throw new ProposalSendError(refuse, 502);
  sent.push(mail);
  return "re_6f1c";
};

beforeAll(async () => {
  const route = await import("@/lib/server/proposal-send");
  ProposalSendError = route.ProposalSendError;
  send = route.sendProposalRequest;
  sendSchema = route.sendSchema;
  seam = (await import("@/lib/server/route")).write;
  POST = (await import("@/app/api/proposals/route")).POST;
});

beforeEach(() => {
  fs.rmSync(FILE, { force: true });
  sent.length = 0;
  refuse = "";
});

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  if (envPathBefore === undefined) delete process.env.COLLECTOR_ENV;
  else process.env.COLLECTOR_ENV = envPathBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };

const letter = "Subject: Proposal for Acme Corp: Website rebuild\n\nHi Acme Corp,\n\nTBD: the deadline.\n\nAda";

const valid = {
  client: "Acme Corp",
  title: "Website rebuild",
  amount: 5000,
  currency: "USD",
  status: "draft",
  sent_at: null,
  decided_at: null,
  inquiry_at: null,
  notes: "",
  email: "ada@example.com",
  letter,
};

const row = async (over: Record<string, unknown> = {}): Promise<Proposal> => {
  const answer = await (
    await POST(
      new Request(`http://${HOST}/api/proposals`, {
        method: "POST",
        headers: PAGE,
        body: JSON.stringify({ ...valid, ...over }),
      }),
    )
  ).json();
  return answer.proposals[0] as Proposal;
};

const sendIt = (id: string) =>
  seam(async (body: { id: string }) => send(body, fake), { body: sendSchema, phone: true })(
    new Request(`http://${HOST}/api/proposals/send`, {
      method: "POST",
      headers: PAGE,
      body: JSON.stringify({ id }),
    }),
  );

const stored = () => fs.readFileSync(FILE, "utf8");

const at = (over: Partial<Proposal> = {}): Proposal => ({
  id: "6f1c",
  client: "Acme",
  title: "Website rebuild",
  amount: 5000,
  currency: "USD",
  status: "draft",
  sent_at: null,
  decided_at: null,
  inquiry_at: null,
  notes: "",
  what: null,
  budget: null,
  decides: null,
  live_by: null,
  letter,
  source: null,
  email: "ada@example.com",
  lead_id: null,
  created_at: 1,
  updated_at: 1,
  ...over,
});

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

describe("the client email rule (collector#634)", () => {
  it("takes an address and refuses what is not one", () => {
    for (const yes of ["ada@example.com", " ada@example.com ", "ada.byron+proj@mail.example.co.uk"]) {
      expect(isEmail(yes), yes).toBe(true);
    }
    for (const no of [
      "",
      "ada",
      "ada@example",
      "@example.com",
      "ada@",
      "ada @example.com",
      "ada@exa mple.com",
      "<a@b.co>",
      null,
    ]) {
      expect(isEmail(no), String(no)).toBe(false);
    }
    expect(isEmail(`${"a".repeat(200)}@example.com`)).toBe(false);
  });
});

describe("the email a saved proposal makes (collector#634)", () => {
  it("takes the subject off the letter's own line and mails the rest", () => {
    expect(mailOf(at())).toEqual({
      subject: "Proposal for Acme Corp: Website rebuild",
      text: "Hi Acme Corp,\n\nTBD: the deadline.\n\nAda",
    });
  });

  it("falls back to the proposal's own subject when the letter names none, and never invents a body", () => {
    expect(mailOf(at({ letter: "Hi Acme,\n\nHere it is." }))).toEqual({
      subject: "Proposal for Acme: Website rebuild",
      text: "Hi Acme,\n\nHere it is.",
    });
    expect(mailOf(at({ letter: null }))).toEqual({ subject: "Proposal for Acme: Website rebuild", text: "" });
  });
});

describe("what a send writes (collector#634)", () => {
  it("marks the row pending on the machine's own day, and names nothing it does not change", () => {
    const day = new Date(2026, 11, 15, 23, 30);
    expect(sentEdit(at(), day)).toEqual({
      client: "Acme",
      title: "Website rebuild",
      amount: 5000,
      currency: "USD",
      email: "ada@example.com",
      status: "pending",
      sent_at: "2026-12-15",
      decided_at: null,
      inquiry_at: null,
      notes: "",
      what: null,
      budget: null,
      decides: null,
      live_by: null,
      lead_id: null,
    });
    expect(sentEdit(at({ email: "ada@example.com" }), new Date(2027, 0, 1, 0, 1)).sent_at).toBe("2027-01-01");
  });
});

describe("the Send action mails the draft and moves the row (collector#634)", () => {
  it("sends the saved email to the client address and marks the row pending with today's date", async () => {
    const one = await row();
    const r = await sendIt(one.id);
    expect(r.status).toBe(200);
    const answer = await r.json();

    expect(sent).toEqual([
      {
        to: ["ada@example.com"],
        subject: "Proposal for Acme Corp: Website rebuild",
        text: "Hi Acme Corp,\n\nTBD: the deadline.\n\nAda",
      },
    ]);
    expect(answer.proposals[0]).toMatchObject({
      id: one.id,
      status: "pending",
      sent_at: today(),
      email: "ada@example.com",
      letter,
    });
    expect(JSON.parse(stored())[0]).toMatchObject({
      status: "pending",
      sent_at: today(),
      letter,
      email: "ada@example.com",
    });
  });

  it("writes nothing when Resend refuses, and answers its own reason in one line", async () => {
    const one = await row();
    const before = stored();
    refuse = "Resend refused it: the dividendsolo.com domain is not verified";
    const r = await sendIt(one.id);
    expect(r.status).toBe(502);
    expect((await r.json()).why).toBe(refuse);
    expect(stored()).toBe(before);
    expect(JSON.parse(stored())[0].status).toBe("draft");
  });

  it("asks for a client email on a row that has none, and sends nothing", async () => {
    const one = await row({ email: null });
    const r = await sendIt(one.id);
    expect(r.status).toBe(400);
    expect((await r.json()).why).toContain("no client email");
    expect(sent).toEqual([]);
    expect(JSON.parse(stored())[0].status).toBe("draft");
  });

  it("asks for a saved proposal email before it mails anything", async () => {
    const one = await row({ letter: null });
    const r = await sendIt(one.id);
    expect(r.status).toBe(400);
    expect((await r.json()).why).toContain("no saved email");
    expect(sent).toEqual([]);
    expect(JSON.parse(stored())[0].status).toBe("draft");
  });

  it("answers 404 for an id that is not there, and mails nothing", async () => {
    const r = await sendIt("nope");
    expect(r.status).toBe(404);
    expect(sent).toEqual([]);
  });

  it("serves a request through the route file, which answers this machine and never the phone", async () => {
    const { POST: routePost } = await import("@/app/api/proposals/send/route");
    const local = await routePost(
      new Request(`http://${HOST}/api/proposals/send`, { method: "POST", headers: PAGE, body: "{}" }),
    );
    expect(local.status).toBe(400);
    const phone = await routePost(
      new Request("http://someone.ts.net/api/proposals/send", {
        method: "POST",
        headers: { host: "someone.ts.net", "sec-fetch-site": "same-origin", "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(phone.status).toBe(403);
    expect(sent).toEqual([]);
  });
});

describe("the real sender's own env (collector#634)", () => {
  const mail = { to: ["ada@example.com"], subject: "s", text: "t" };

  it("names the key it needs instead of mailing anything", async () => {
    const { resendMailer } = await import("@/lib/server/proposal-send");
    const before = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    try {
      await expect(resendMailer()(mail)).rejects.toThrow("RESEND_API_KEY");
    } finally {
      if (before === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = before;
    }
  });

  it("asks for the reply-to address and the from address before it calls Resend", async () => {
    const { resendMailer } = await import("@/lib/server/proposal-send");
    const before = {
      key: process.env.RESEND_API_KEY,
      reply: process.env.PROPOSAL_REPLY_TO,
      from: process.env.PROPOSAL_FROM,
    };
    process.env.RESEND_API_KEY = "a-test-key";
    try {
      await expect(resendMailer()(mail)).rejects.toThrow("PROPOSAL_REPLY_TO");
      process.env.PROPOSAL_REPLY_TO = "ada@example.com";
      await expect(resendMailer()(mail)).rejects.toThrow("PROPOSAL_FROM");
    } finally {
      for (const [name, value] of [
        ["RESEND_API_KEY", before.key],
        ["PROPOSAL_REPLY_TO", before.reply],
        ["PROPOSAL_FROM", before.from],
      ] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});

describe("the page's Send (collector#634)", () => {
  const loaded = async () => {
    process.env.NEXT_PUBLIC_COLLECTOR_OWNER = "ada";
    const { ProposalsPage } = await import("@/components/proposals");
    const { SideProvider } = await import("@/components/side");
    api.data = {
      "/api/proposals": {
        proposals: [at({ id: "p1", client: "Acme Corp", amount: 5000, letter })],
        pipeline: [],
        kept: "proposals.json",
      },
    };
    return renderToStaticMarkup(createElement(SideProvider, { side: "mac" }, createElement(ProposalsPage)));
  };

  it("puts the send icon on a draft row, with its words on hover, and the client's email on the row", async () => {
    const html = await loaded();
    expect(html).toContain('aria-label="Send proposal for Website rebuild to ada@example.com"');
    expect(html).toContain('data-tip-title="Send a proposal as email"');
    expect(html).toContain('href="#i-send"');
    expect(html).toContain("ada@example.com");
  });

  it("builds a mailto link with the subject and the email text filled in", async () => {
    const { mailtoHref } = await import("@/lib/proposal-email");
    const href = mailtoHref("ada@example.com", {
      subject: "Proposal for Acme Corp: Website rebuild",
      text: "Line one\nLine two",
    });
    expect(href).toBe(
      "mailto:ada%40example.com?subject=Proposal%20for%20Acme%20Corp%3A%20Website%20rebuild&body=Line%20one%0ALine%20two",
    );
  });

  it("keeps the send icon on a draft with no email, disabled, and says why on hover", async () => {
    const { ProposalsPage } = await import("@/components/proposals");
    const { SideProvider } = await import("@/components/side");
    api.data = {
      "/api/proposals": { proposals: [at({ id: "p3", email: null })], pipeline: [], kept: "proposals.json" },
    };
    const html = renderToStaticMarkup(createElement(SideProvider, { side: "mac" }, createElement(ProposalsPage)));
    expect(html).toContain('href="#i-send"');
    expect(html).toContain('data-tip-title="No email address for this client"');
    expect(html).toContain('aria-disabled="true"');
  });

  it("shows no Send on a row already sent", async () => {
    const { ProposalsPage } = await import("@/components/proposals");
    const { SideProvider } = await import("@/components/side");
    api.data = {
      "/api/proposals": { proposals: [at({ id: "p2", status: "pending" })], pipeline: [], kept: "proposals.json" },
    };
    const html = renderToStaticMarkup(createElement(SideProvider, { side: "mac" }, createElement(ProposalsPage)));
    expect(html).not.toContain("ada@example.com</button>");
    expect(html).not.toContain('aria-label="Send proposal for Website rebuild to ada@example.com"');
  });
});
