import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ROUTE = join(ROOT, "store", "server.ts");
const SEED = join(ROOT, "store", "seed.ts");
const WORKMAC = "0123456789abcdef0123456789abcdef";
const BUILDBOX = "abcdefabcdefabcdefabcdefabcdefab";
const KEYS = JSON.stringify({ workmac: WORKMAC, buildbox: BUILDBOX });
const LEASE_MS = 15 * 60 * 1000;

const WORKMAC_KEY = `Bearer ${WORKMAC}`;
const BUILDBOX_KEY = `Bearer ${BUILDBOX}`;

let dir = "";
let db = "";
let port = 0;
let server: ChildProcess | undefined;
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

const call = (path: string, key: string | null = WORKMAC_KEY, body?: unknown) =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: key ? { authorization: key, "content-type": "application/json" } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const patchCard = (path: string, key: string, body: unknown) =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    method: "PATCH",
    headers: { authorization: key, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const seed = (repo: string, number: number, status: string) =>
  spawnSync(
    "bun",
    [
      SEED,
      "--repo",
      repo,
      "--number",
      String(number),
      "--title",
      `card ${number}`,
      "--status",
      status,
      "--priority",
      "P1",
      "--type",
      "feature",
      "--area",
      "agents",
      "--who",
      "owner",
    ],
    { encoding: "utf8", env: { ...process.env, CARD_STORE_KEYS: KEYS, CARD_STORE_DB: db } },
  );

const sql = (statement: string) =>
  spawnSync(
    "bun",
    ["-e", `import { Database } from "bun:sqlite"; const db = new Database(process.env.DB); ${statement}`],
    {
      encoding: "utf8",
      env: { ...process.env, DB: db },
    },
  );

const eventsOf = (repo: string, number: number) =>
  JSON.parse(
    sql(
      `console.log(JSON.stringify(db.query("SELECT who, field, old_value, new_value FROM events WHERE card_id = (SELECT id FROM cards WHERE repo = ? AND number = ?) ORDER BY id").all(${JSON.stringify(repo)}, ${number})));`,
    ).stdout,
  );

const leaseOf = (repo: string, number: number, expires: number) =>
  sql(
    `db.query("UPDATE cards SET claim_expires = ? WHERE repo = ? AND number = ?").run(${expires}, ${JSON.stringify(repo)}, ${number});`,
  );

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined) {
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    }
    const answered = await call("/v1/cards")
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (answered) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "collector-cards-claims-"));
  db = join(dir, "cards.db");
  port = await freePort();
  server = spawn("bun", [ROUTE], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: db,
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
}, 30_000);

afterAll(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

describe("a claim on the card store", () => {
  it("gives one card to one of two machines claiming it at the same time", async () => {
    expect(seed("scratch/race", 1, "ready-for-agent").status).toBe(0);

    const [workmac, buildbox] = await Promise.all([
      call("/v1/cards/scratch/race/1/claim", WORKMAC_KEY, { from: "ready-for-agent", who: "builder-1" }),
      call("/v1/cards/scratch/race/1/claim", BUILDBOX_KEY, { from: "ready-for-agent", who: "builder-2" }),
    ]);

    expect([workmac.status, buildbox.status].sort()).toEqual([200, 409]);

    const winner = workmac.status === 200 ? "workmac" : "buildbox";
    const loser = workmac.status === 409 ? workmac : buildbox;
    expect((await loser.json()).error).toBe(`scratch/race#1 is held by ${winner}`);

    const held = (
      await (await call("/v1/cards/scratch/race/1", workmac.status === 200 ? WORKMAC_KEY : BUILDBOX_KEY)).json()
    ).card;
    expect(held.status).toBe("agent-in-progress");
    expect(held.claim.holder).toBe(winner);
    expect(held.claim.from).toBe("ready-for-agent");
    expect(held.claim.expired).toBe(false);
  });

  it("lasts fifteen minutes, and names who made it", async () => {
    expect(seed("scratch/one", 1, "ready-for-agent").status).toBe(0);
    const before = Date.now();

    const claimed = await call("/v1/cards/scratch/one/1/claim", WORKMAC_KEY, {
      from: "ready-for-agent",
      who: "builder-425",
    });
    expect(claimed.status).toBe(200);
    const card = (await claimed.json()).card;

    expect(card.status).toBe("agent-in-progress");
    expect(card.claim).toMatchObject({
      holder: "workmac",
      from: "ready-for-agent",
      to: "agent-in-progress",
      expired: false,
    });
    const lease = Date.parse(card.claim.expiresAt) - before;
    expect(lease).toBeGreaterThan(LEASE_MS - 5_000);
    expect(lease).toBeLessThan(LEASE_MS + 5_000);

    expect(eventsOf("scratch/one", 1)).toContainEqual({
      who: "builder-425",
      field: "status",
      old_value: "ready-for-agent",
      new_value: "agent-in-progress",
    });
  });

  it("reads as expired once the lease has passed", async () => {
    leaseOf("scratch/one", 1, Date.now() + 60_000);
    expect((await (await call("/v1/cards/scratch/one/1")).json()).card.claim.expired).toBe(false);

    leaseOf("scratch/one", 1, Date.now() - 1);
    expect((await (await call("/v1/cards/scratch/one/1")).json()).card.claim.expired).toBe(true);
  });

  it("is renewed fifteen minutes out again, and only by the machine that holds it", async () => {
    leaseOf("scratch/one", 1, Date.now() + 60_000);
    const held = (await (await call("/v1/cards/scratch/one/1")).json()).card;
    const byOther = await call("/v1/cards/scratch/one/1/renew", BUILDBOX_KEY, { who: "builder-2" });
    expect(byOther.status).toBe(409);
    expect((await byOther.json()).error).toBe("scratch/one#1 is held by workmac");

    const renewed = await call("/v1/cards/scratch/one/1/renew", WORKMAC_KEY, { who: "builder-425" });
    expect(renewed.status).toBe(200);
    const card = (await renewed.json()).card;
    expect(Date.parse(card.claim.expiresAt)).toBeGreaterThan(Date.parse(held.claim.expiresAt));
    expect(card.claim.expired).toBe(false);
  });

  it("refuses to renew a lease that has run out", async () => {
    leaseOf("scratch/one", 1, Date.now() - 1);
    const late = await call("/v1/cards/scratch/one/1/renew", WORKMAC_KEY, { who: "builder-425" });
    expect(late.status).toBe(409);
    expect((await late.json()).error).toBe("the claim on scratch/one#1 has expired");
  });

  it("lets another machine claim a card whose lease ran out", async () => {
    const replaced = await call("/v1/cards/scratch/one/1/claim", BUILDBOX_KEY, {
      from: "ready-for-agent",
      who: "builder-2",
    });
    expect(replaced.status).toBe(200);
    expect((await replaced.json()).card.claim.holder).toBe("buildbox");
  });

  it("gives the card back to the queue on release, and only to the holder", async () => {
    expect(seed("scratch/two", 1, "ready-for-agent").status).toBe(0);
    expect(
      (await call("/v1/cards/scratch/two/1/claim", WORKMAC_KEY, { from: "ready-for-agent", who: "builder-425" }))
        .status,
    ).toBe(200);

    const byOther = await call("/v1/cards/scratch/two/1/release", BUILDBOX_KEY, { who: "builder-2" });
    expect(byOther.status).toBe(409);
    expect((await byOther.json()).error).toBe("scratch/two#1 is held by workmac");

    const released = await call("/v1/cards/scratch/two/1/release", WORKMAC_KEY, { who: "builder-425" });
    expect(released.status).toBe(200);
    const card = (await released.json()).card;
    expect(card.status).toBe("ready-for-agent");
    expect(card.claim).toBeNull();
    expect(eventsOf("scratch/two", 1).map((event: { new_value: string }) => event.new_value)).toEqual([
      null,
      "agent-in-progress",
      "ready-for-agent",
    ]);

    expect(
      (await call("/v1/cards/scratch/two/1/claim", BUILDBOX_KEY, { from: "ready-for-agent", who: "builder-2" })).status,
    ).toBe(200);
  });

  it("refuses a card that moved since it was read, a body it cannot read, and a call it does not answer", async () => {
    expect(seed("scratch/two", 2, "needs-triage").status).toBe(0);

    const moved = await call("/v1/cards/scratch/two/2/claim", WORKMAC_KEY, {
      from: "ready-for-agent",
      who: "builder-425",
    });
    expect(moved.status).toBe(409);
    expect((await moved.json()).error).toBe("scratch/two#2 is in needs-triage, not ready-for-agent");

    const noWho = await call("/v1/cards/scratch/two/2/claim", WORKMAC_KEY, { from: "ready-for-agent" });
    expect(noWho.status).toBe(400);
    const badTo = await call("/v1/cards/scratch/two/2/claim", WORKMAC_KEY, {
      from: "ready-for-agent",
      to: "nearly-done",
      who: "builder-425",
    });
    expect(badTo.status).toBe(400);
    const extra = await call("/v1/cards/scratch/two/2/renew", WORKMAC_KEY, { who: "builder-425", holder: "buildbox" });
    expect(extra.status).toBe(400);

    const missing = await call("/v1/cards/scratch/two/9/claim", WORKMAC_KEY, { from: "ready-for-agent", who: "x" });
    expect(missing.status).toBe(404);
    expect((await missing.json()).error).toBe("no card scratch/two#9");

    expect((await call("/v1/cards/scratch/two/2/claim", WORKMAC_KEY)).status).toBe(405);
    expect((await call("/v1/cards/scratch/two/2", WORKMAC_KEY, { who: "x" })).status).toBe(405);
    expect((await call("/v1/cards/scratch/two/2/claim", null, { from: "ready-for-agent", who: "x" })).status).toBe(401);
  });

  it("holds a card in code-review without moving its status", async () => {
    expect(seed("scratch/review", 1, "code-review").status).toBe(0);

    const claimed = await call("/v1/cards/scratch/review/1/claim", WORKMAC_KEY, {
      from: "code-review",
      to: "code-review",
      who: "reviewer-425",
    });
    expect(claimed.status).toBe(200);
    const card = (await claimed.json()).card;
    expect(card.status).toBe("code-review");
    expect(card.claim).toMatchObject({ holder: "workmac", from: "code-review", to: "code-review", expired: false });
    expect(eventsOf("scratch/review", 1).slice(-1)[0]).toEqual({
      who: "reviewer-425",
      field: "claim",
      old_value: null,
      new_value: "code-review",
    });

    const byOther = await call("/v1/cards/scratch/review/1/claim", BUILDBOX_KEY, {
      from: "code-review",
      to: "code-review",
      who: "reviewer-2",
    });
    expect(byOther.status).toBe(409);
    expect((await byOther.json()).error).toBe("scratch/review#1 is held by workmac");

    const renewed = await call("/v1/cards/scratch/review/1/renew", WORKMAC_KEY, { who: "reviewer-425" });
    expect(renewed.status).toBe(200);
    expect((await renewed.json()).card.status).toBe("code-review");

    const released = await call("/v1/cards/scratch/review/1/release", WORKMAC_KEY, { who: "reviewer-425" });
    expect(released.status).toBe(200);
    const freed = (await released.json()).card;
    expect(freed.status).toBe("code-review");
    expect(freed.claim).toBeNull();
  });

  it("replaces a merge claim whose lease ran out, and leaves it in ready-to-merge", async () => {
    expect(seed("scratch/merge", 1, "ready-to-merge").status).toBe(0);
    expect(
      (
        await call("/v1/cards/scratch/merge/1/claim", WORKMAC_KEY, {
          from: "ready-to-merge",
          to: "ready-to-merge",
          who: "merger-425",
        })
      ).status,
    ).toBe(200);
    leaseOf("scratch/merge", 1, Date.now() - 1);

    const replaced = await call("/v1/cards/scratch/merge/1/claim", BUILDBOX_KEY, {
      from: "ready-to-merge",
      to: "ready-to-merge",
      who: "merger-2",
    });
    expect(replaced.status).toBe(200);
    const card = (await replaced.json()).card;
    expect(card.status).toBe("ready-to-merge");
    expect(card.claim).toMatchObject({ holder: "buildbox", from: "ready-to-merge", to: "ready-to-merge" });
  });

  it("ends a live claim when the page moves the card's status", async () => {
    expect(seed("scratch/moved", 1, "ready-for-agent").status).toBe(0);
    expect(
      (await call("/v1/cards/scratch/moved/1/claim", WORKMAC_KEY, { from: "ready-for-agent", who: "builder-437" }))
        .status,
    ).toBe(200);

    const moved = await patchCard("/v1/cards/scratch/moved/1", BUILDBOX_KEY, {
      status: "ready-for-agent",
      who: "owner",
    });
    expect(moved.status).toBe(200);
    const card = (await moved.json()).card;
    expect(card.status).toBe("ready-for-agent");
    expect(card.claim).toBeNull();

    const renewed = await call("/v1/cards/scratch/moved/1/renew", WORKMAC_KEY, { who: "builder-437" });
    expect(renewed.status).toBe(409);
    expect((await renewed.json()).error).toBe("scratch/moved#1 is not claimed");

    const byOther = await call("/v1/cards/scratch/moved/1/claim", BUILDBOX_KEY, {
      from: "ready-for-agent",
      who: "builder-2",
    });
    expect(byOther.status).toBe(200);
    expect((await byOther.json()).card.claim.holder).toBe("buildbox");
  });
});
