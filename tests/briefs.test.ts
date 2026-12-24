import { spawn } from "node:child_process";
import fs from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { archived, type Brief, inbox, isBriefFile, keyOf } from "@/lib/briefs";
import { bearer } from "@/lib/server/http";
import { ask, type Fixture, folder } from "./ask";

const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-briefs-"));
const DB = path.join(dir, "cards.db");
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
process.env.CARD_STORE_KEY = WORKMAC;
const STATE = path.join(dir, "briefs.json");
const REPO_STATE = path.join(process.cwd(), "briefs.json");
let store: ReturnType<typeof spawn> | undefined;
let port = 0;
let output = "";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const chosen = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(chosen));
    });
  });

const storeCall = () => fetch(`http://127.0.0.1:${port}/v1/briefs`, { headers: bearer(WORKMAC) });

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    const yes = await storeCall()
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (yes) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

const fake = vi.hoisted(() => ({
  machines: [] as any[],
  brief: null as any,
  image: null as any,
  asked: [] as string[],
}));

vi.mock("@/lib/server/machines", () => ({
  snapshot: { get: async () => ({ at: 1_763_000_000, machines: fake.machines }) },
  collect: async (_machine: unknown, _cfg: unknown, read: string[]) => {
    if (read[0] === "brief-image") return [fake.image, null];
    fake.asked.push(read[1] as string);
    return [fake.brief, null];
  },
}));

type Handler = (req: Request) => Response | Promise<Response>;
let list: Handler;
let one: Handler;
let picture: Handler;
let save: Handler;

const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };

const clearStore = () => {
  const sqlite = new DatabaseSync(DB);
  sqlite.exec("DELETE FROM brief_marks; DELETE FROM brief_imports;");
  sqlite.close();
};

beforeAll(async () => {
  port = await freePort();
  store = spawn("bun", [path.join(process.cwd(), "store", "server.ts")], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: DB,
      CARD_STORE_PORT: String(port),
      CARD_STORE_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  store.stdout?.on("data", (chunk) => {
    output += String(chunk);
  });
  store.stderr?.on("data", (chunk) => {
    output += String(chunk);
  });
  await ready();
  fs.writeFileSync(
    process.env.COLLECTOR_CONFIG as string,
    JSON.stringify({
      machines: [{ name: "workmac" }, { name: "buildbox", ssh: "buildbox" }],
      store: { url: `http://127.0.0.1:${port}`, key: "CARD_STORE_KEY" },
    }),
  );
  const route = await import("@/app/api/briefs/route");
  list = route.GET;
  save = route.POST;
  one = (await import("@/app/api/brief/route")).GET;
  picture = (await import("@/app/api/brief/image/route")).GET;
});

beforeEach(() => {
  fs.rmSync(STATE, { force: true });
  clearStore();
  fake.brief = null;
  fake.image = null;
  fake.asked = [];
});

afterAll(() => {
  store?.kill();
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  delete process.env.CARD_STORE_KEY;
  fs.rmSync(dir, { recursive: true, force: true });
});

const get = (url: string, headers: Record<string, string> = { host: HOST }) => list(new Request(url, { headers }));
const open = (machine: string, file: string, headers: Record<string, string> = { host: HOST }) =>
  one(
    new Request(`http://${HOST}/api/brief?machine=${encodeURIComponent(machine)}&file=${encodeURIComponent(file)}`, {
      headers,
    }),
  );
const post = (body: unknown, headers: Record<string, string> = PAGE) =>
  save(new Request(`http://${HOST}/api/briefs`, { method: "POST", headers, body: JSON.stringify(body) }));

const state = async () => ((await (await storeCall()).json()) as { marks: unknown }).marks;

const file = (stamp: string, slug: string, hex = "ab12cd") => `${stamp}-${slug}-${hex}.md`;
const LEAD = file("2026-11-08T141717Z", "lead-watch");
const ILLYISM = file("2026-11-08T030102Z", "illyism-watch", "ffeedd");
const CRON = file("2026-11-07T113141Z", "cron-watch", "001122");

const on = (name: string, ...files: string[]) => ({
  name,
  briefs: files.map((f) => ({
    file: f,
    brief: f.includes("lead")
      ? "Lead Watch"
      : f.includes("illyism")
        ? "Illyism Watch"
        : f.includes("cron")
          ? "Cron Watch"
          : null,
    subject: f.includes("lead") ? "Lead Watch - 2026-11-08 - 3 leads" : `A brief - ${f.slice(0, 10)}`,
    sent_at: `${f.slice(0, 10)}T${f.slice(11, 13)}:${f.slice(13, 15)}:${f.slice(15, 17)}Z`,
  })),
});

const rows = async () => {
  const body = await (await get(`http://${HOST}/api/briefs`)).json();
  return body as { at: number; inbox: Brief[]; archived: Brief[]; why?: string };
};

const briefsReader = (fn: string, args: unknown[]) => ask("briefs", { fn, args });

describe("the briefs reader (collector#64)", () => {
  const brief = (front: string, body = "# Lead Watch - 2026-11-08\n\nHello.\n") => ({ content: `${front}${body}` });
  const rowsOf = (files: Record<string, Fixture>) => briefsReader("read", [folder(files)]).value;
  const oneOf = (files: Record<string, Fixture>, name: string) => briefsReader("read_one", [name, folder(files)]).value;

  it("reads the folder's rows, oldest first, with the front matter they carry", () => {
    const rows = rowsOf({
      [LEAD]: brief(
        "---\nbrief: Lead Watch\nsubject: Lead Watch - 2026-11-08 - 3 leads\nsent_at: 2026-11-08T14:17:17Z\nresend_id: 9f2\n---\n",
      ),
      [ILLYISM]: brief(
        "---\nbrief: Illyism Watch\nsubject: Illyism Watch - 2026-11-08\nsent_at: 2026-11-08T03:01:02Z\n---\n",
      ),
    });
    expect(rows).toEqual([
      { file: ILLYISM, brief: "Illyism Watch", subject: "Illyism Watch - 2026-11-08", sent_at: "2026-11-08T03:01:02Z" },
      {
        file: LEAD,
        brief: "Lead Watch",
        subject: "Lead Watch - 2026-11-08 - 3 leads",
        sent_at: "2026-11-08T14:17:17Z",
      },
    ]);
  });

  it("skips the writer's half-written dot-file and anything that is not a brief", () => {
    const rows = rowsOf({
      [LEAD]: brief("---\nbrief: Lead Watch\n---\n"),
      [`.${LEAD}.tmp`]: { content: "---\nbrief: Lead Watch\n" },
      "leads-hits-2026-11-08.json": { content: "{}" },
      "notes.txt": { content: "hello" },
    });
    expect(rows.map((r: any) => r.file)).toEqual([LEAD]);
  });

  it("reads one brief whole: its front matter, then its Markdown", () => {
    const one = oneOf(
      {
        [LEAD]: brief(
          "---\nbrief: Lead Watch\nsubject: Lead Watch - 2026-11-08 - 3 leads\nsent_at: 2026-11-08T14:17:17Z\n---\n",
          "# Lead Watch - 2026-11-08\n\n1. https://x.com/someone/status/1\n   Asked for:   a landing-page roast\n",
        ),
      },
      LEAD,
    );
    expect(one).toEqual({
      file: LEAD,
      brief: "Lead Watch",
      subject: "Lead Watch - 2026-11-08 - 3 leads",
      sent_at: "2026-11-08T14:17:17Z",
      body: "# Lead Watch - 2026-11-08\n\n1. https://x.com/someone/status/1\n   Asked for:   a landing-page roast",
    });
  });

  it("reads a brief with no front matter as its own body rather than dropping it", () => {
    const one = oneOf({ [LEAD]: { content: "# A brief someone wrote by hand\n" } }, LEAD);
    expect(one).toMatchObject({ brief: null, subject: null, sent_at: null });
    expect(one.body).toBe("# A brief someone wrote by hand");
  });

  it("answers null for a brief that is no longer there, and never reads outside the folder", () => {
    expect(oneOf({ [LEAD]: brief("---\nbrief: Lead Watch\n---\n") }, "../../etc/passwd")).toBe(null);
    expect(oneOf({}, file("2026-11-01T000000Z", "lead-watch", "zzzzzz"))).toBe(null);
  });

  it("reads a name that is a path, a dot-file or not Markdown as no brief", () => {
    const files = { [LEAD]: brief("---\nbrief: Lead Watch\n---\n") };
    for (const name of ["../../etc/passwd", "/etc/passwd", ".hidden.md", "notes.txt", ""]) {
      expect(oneOf(files, name), name).toBe(null);
    }
  });

  describe("a symlink in the folder is no brief (collector#125)", () => {
    const LINK = "2026-11-12T000000Z-x-000000.md";
    const SECRET = "SECRET_LINE=outside-the-briefs-folder";
    const files = { [LEAD]: brief("---\nbrief: Lead Watch\n---\n"), [LINK]: { link: `${SECRET}\n` } };

    it("lists only the regular brief", () => {
      const answer = briefsReader("read", [folder(files)]);
      expect(answer.value.map((r: any) => r.file)).toEqual([LEAD]);
      expect(JSON.stringify(answer)).not.toContain(SECRET);
    });

    it("reads the symlink as no brief, says why, and never shows the file it points to", () => {
      const answer = briefsReader("read_one", [LINK, folder(files)]);
      expect(answer.value).toBe(null);
      expect(answer.reason).toBe("not a plain file this read opens");
      expect(JSON.stringify(answer)).not.toContain(SECRET);
    });

    it("skips a FIFO named like a brief instead of waiting on it forever", () => {
      const dir = folder({ [LEAD]: brief("---\nbrief: Lead Watch\n---\n"), [LINK]: { fifo: true } });
      expect(briefsReader("read", [dir]).value.map((r: any) => r.file)).toEqual([LEAD]);
      expect(briefsReader("read_one", [LINK, dir]).value).toBe(null);
    });
  });

  it("reads no folder as no briefs, the way every other read here reads without its file", () => {
    expect(rowsOf({})).toEqual([]);
    expect(briefsReader("read", [path.join(folder({}), "gone")]).value).toEqual([]);
  });

  describe("a brief with inline images over 2 MB (collector#86)", () => {
    const IMG = `data:image/png;base64,${"A".repeat(1_000_000)}`;
    const IMG2 = `data:image/png;base64,${"B".repeat(1_000_000)}`;
    const withImages = (body: string) => ({ [LEAD]: brief("---\nbrief: What Changed\n---\n", body) });

    it("sends short image references, not the image data, and does not count them against the text limit", () => {
      const body = `# What Changed\n\n- Changed\n  ![Before](${IMG})\n  ![After](${IMG2})\n`;
      expect(Buffer.byteLength(body)).toBeGreaterThan(2_000_000);
      const answer = briefsReader("read_one", [LEAD, folder(withImages(body))]);
      expect(answer.value.truncated).toBeUndefined();
      expect(answer.value.body).toContain("![Before](brief-image:0)");
      expect(answer.value.body).toContain("![After](brief-image:1)");
      expect(answer.value.body).not.toContain("data:image");
    });

    it("serves one image by its index and refuses one over the limit", () => {
      const dir = folder(withImages(`- x\n  ![Before](${IMG})\n`));
      expect(briefsReader("image_at", [LEAD, dir, 0]).value).toBe(IMG);
      expect(briefsReader("image_at", [LEAD, dir, 1]).value).toBe(null);
      const small = briefsReader("image_at", [LEAD, dir, 0, 1000]);
      expect(small.value).toBe(null);
      expect(small.reason).toBe("the image is over the limit");
    });

    it("marks a brief whose text is cut off so the page can say so", () => {
      const dir = folder(withImages(`# Big\n\n${"x".repeat(500)}\n`));
      const answer = briefsReader("read_one", [LEAD, dir, 100]);
      expect(answer.value.truncated).toBe(true);
      expect(answer.value.body).toHaveLength(100);
    });
  });

  it("reads a folder it was handed but cannot list as no briefs, and says why", () => {
    const notes = path.join(folder({ "notes.md": { content: "# Hi\n" } }), "notes.md");
    const answer = briefsReader("read", [notes]);
    expect(answer.value).toEqual([]);
    expect(answer.reason).toContain("could not be listed");
  });
});

describe("an Inbox of briefs on two machines (collector#64)", () => {
  it("reads every machine's briefs as one list, oldest first", async () => {
    fake.machines = [on("workmac", CRON), on("buildbox", LEAD, ILLYISM)];
    const { inbox: list } = await rows();
    expect(list.map((b) => b.file)).toEqual([CRON, ILLYISM, LEAD]);
    expect(list.map((b) => b.machine)).toEqual(["workmac", "buildbox", "buildbox"]);
    expect(list[2].subject).toBe("Lead Watch - 2026-11-08 - 3 leads");
    expect(list.every((b) => !b.read && !b.archived)).toBe(true);
  });

  it("is empty with no briefs anywhere, and says why when a machine could not be read", async () => {
    fake.machines = [
      on("workmac"),
      {
        name: "buildbox",
        local: false,
        error: "ssh: connect to host buildbox port 22: Connection refused",
        read_at: null,
        stale: true,
      },
    ];
    const body = await rows();
    expect(body.inbox).toEqual([]);
    expect(body.archived).toEqual([]);
    expect(body.why).toBe("buildbox could not be read: ssh: connect to host buildbox port 22: Connection refused");
  });
});

describe("opening a brief makes it Read (collector#64)", () => {
  it("reads it on the click, keeps it in the Inbox, and the state is on this machine", async () => {
    fake.machines = [on("buildbox", ILLYISM, LEAD)];
    expect((await post({ machine: "buildbox", file: LEAD, read: true })).status).toBe(200);
    expect(await state()).toEqual({ read: [keyOf({ machine: "buildbox", file: LEAD })], archived: [], done: {} });
    const body = await rows();
    expect(body.inbox.map((b) => b.file)).toEqual([ILLYISM, LEAD]);
    expect(body.inbox[1]).toMatchObject({ read: true, archived: false });
    expect(body.inbox[0].read).toBe(false);
  });

  it("never puts the state file in the repo", async () => {
    const before = fs.existsSync(REPO_STATE);
    await post({ machine: "buildbox", file: LEAD, read: true });
    expect(fs.existsSync(REPO_STATE)).toBe(before);
  });

  it("answers the view after the click, so the page needs one call", async () => {
    fake.machines = [on("buildbox", LEAD)];
    const body = await (await post({ machine: "buildbox", file: LEAD, read: true })).json();
    expect(body.inbox[0]).toMatchObject({ file: LEAD, read: true });
    expect(body.at).toBe(1_763_000_000);
  });
});

describe("Archive takes a brief out of the Inbox (collector#64)", () => {
  it("moves it to the Archived section, newest first, out of the count, and still open", async () => {
    fake.machines = [on("buildbox", ILLYISM, LEAD, CRON)];
    await post({ machine: "buildbox", file: LEAD, read: true });
    await post({ machine: "buildbox", file: CRON, archived: true });
    const body = await rows();
    expect(body.inbox.map((b) => b.file)).toEqual([ILLYISM, LEAD]);
    expect(body.archived.map((b) => b.file)).toEqual([CRON]);
    await post({ machine: "buildbox", file: ILLYISM, archived: true });
    const after = await rows();
    expect(after.archived.map((b) => b.file)).toEqual([ILLYISM, CRON]);
    expect(after.inbox.map((b) => b.file)).toEqual([LEAD]);
    fake.brief = { file: ILLYISM, brief: "Illyism Watch", subject: "x", sent_at: "y", body: "# Illyism Watch\n" };
    const opened = await (await open("buildbox", ILLYISM)).json();
    expect(opened.brief).toMatchObject({ file: ILLYISM, archived: true, body: "# Illyism Watch\n" });
  });

  it("never counts an archived brief on the sidebar", async () => {
    fake.machines = [on("buildbox", ILLYISM, LEAD, CRON)];
    expect((await rows()).inbox).toHaveLength(3);
    await post({ machine: "buildbox", file: LEAD, archived: true });
    expect((await rows()).inbox).toHaveLength(2);
  });
});

describe("opening one brief (collector#64)", () => {
  it("reads that one file on the machine that keeps it, and its state here", async () => {
    fake.brief = {
      file: LEAD,
      brief: "Lead Watch",
      subject: "Lead Watch - 2026-11-08 - 3 leads",
      sent_at: "2026-11-08T14:17:17Z",
      body: "# Lead Watch - 2026-11-08\n\n| Source | Views |\n| --- | --- |\n| Search | 143 |\n",
    };
    await post({ machine: "buildbox", file: LEAD, read: true });
    const body = await (await open("buildbox", LEAD)).json();
    expect(fake.asked).toEqual([LEAD]);
    expect(body.brief).toMatchObject({
      machine: "buildbox",
      file: LEAD,
      read: true,
      archived: false,
      body: "# Lead Watch - 2026-11-08\n\n| Source | Views |\n| --- | --- |\n| Search | 143 |\n",
    });
  });

  it("refuses a machine config.json does not name, and a file name that is a path", async () => {
    fake.brief = { file: LEAD, body: "x" };
    expect((await open("nowhere", LEAD)).status).toBe(404);
    expect((await (await open("nowhere", LEAD)).json()).why).toBe("config.json has no machine named nowhere");
    for (const file of ["../../etc/passwd", "/etc/passwd", ".hidden.md", "notes.txt", ""]) {
      expect((await open("buildbox", file)).status, file).toBe(400);
    }
    expect(fake.asked).toEqual([]);
  });

  it("says the one line when the machine has no such brief", async () => {
    fake.brief = null;
    const r = await open("buildbox", LEAD);
    expect(r.status).toBe(404);
    expect((await r.json()).why).toBe(`buildbox has no brief ${LEAD}`);
  });

  it("serves one inline image of the brief by its index (collector#86)", async () => {
    fake.image = "data:image/png;base64,iVBORw0KGgo=";
    const r = await picture(
      new Request(`http://${HOST}/api/brief/image?machine=buildbox&file=${encodeURIComponent(LEAD)}&n=0`, {
        headers: { host: HOST },
      }),
    );
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await r.arrayBuffer()).toString("base64")).toBe("iVBORw0KGgo=");
    fake.image = null;
    const gone = await picture(
      new Request(`http://${HOST}/api/brief/image?machine=buildbox&file=${encodeURIComponent(LEAD)}&n=1`, {
        headers: { host: HOST },
      }),
    );
    expect(gone.status).toBe(404);
  });
});

describe("briefs marks come from the card store (collector#588)", () => {
  it("imports an existing briefs.json once, keeps the file untouched, and never re-applies it", async () => {
    const readKey = keyOf({ machine: "buildbox", file: LEAD });
    const archivedKey = keyOf({ machine: "buildbox", file: ILLYISM });
    const doneKey = keyOf({ machine: "buildbox", file: CRON });
    fs.writeFileSync(
      STATE,
      JSON.stringify({ read: [readKey], archived: [archivedKey], done: { [doneKey]: [2, 0, 2] } }),
    );
    const before = fs.readFileSync(STATE, "utf8");
    fake.machines = [on("buildbox", LEAD, ILLYISM, CRON)];
    const body = await rows();
    expect(body.inbox.find((b) => b.file === LEAD)?.read).toBe(true);
    expect(body.archived.map((b) => b.file)).toEqual([ILLYISM]);
    expect(await state()).toEqual({ read: [readKey], archived: [archivedKey], done: { [doneKey]: [0, 2] } });

    await post({ machine: "buildbox", file: LEAD, read: false });
    await post({ machine: "buildbox", file: ILLYISM, archived: false });
    const after = await rows();
    expect(after.inbox.find((b) => b.file === LEAD)?.read).toBe(false);
    expect(after.archived).toEqual([]);
    expect(await state()).toEqual({ read: [], archived: [], done: { [doneKey]: [0, 2] } });
    expect(fs.readFileSync(STATE, "utf8")).toBe(before);
  });

  it("starts with no briefs.json and shows no marks", async () => {
    fake.machines = [on("buildbox", LEAD)];
    const body = await rows();
    expect(body.inbox[0]).toMatchObject({ file: LEAD, read: false, archived: false });
    expect(await state()).toEqual({ read: [], archived: [], done: {} });
    expect(fs.existsSync(STATE)).toBe(false);
  });
});

describe("a Briefs state file the page cannot read (collector#64)", () => {
  it("refuses the write, leaves the file byte for byte, and says why on the read", async () => {
    fake.machines = [on("buildbox", LEAD)];
    const broken = '{"read": ["buildbox/a.md",],}\n';
    fs.writeFileSync(STATE, broken);
    const r = await post({ machine: "buildbox", file: LEAD, read: true });
    expect(r.status).toBe(409);
    expect((await r.json()).why).toContain(STATE);
    expect(fs.readFileSync(STATE, "utf8")).toBe(broken);
    const body = await rows();
    expect(body.inbox.map((b) => b.file)).toEqual([LEAD]);
    expect(body.inbox[0].read).toBe(false);
    expect(body.why).toContain(STATE);
  });

  it("reads a hand-edited file for what it is: the string keys, each one once", async () => {
    fs.writeFileSync(STATE, JSON.stringify({ read: [keyOf({ machine: "buildbox", file: LEAD }), 7, null, "x", "x"] }));
    fake.machines = [on("buildbox", LEAD)];
    const body = await rows();
    expect(body.inbox[0]).toMatchObject({ read: true });
    await post({ machine: "buildbox", file: ILLYISM, archived: true });
    expect(await state()).toEqual({
      read: [keyOf({ machine: "buildbox", file: LEAD }), "x"],
      archived: [keyOf({ machine: "buildbox", file: ILLYISM })],
      done: {},
    });
  });
});

describe("what the write route refuses (collector#64)", () => {
  it("refuses a write from another site, and stores nothing", async () => {
    const r = await post(
      { machine: "buildbox", file: LEAD, read: true },
      { host: HOST, origin: "https://evil.example.com", "sec-fetch-site": "cross-site" },
    );
    expect(r.status).toBe(403);
    expect((await r.json()).why).toBe("a write comes from this page only");
    expect(fs.existsSync(STATE)).toBe(false);
  });

  it("refuses a body that is not JSON, one with no machine, a file that is a path, and a write that sets nothing", async () => {
    const empty = new Request(`http://${HOST}/api/briefs`, { method: "POST", headers: { host: HOST } });
    expect((await save(empty)).status).toBe(400);
    for (const body of [
      { file: LEAD, read: true },
      { machine: "buildbox", file: "../../etc/passwd", read: true },
      { machine: "buildbox", file: LEAD },
      { machine: "buildbox", file: LEAD, read: "yes" },
      { machine: "buildbox", file: LEAD, archived: 1 },
      ["buildbox", LEAD],
    ]) {
      expect((await post(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(fs.existsSync(STATE)).toBe(false);
  });

  it("answers a shell or an agent that sends no browser headers, as every other write does", async () => {
    fake.machines = [];
    expect((await post({ machine: "buildbox", file: LEAD, read: true }, { host: HOST })).status).toBe(200);
  });
});

describe("the rules the page shows (collector#64)", () => {
  const at = (file: string, over: Partial<Brief> = {}): Brief => ({
    machine: "buildbox",
    file,
    brief: "Lead Watch",
    subject: "Lead Watch",
    sent_at: null,
    read: false,
    archived: false,
    ...over,
  });

  it("is the Inbox, oldest first, and everything archived is out of it", () => {
    const briefs = [
      at(LEAD),
      at(ILLYISM, { read: true }),
      at(CRON, { archived: true }),
      at(file("2026-11-09T030102Z", "illyism-watch", "aabbcc"), { archived: true }),
    ];
    expect(inbox(briefs).map((b) => b.file)).toEqual([ILLYISM, LEAD]);
    expect(archived(briefs).map((b) => b.file)).toEqual([file("2026-11-09T030102Z", "illyism-watch", "aabbcc"), CRON]);
    expect(inbox([at(LEAD), at(ILLYISM)]).map((b) => b.file)).toEqual([ILLYISM, LEAD]);
  });

  it("counts what the sidebar shows: every brief in the Inbox, read or not", () => {
    expect(inbox([])).toHaveLength(0);
    expect(inbox([at(LEAD, { archived: true })])).toHaveLength(0);
    expect(inbox([at(LEAD, { read: true }), at(ILLYISM), at(CRON, { archived: true })])).toHaveLength(2);
  });

  it("refuses a file name that is a path, and takes the writer's own names", () => {
    expect(isBriefFile(LEAD)).toBe(true);
    expect(isBriefFile("2026-11-08T141717Z-lead-watch-ab12cd.md")).toBe(true);
    for (const bad of ["../../etc/passwd", "/etc/passwd", ".hidden.md", "notes.txt", "a/b.md", "", null, 7])
      expect(isBriefFile(bad), String(bad)).toBe(false);
  });
});
