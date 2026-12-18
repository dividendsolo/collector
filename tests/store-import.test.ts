import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const STORE = join(ROOT, "store", "server.ts");
const REPO = "example-org/collector";
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const CREATED = "2026-11-20T09:15:00Z";
const UPDATED = "2026-11-21T10:00:00Z";
const OLDEST = "2026-11-20T12:00:00Z";
const NEWEST = "2026-11-21T09:00:00Z";

const dir = mkdtempSync(join(tmpdir(), "collector-cards-import-"));
const db = join(dir, "cards.db");
const files = join(dir, "files");
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG = Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9", "hex");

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
    const answer = await fetch(`${base()}/v1/cards`, { headers: { authorization: `Bearer ${WORKMAC}` } }).catch(
      () => null,
    );
    if (answer?.status === 200) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

const api = (path: string, init: RequestInit = {}) =>
  fetch(`${base()}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${WORKMAC}`, "content-type": "application/json", ...init.headers },
  });

const post = (path: string, body: unknown) => api(path, { method: "POST", body: JSON.stringify(body) });

const at = (iso: string) => new Date(iso).toISOString();

const cardOf = (over: Record<string, unknown> = {}) => ({
  repo: REPO,
  number: 920,
  title: "An issue as it stands on GitHub",
  body: "The description, as Markdown.",
  status: "ready-for-agent",
  priority: "P1",
  type: "feature",
  area: "agents",
  createdAt: CREATED,
  updatedAt: UPDATED,
  who: "owner",
  comments: [
    { who: "builder-454", at: NEWEST, body: "The second comment, newest." },
    { who: "owner", at: OLDEST, body: "The first comment, oldest." },
  ],
  ...over,
});

beforeAll(async () => {
  port = await freePort();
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
}, 40_000);

afterAll(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

describe("an import keeps a GitHub issue as it stands (collector#454)", () => {
  it("answers the card at its own number and times, its comments oldest first with each own who and at", async () => {
    const answer = await post("/v1/import", cardOf());
    expect(answer.status).toBe(201);
    const { card, events } = await answer.json();
    expect(card).toMatchObject({
      repo: REPO,
      number: 920,
      title: "An issue as it stands on GitHub",
      body: "The description, as Markdown.",
      status: "ready-for-agent",
      priority: "P1",
      type: "feature",
      area: "agents",
      claim: null,
    });
    expect(card.createdAt).toBe(at(CREATED));
    expect(card.updatedAt).toBe(at(UPDATED));

    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({ at: at(CREATED), who: "owner", field: "import", oldValue: null, newValue: null });

    const view = await (await api(`/v1/cards/${REPO}/920`)).json();
    expect(view.card.number).toBe(920);
    expect(view.card.title).toBe("An issue as it stands on GitHub");
    expect(view.card.createdAt).toBe(at(CREATED));
    expect(view.card.updatedAt).toBe(at(UPDATED));

    const { comments } = await (await api(`/v1/cards/${REPO}/920/comments`)).json();
    expect(
      comments.map((comment: { who: string; at: string; body: string }) => [comment.who, comment.at, comment.body]),
    ).toEqual([
      ["owner", at(OLDEST), "The first comment, oldest."],
      ["builder-454", at(NEWEST), "The second comment, newest."],
    ]);
    expect(comments.every((comment: { id: number }) => Number.isInteger(comment.id))).toBe(true);

    const { cards } = await (await api(`/v1/search?q=oldest`)).json();
    expect(cards.map((found: { number: number }) => found.number)).toEqual([920]);
  });

  it("refuses a number the repo already holds with 409, and writes nothing", async () => {
    const again = await post("/v1/import", cardOf({ title: "Another title for the same number" }));
    expect(again.status).toBe(409);
    expect((await again.json()).error).toContain("920");

    const view = await (await api(`/v1/cards/${REPO}/920`)).json();
    expect(view.card.title).toBe("An issue as it stands on GitHub");
    const { events } = await (await api(`/v1/cards/${REPO}/920/events`)).json();
    expect(events).toHaveLength(3);
    const { comments } = await (await api(`/v1/cards/${REPO}/920/comments`)).json();
    expect(comments).toHaveLength(2);

    const made = await post("/v1/cards", {
      repo: REPO,
      title: "A card made here",
      status: "needs-triage",
      priority: "P2",
      type: "chore",
      area: "infra",
      who: "owner",
    });
    expect((await made.json()).card.number).toBe(921);
    expect((await post("/v1/import", cardOf({ number: 921 }))).status).toBe(409);
  });

  it("refuses a value outside its list or a time it cannot read with 400, and writes nothing", async () => {
    const refused = [
      cardOf({ number: 930, title: "" }),
      cardOf({ number: 930, status: "made-up" }),
      cardOf({ number: 930, priority: "P9" }),
      cardOf({ number: 930, type: "idea" }),
      cardOf({ number: 930, area: "bugs" }),
      cardOf({ number: 930, createdAt: "yesterday" }),
      cardOf({ number: 930, createdAt: "2026-11-20" }),
      cardOf({ number: 930, createdAt: "2026-02-31T09:15:00Z" }),
      cardOf({ number: 930, updatedAt: "2026-11-19T09:15:00Z" }),
      cardOf({ number: 930, comments: [{ who: "owner", at: "not a time", body: "a comment" }] }),
      cardOf({ number: 930, comments: [{ who: "owner", at: "2026-11-19T09:15:00Z", body: "a comment" }] }),
      cardOf({ number: 930, who: undefined }),
      cardOf({ number: 0 }),
      cardOf({ number: "930" }),
      cardOf({ number: 930, labels: [] }),
    ];
    for (const body of refused) expect((await post("/v1/import", body)).status).toBe(400);

    expect((await (await post("/v1/import", cardOf({ number: 930, status: "made-up" }))).json()).error).toContain(
      "status",
    );
    expect((await api(`/v1/cards/${REPO}/930`)).status).toBe(404);
    const { cards } = await (await api(`/v1/cards?repo=${REPO}`)).json();
    expect(cards.map((card: { number: number }) => card.number)).toEqual([920, 921]);
  });

  it("answers no key, and names a method the import does not answer", async () => {
    expect((await fetch(`${base()}/v1/import`, { method: "POST", body: "{}" })).status).toBe(401);
    expect((await api("/v1/import")).status).toBe(405);
  });
});

const image = (name = "shot.png", type = "image/png", data = PNG.toString("base64")) => ({ name, type, data });

const images = (count: number) => Array.from({ length: count }, (_, index) => image(`shot-${index}.png`));

describe("an import keeps each comment's and the description's screenshots (collector#462)", () => {
  it("answers the description's JPEG on the card and the second comment's PNG at that comment's own date", async () => {
    const answer = await post(
      "/v1/import",
      cardOf({
        number: 950,
        title: "An issue as it stands on GitHub, with its screenshots",
        body: "The description, with its own shot.",
        attachments: [image("description.jpg", "image/jpeg", JPEG.toString("base64"))],
        comments: [
          {
            who: "builder-454",
            at: NEWEST,
            body: "The second comment, with its shot.",
            attachments: [image("second.png")],
          },
          { who: "owner", at: OLDEST, body: "The first comment, oldest." },
        ],
      }),
    );
    expect(answer.status).toBe(201);
    const { card } = await answer.json();
    expect(card.attachments).toEqual([
      expect.objectContaining({ name: "description.jpg", type: "image/jpeg", size: JPEG.length }),
    ]);

    const view = await (await api(`/v1/cards/${REPO}/950`)).json();
    expect(view.card.attachments).toEqual(card.attachments);

    const { comments } = await (await api(`/v1/cards/${REPO}/950/comments`)).json();
    expect(comments).toHaveLength(2);
    expect(comments[0]).toMatchObject({ who: "owner", at: at(OLDEST), body: "The first comment, oldest." });
    expect(comments[0].attachments).toEqual([]);
    expect(comments[1]).toMatchObject({ who: "builder-454", at: at(NEWEST) });
    expect(comments[1].attachments).toEqual([
      expect.objectContaining({ name: "second.png", type: "image/png", size: PNG.length }),
    ]);

    const png = await api(`/v1/cards/${REPO}/950/attachments/${comments[1].attachments[0].id}`);
    expect(png.status).toBe(200);
    expect(png.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await png.arrayBuffer())).toEqual(PNG);

    const jpeg = await api(`/v1/cards/${REPO}/950/attachments/${card.attachments[0].id}`);
    expect(jpeg.status).toBe(200);
    expect(jpeg.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await jpeg.arrayBuffer())).toEqual(JPEG);

    const folder = join(files, REPO, "950");
    expect(readFileSync(join(folder, `${comments[1].attachments[0].id}.png`))).toEqual(PNG);
    expect(readFileSync(join(folder, `${card.attachments[0].id}.jpg`))).toEqual(JPEG);
  });

  it("refuses an SVG, the twenty-first file and an empty file with 400, and writes no card and no file", async () => {
    const refused = [
      cardOf({ number: 951, attachments: [image("map.svg", "image/svg+xml")] }),
      cardOf({
        number: 951,
        comments: [
          {
            who: "owner",
            at: NEWEST,
            body: "Twenty-one files.",
            attachments: images(21),
          },
        ],
      }),
      cardOf({ number: 951, attachments: [{ name: "empty.png", type: "image/png", data: "" }] }),
      cardOf({ number: 951, attachments: [{ name: "odd.png", type: "image/png", data: "not base64!" }] }),
      cardOf({
        number: 951,
        attachments: [
          {
            name: "huge.png",
            type: "image/png",
            data: Buffer.alloc(8 * 1024 * 1024 + 1).toString("base64"),
          },
        ],
      }),
      cardOf({
        number: 951,
        comments: [{ who: "owner", at: NEWEST, body: "svg", attachments: [image("a.svg", "image/svg+xml")] }],
      }),
    ];
    for (const body of refused) expect((await post("/v1/import", body)).status).toBe(400);

    expect((await api(`/v1/cards/${REPO}/951`)).status).toBe(404);
    const { cards } = await (await api(`/v1/cards?repo=${REPO}`)).json();
    expect(cards.map((card: { number: number }) => card.number)).toEqual([920, 921, 950]);
    expect(existsSync(join(files, REPO, "951"))).toBe(false);
  });
});

describe("an import keeps more than five screenshots on a comment (collector#464)", () => {
  it("answers 201 for a comment with six images, and the comments read lists all six", async () => {
    const answer = await post(
      "/v1/import",
      cardOf({
        number: 960,
        title: "An issue as GitHub holds it, six shots on one comment",
        comments: [{ who: "owner", at: NEWEST, body: "Six shots.", attachments: images(6) }],
      }),
    );
    expect(answer.status).toBe(201);

    const { comments } = await (await api(`/v1/cards/${REPO}/960/comments`)).json();
    expect(comments).toHaveLength(1);
    const written = comments[0].attachments;
    expect(written).toHaveLength(6);
    expect(written.map((file: { name: string }) => file.name)).toEqual(images(6).map((file) => file.name));

    const first = await api(`/v1/cards/${REPO}/960/attachments/${written[0].id}`);
    expect(first.status).toBe(200);
    expect(Buffer.from(await first.arrayBuffer())).toEqual(PNG);
    const folder = join(files, REPO, "960");
    for (const file of written) expect(existsSync(join(folder, `${file.id}.png`))).toBe(true);
  });

  it("answers 201 for twenty images on the description and twenty on one comment", async () => {
    const answer = await post(
      "/v1/import",
      cardOf({
        number: 961,
        title: "An issue as GitHub holds it, twenty shots on the description and on a comment",
        attachments: images(20),
        comments: [{ who: "owner", at: NEWEST, body: "Twenty shots.", attachments: images(20) }],
      }),
    );
    expect(answer.status).toBe(201);

    const { card } = await (await api(`/v1/cards/${REPO}/961`)).json();
    expect(card.attachments).toHaveLength(20);
    const { comments } = await (await api(`/v1/cards/${REPO}/961/comments`)).json();
    expect(comments[0].attachments).toHaveLength(20);
  });

  it("refuses the twenty-first image on a comment and on the description with 400, and writes nothing", async () => {
    const refused = [
      cardOf({
        number: 962,
        comments: [{ who: "owner", at: NEWEST, body: "Twenty-one shots.", attachments: images(21) }],
      }),
      cardOf({ number: 962, attachments: images(21) }),
    ];
    for (const body of refused) expect((await post("/v1/import", body)).status).toBe(400);

    expect((await api(`/v1/cards/${REPO}/962`)).status).toBe(404);
    expect(existsSync(join(files, REPO, "962"))).toBe(false);
  });
});

describe("a comment holds fifty files, twenty a request (collector#545)", () => {
  const repair = (number: number, id: number, body: unknown) =>
    post(`/v1/cards/${REPO}/${number}/comments/${id}/attachments`, body);

  it("takes eighteen more files on a comment the import gave twenty, and refuses the fifty-first", async () => {
    const answer = await post(
      "/v1/import",
      cardOf({
        number: 963,
        title: "An issue as GitHub holds it, thirty-eight shots on one comment",
        comments: [{ who: "owner", at: NEWEST, body: "Thirty-eight screenshots.", attachments: images(20) }],
      }),
    );
    expect(answer.status).toBe(201);

    const { comments } = await (await api(`/v1/cards/${REPO}/963/comments`)).json();
    const target = comments[0];
    expect(target.attachments).toHaveLength(20);

    const repaired = await repair(963, target.id, { attachments: images(18) });
    expect(repaired.status).toBe(200);
    expect((await repaired.json()).comment.attachments).toHaveLength(38);

    const twelve = Array.from({ length: 12 }, (_, index) => image(`more-${index}.png`));
    const full = await repair(963, target.id, { attachments: twelve });
    expect(full.status).toBe(200);
    expect((await full.json()).comment.attachments).toHaveLength(50);

    const folder = join(files, REPO, "963");
    expect(readdirSync(folder)).toHaveLength(50);
    expect((await repair(963, target.id, { attachments: [image("fifty-first.png")] })).status).toBe(400);
    expect(readdirSync(folder)).toHaveLength(50);
  });
});

describe("a refresh brings a card the store already holds up to GitHub (collector#547)", () => {
  const REFRESHED = "2026-11-22T08:00:00Z";
  const BLOCKER = 971;

  const firstImport = () =>
    cardOf({
      number: 970,
      title: "An issue as GitHub first had it",
      body: "The first description.",
      attachments: [image("first.png")],
      comments: [{ who: "owner", at: OLDEST, body: "The first comment, oldest." }],
    });

  const refreshImport = () =>
    cardOf({
      number: 970,
      refresh: true,
      title: "The issue as GitHub has it now",
      body: "The description, changed on GitHub.",
      status: "needs-info",
      updatedAt: REFRESHED,
      who: "importer",
      attachments: [image("first.png"), image("second.png")],
      comments: [
        { who: "builder-547", at: NEWEST, body: "The second comment, newest.", attachments: [image("shot.png")] },
        { who: "owner", at: OLDEST, body: "The first comment, oldest." },
      ],
    });

  it("writes the fields that moved, adds the comments and files it lacks and keeps what it had", async () => {
    expect((await post("/v1/import", cardOf({ number: BLOCKER, title: "The blocker" }))).status).toBe(201);
    const made = await post("/v1/import", firstImport());
    expect(made.status).toBe(201);
    const held = (await made.json()).card;

    const marked = await api(`/v1/cards/${REPO}/970`, {
      method: "PATCH",
      body: JSON.stringify({ who: "owner", labels: ["local"], blockedBy: [`${REPO}#${BLOCKER}`] }),
    });
    expect(marked.status).toBe(200);

    const answer = await post("/v1/import", refreshImport());
    expect(answer.status).toBe(201);

    const { card } = await (await api(`/v1/cards/${REPO}/970`)).json();
    expect(card.title).toBe("The issue as GitHub has it now");
    expect(card.body).toBe("The description, changed on GitHub.");
    expect(card.status).toBe("needs-info");
    expect(card.createdAt).toBe(at(CREATED));
    expect(card.updatedAt).toBe(at(REFRESHED));
    expect(card.labels).toEqual(["local"]);
    expect(card.blockedBy.map((blocker: { number: number }) => blocker.number)).toEqual([BLOCKER]);

    expect(card.attachments.map((file: { name: string }) => file.name)).toEqual(["first.png", "second.png"]);
    expect(card.attachments[0].id).toBe(held.attachments[0].id);
    for (const file of card.attachments) expect(existsSync(join(files, REPO, "970", `${file.id}.png`))).toBe(true);

    const { comments } = await (await api(`/v1/cards/${REPO}/970/comments`)).json();
    expect(comments.map((comment: { who: string; at: string }) => [comment.who, comment.at])).toEqual([
      ["owner", at(OLDEST)],
      ["builder-547", at(NEWEST)],
    ]);
    const shot = comments[1].attachments[0];
    const bytes = await api(`/v1/cards/${REPO}/970/attachments/${shot.id}`);
    expect(Buffer.from(await bytes.arrayBuffer())).toEqual(PNG);

    const { events } = await (await api(`/v1/cards/${REPO}/970/events`)).json();
    expect(events[0]).toMatchObject({ field: "import", who: "owner" });
    const fields = events.filter((event: { who: string }) => event.who === "importer");
    expect(fields).toEqual([
      expect.objectContaining({
        field: "title",
        oldValue: "An issue as GitHub first had it",
        newValue: "The issue as GitHub has it now",
      }),
      expect.objectContaining({
        field: "body",
        oldValue: "The first description.",
        newValue: "The description, changed on GitHub.",
      }),
      expect.objectContaining({ field: "status", oldValue: "ready-for-agent", newValue: "needs-info" }),
      expect.objectContaining({ field: "updated-at", newValue: at(REFRESHED) }),
    ]);
    expect(events.filter((event: { field: string }) => event.field === "comment")).toHaveLength(2);
    expect(events.filter((event: { field: string }) => event.field === "label")).toHaveLength(1);
    expect(events.filter((event: { field: string }) => event.field === "blocked-by")).toHaveLength(1);
  });

  it("answers 200 and writes nothing when the card already matches", async () => {
    const before = await (await api(`/v1/cards/${REPO}/970/events`)).json();
    const again = await post("/v1/import", refreshImport());
    expect(again.status).toBe(200);

    const after = await (await api(`/v1/cards/${REPO}/970/events`)).json();
    expect(after.events).toEqual(before.events);

    const { comments } = await (await api(`/v1/cards/${REPO}/970/comments`)).json();
    expect(comments).toHaveLength(2);
    const { card } = await (await api(`/v1/cards/${REPO}/970`)).json();
    expect(card.attachments).toHaveLength(2);
    expect(card.title).toBe("The issue as GitHub has it now");
  });

  it("refuses a refresh whose body moves createdAt with 400, and writes nothing", async () => {
    expect(
      (await post("/v1/import", cardOf({ number: 972, title: "A card as GitHub had it", comments: [] }))).status,
    ).toBe(201);

    const answer = await post(
      "/v1/import",
      cardOf({ number: 972, refresh: true, title: "Moved", comments: [], createdAt: "2026-11-19T09:15:00Z" }),
    );
    expect(answer.status).toBe(400);
    expect((await answer.json()).error).toContain("createdAt");

    const { card } = await (await api(`/v1/cards/${REPO}/972`)).json();
    expect(card.title).toBe("A card as GitHub had it");
    const { events } = await (await api(`/v1/cards/${REPO}/972/events`)).json();
    expect(events).toHaveLength(1);
  });
});
