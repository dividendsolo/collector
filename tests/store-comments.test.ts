import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const STORE = join(ROOT, "store", "server.ts");
const SEED = join(ROOT, "store", "seed.ts");
const REPO = "example-org/collector";
const KEY_NAME = "CARD_STORE_TEST_KEY";
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const ORIGIN = `http://127.0.0.1:4000`;
const TAILNET = "workmac.tailnet.ts.net";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const dir = mkdtempSync(join(tmpdir(), "collector-cards-comments-"));
const configPath = join(dir, "config.json");
const db = join(dir, "cards.db");
const files = join(dir, "files");
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = configPath;
process.env[KEY_NAME] = WORKMAC;

let port = 0;
let server: ChildProcess | undefined;
let output = "";

const base = () => `http://127.0.0.1:${port}`;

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

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined)
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    const answered = await store("/v1/cards")
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (answered) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

const seed = (...args: string[]) =>
  spawnSync("bun", [SEED, ...args], {
    encoding: "utf8",
    env: { ...process.env, CARD_STORE_KEYS: KEYS, CARD_STORE_DB: db },
  });

const store = (path: string, init: RequestInit = {}) =>
  fetch(`${base()}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${WORKMAC}`, "content-type": "application/json", ...init.headers },
  });

const bytesOf = (path: string) => fetch(`${base()}${path}`, { headers: { authorization: `Bearer ${WORKMAC}` } });

const comment = (number: number, body: unknown) =>
  store(`/v1/cards/${REPO}/${number}/comments`, { method: "POST", body: JSON.stringify(body) });

const image = (name = "shot.png", type = "image/png", data = PNG.toString("base64")) => ({ name, type, data });

const pageRequest = (path: string, init: RequestInit = {}, host = "127.0.0.1:4000") =>
  new Request(`${ORIGIN}${path}`, {
    ...init,
    headers: { host, "sec-fetch-site": "same-origin", ...init.headers },
  });

const phoneRequest = (path: string, init: RequestInit = {}) =>
  pageRequest(
    path,
    {
      ...init,
      headers: { "tailscale-user-login": "someone@example.com", "x-forwarded-for": "100.64.0.7", ...init.headers },
    },
    TAILNET,
  );

let POST_COMMENT: (req: Request) => Response | Promise<Response>;
let GET_ATTACHMENT: (req: Request) => Response | Promise<Response>;
let GET_CARD: (req: Request) => Response | Promise<Response>;

const form = (fields: Record<string, string>, file?: { name: string; body: Buffer; type: string }) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  if (file) data.set("file", new Blob([new Uint8Array(file.body)], { type: file.type }), file.name);
  return data;
};

beforeAll(async () => {
  port = await freePort();
  writeFileSync(
    configPath,
    JSON.stringify({ projects: [REPO], store: { url: base(), key: KEY_NAME }, serve_devices: ["100.64.0.7"] }),
  );
  server = spawn("bun", [STORE], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: db,
      CARD_STORE_FILES: files,
      CARD_STORE_PORT: String(port),
      CARD_STORE_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.on("data", (chunk) => {
    output += String(chunk);
  });
  server.stderr?.on("data", (chunk) => {
    output += String(chunk);
  });
  await ready();
  seed(
    "--repo",
    REPO,
    "--number",
    "1",
    "--title",
    "A card a screenshot lands on",
    "--status",
    "needs-triage",
    "--priority",
    "P2",
    "--type",
    "bug",
    "--area",
    "agents",
    "--who",
    "owner",
  );
  const route = await import("@/app/api/card-store/route");
  POST_COMMENT = route.POST;
  GET_CARD = route.GET;
  const attachment = await import("@/app/api/card-store/attachment/route");
  GET_ATTACHMENT = attachment.GET;
}, 40_000);

afterAll(() => {
  server?.kill();
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  delete process.env[KEY_NAME];
  rmSync(dir, { recursive: true, force: true });
});

describe("a comment with a screenshot in the store (collector#423)", () => {
  it("writes the file into the card's own folder and answers the comment with its attachment", async () => {
    const answer = await comment(1, { who: "owner", body: "Here is the shot.", attachments: [image()] });
    expect(answer.status).toBe(200);
    const said = await answer.json();
    expect(said.comment.body).toBe("Here is the shot.");
    expect(said.comment.who).toBe("owner");
    expect(said.comment.attachments).toHaveLength(1);
    const attachment = said.comment.attachments[0];
    expect(attachment.name).toBe("shot.png");
    expect(attachment.type).toBe("image/png");
    expect(attachment.size).toBe(PNG.length);
    const file = join(files, REPO, "1", `${attachment.id}.png`);
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file).equals(PNG)).toBe(true);
  });

  it("reads the card's comments oldest first, each with its images", async () => {
    await comment(1, { who: "owner", body: "A second one." });
    const said = await (await store(`/v1/cards/${REPO}/1/comments`)).json();
    expect(said.comments.map((one: { body: string }) => one.body)).toEqual(["Here is the shot.", "A second one."]);
    expect(said.comments[0].attachments[0].type).toBe("image/png");
    expect(said.comments[1].attachments).toEqual([]);
  });

  it("keeps the comment in the card's own history", async () => {
    const said = await (await store(`/v1/cards/${REPO}/1/events`)).json();
    expect(said.events.some((event: { field: string }) => event.field === "comment")).toBe(true);
  });

  it("answers the attachment's own bytes, and only for the card that holds it", async () => {
    const said = await (await store(`/v1/cards/${REPO}/1/comments`)).json();
    const id = said.comments[0].attachments[0].id;
    const answer = await bytesOf(`/v1/cards/${REPO}/1/attachments/${id}`);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await answer.arrayBuffer()).equals(PNG)).toBe(true);

    seed(
      "--repo",
      "scratch/two",
      "--number",
      "2",
      "--title",
      "Somewhere else",
      "--status",
      "needs-triage",
      "--priority",
      "P2",
      "--type",
      "chore",
      "--area",
      "agents",
      "--who",
      "owner",
    );
    expect((await store(`/v1/cards/scratch/two/2/attachments/${id}`)).status).toBe(404);
    expect((await store(`/v1/cards/${REPO}/1/attachments/9999`)).status).toBe(404);
    expect((await store(`/v1/cards/${REPO}/2/comments`)).status).toBe(404);
  });

  it("refuses what it cannot store and keeps nothing", async () => {
    const before = await (await store(`/v1/cards/${REPO}/1/comments`)).json();
    expect((await comment(1, { body: "no author", attachments: [image()] })).status).toBe(400);
    expect((await comment(1, { who: "owner", body: "   " })).status).toBe(400);
    expect(
      (await comment(1, { who: "owner", body: "svg", attachments: [image("x.svg", "image/svg+xml")] })).status,
    ).toBe(400);
    const big = Buffer.alloc(9 * 1024 * 1024).toString("base64");
    expect(
      (await comment(1, { who: "owner", body: "big", attachments: [image("big.png", "image/png", big)] })).status,
    ).toBe(400);
    const many = Array.from({ length: 6 }, (_, i) => image(`shot-${i}.png`));
    expect((await comment(1, { who: "owner", body: "many", attachments: many })).status).toBe(400);
    const after = await (await store(`/v1/cards/${REPO}/1/comments`)).json();
    expect(after.comments).toHaveLength(before.comments.length);
  });

  it("refuses a repo that would write outside the card's folder", async () => {
    for (const repo of ["..%2F..%2Fetc", "a%00b%2Fc", "scratch%2Fone%2Ftwo"]) {
      const answer = await fetch(`${base()}/v1/cards/${repo}/1/comments`, {
        method: "POST",
        headers: { authorization: `Bearer ${WORKMAC}`, "content-type": "application/json" },
        body: JSON.stringify({ who: "owner", body: "escape", attachments: [image()] }),
      });
      expect(answer.status, repo).toBe(400);
    }
  });
});

describe("the card page posts a comment with a screenshot (collector#423)", () => {
  it("takes the page's form and answers the card with its comments", async () => {
    const answer = await POST_COMMENT(
      pageRequest("/api/card-store", {
        method: "POST",
        body: form(
          { repo: "collector", n: "1", body: "From the page." },
          { name: "page.png", body: PNG, type: "image/png" },
        ),
      }),
    );
    expect(answer.status).toBe(200);
    const said = await answer.json();
    expect(said.card.repo).toBe(REPO);
    expect(said.comments.at(-1).body).toBe("From the page.");
    expect(said.comments.at(-1).attachments[0].name).toBe("page.png");
  });

  it("reads a comment's image back through the page's own route", async () => {
    const read = await GET_CARD(pageRequest("/api/card-store?repo=collector&n=1"));
    const said = await read.json();
    const attachment = said.comments.at(-1).attachments[0];
    const answer = await GET_ATTACHMENT(
      pageRequest(`/api/card-store/attachment?repo=collector&n=1&id=${attachment.id}`),
    );
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await answer.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it("keeps a comment from the phone", async () => {
    const answer = await POST_COMMENT(
      phoneRequest("/api/card-store", {
        method: "POST",
        body: form({ repo: "collector", n: "1", body: "From the phone." }),
      }),
    );
    expect(answer.status).toBe(200);
  });

  it("refuses a body with neither words nor a picture", async () => {
    const answer = await POST_COMMENT(
      pageRequest("/api/card-store", { method: "POST", body: form({ repo: "collector", n: "1" }) }),
    );
    expect(answer.status).toBe(400);
  });
});

describe("a file attached to a comment that already exists (collector#539)", () => {
  const attach = (repo: string, number: number, id: number, body: unknown) =>
    store(`/v1/cards/${repo}/${number}/comments/${id}/attachments`, { method: "POST", body: JSON.stringify(body) });

  const commentsOfCard = async () => (await (await store(`/v1/cards/${REPO}/1/comments`)).json()).comments;

  it("adds the file to that comment, and to no new comment and no new event", async () => {
    const made = await (await comment(1, { who: "owner", body: "A comment the import repairs." })).json();
    const target = made.comment;
    const before = await commentsOfCard();
    const eventsBefore = await (await store(`/v1/cards/${REPO}/1/events`)).json();
    const cardBefore = await (await store(`/v1/cards/${REPO}/1`)).json();

    const answer = await attach(REPO, 1, target.id, { attachments: [image("repair.png")] });
    expect(answer.status).toBe(200);
    const said = await answer.json();
    expect(said.comment.id).toBe(target.id);
    expect(said.comment.body).toBe("A comment the import repairs.");
    expect(said.comment.attachments.map((one: { name: string }) => one.name)).toEqual(["repair.png"]);

    const added = said.comment.attachments[0];
    const file = join(files, REPO, "1", `${added.id}.png`);
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file).equals(PNG)).toBe(true);

    const bytes = await bytesOf(`/v1/cards/${REPO}/1/attachments/${added.id}`);
    expect(bytes.status).toBe(200);
    expect(Buffer.from(await bytes.arrayBuffer()).equals(PNG)).toBe(true);

    const after = await commentsOfCard();
    expect(after.map((one: { id: number }) => one.id)).toEqual(before.map((one: { id: number }) => one.id));
    const under = after.find((one: { id: number }) => one.id === target.id);
    expect(under.attachments.map((one: { id: number }) => one.id)).toEqual([added.id]);

    const eventsAfter = await (await store(`/v1/cards/${REPO}/1/events`)).json();
    expect(eventsAfter.events).toEqual(eventsBefore.events);

    const cardAfter = await (await store(`/v1/cards/${REPO}/1`)).json();
    expect(cardAfter.card.updatedAt).toBe(cardBefore.card.updatedAt);
  });

  it("refuses a comment id of another card, and a card it does not hold", async () => {
    seed(
      "--repo",
      "scratch/three",
      "--number",
      "3",
      "--title",
      "A card with no comments",
      "--status",
      "needs-triage",
      "--priority",
      "P2",
      "--type",
      "chore",
      "--area",
      "agents",
      "--who",
      "owner",
    );
    const made = await (await comment(1, { who: "owner", body: "Only card 1 holds this." })).json();
    expect((await attach("scratch/three", 3, made.comment.id, { attachments: [image()] })).status).toBe(404);
    expect((await attach(REPO, 1, 99_999, { attachments: [image()] })).status).toBe(404);
    expect((await attach("scratch/three", 99, made.comment.id, { attachments: [image()] })).status).toBe(404);
  });

  it("refuses a file it cannot store, and writes nothing", async () => {
    const made = await (await comment(1, { who: "owner", body: "Waiting for its picture." })).json();
    const target = made.comment;
    const before = await commentsOfCard();
    const big = Buffer.alloc(9 * 1024 * 1024).toString("base64");

    expect((await attach(REPO, 1, target.id, { attachments: [image("x.svg", "image/svg+xml")] })).status).toBe(400);
    expect((await attach(REPO, 1, target.id, { attachments: [image("big.png", "image/png", big)] })).status).toBe(400);
    expect((await attach(REPO, 1, target.id, { attachments: [image("empty.png", "image/png", "")] })).status).toBe(400);
    expect((await attach(REPO, 1, target.id, { attachments: [] })).status).toBe(400);

    expect(await commentsOfCard()).toEqual(before);
  });

  it("takes twenty files a call and fifty in all, and refuses the fifty-first with nothing written", async () => {
    const made = await (await comment(1, { who: "owner", body: "The comment the repair fills." })).json();
    const target = made.comment;

    const twenty = Array.from({ length: 20 }, (_, index) => image(`shot-${index}.png`));
    const first = await attach(REPO, 1, target.id, { attachments: twenty });
    expect(first.status).toBe(200);
    expect((await first.json()).comment.attachments).toHaveLength(20);

    const eighteen = Array.from({ length: 18 }, (_, index) => image(`repair-${index}.png`));
    const repaired = await attach(REPO, 1, target.id, { attachments: eighteen });
    expect(repaired.status).toBe(200);
    expect((await repaired.json()).comment.attachments).toHaveLength(38);

    const twelve = Array.from({ length: 12 }, (_, index) => image(`more-${index}.png`));
    const full = await attach(REPO, 1, target.id, { attachments: twelve });
    expect(full.status).toBe(200);
    expect((await full.json()).comment.attachments).toHaveLength(50);

    const before = await commentsOfCard();
    const held = readdirSync(join(files, REPO, "1")).length;
    expect((await attach(REPO, 1, target.id, { attachments: [image("fifty-first.png")] })).status).toBe(400);
    expect(await commentsOfCard()).toEqual(before);
    expect(readdirSync(join(files, REPO, "1")).length).toBe(held);
  });

  it("refuses twenty-one files in one request, and writes nothing", async () => {
    const made = await (await comment(1, { who: "owner", body: "No room for twenty-one." })).json();
    const target = made.comment;
    const before = await commentsOfCard();
    const held = readdirSync(join(files, REPO, "1")).length;
    const many = Array.from({ length: 21 }, (_, index) => image(`one-${index}.png`));

    expect((await attach(REPO, 1, target.id, { attachments: many })).status).toBe(400);
    expect(await commentsOfCard()).toEqual(before);
    expect(readdirSync(join(files, REPO, "1")).length).toBe(held);
  });
});

describe("the store's comments feed (collector#551)", () => {
  const feed = (query: string) => store(`/v1/comments?${query}`);
  const onFeedCard = (body: string, number = 700) =>
    store(`/v1/cards/${REPO}/${number}/comments`, { method: "POST", body: JSON.stringify({ who: "owner", body }) });

  it("answers the comments that start with the words of one kind, newest first, with their card", async () => {
    seed(
      "--repo",
      REPO,
      "--number",
      "700",
      "--title",
      "A card the feed reads",
      "--status",
      "needs-triage",
      "--priority",
      "P2",
      "--type",
      "feature",
      "--area",
      "agents",
      "--who",
      "owner",
    );
    await onFeedCard("**Message from `collector-builder` to `operator`** (reply to none)\n\nthe first");
    await onFeedCard("just a comment");
    await onFeedCard("**Message from `operator` to `collector-builder`** (reply to collector#551/1)\n\nthe second");
    await onFeedCard("**Message read** by `operator`: `collector#551/1`. read it");

    const said = await (await feed(`first=${encodeURIComponent("**Message from ")}&limit=10`)).json();
    expect(said.comments.map((one: { body: string }) => one.body.split("\n\n")[1])).toEqual([
      "the second",
      "the first",
    ]);
    expect(said.comments[0]).toMatchObject({ repo: REPO, number: 700, who: "owner" });
    expect(typeof said.comments[0].id).toBe("number");
    expect(typeof said.comments[0].at).toBe("string");

    const read = await (await feed(`first=${encodeURIComponent("**Message read** by ")}&limit=10`)).json();
    expect(read.comments.map((one: { body: string }) => one.body)).toEqual([
      "**Message read** by `operator`: `collector#551/1`. read it",
    ]);
  });

  it("keeps to its limit, and answers the newest first", async () => {
    const said = await (await feed(`first=${encodeURIComponent("**Message from ")}&limit=1`)).json();
    expect(said.comments).toHaveLength(1);
    expect(said.comments[0].body).toContain("the second");
  });

  it("refuses a parameter it does not know, and a limit outside its range", async () => {
    expect((await feed("nope=1")).status).toBe(400);
    expect((await feed("limit=0")).status).toBe(400);
    expect((await feed("limit=1001")).status).toBe(400);
    expect((await feed(`first=${encodeURIComponent("**Message from ")}`)).status).toBe(200);
  });
});
