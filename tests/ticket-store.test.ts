import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = process.cwd();
const STORE = join(ROOT, "store", "server.ts");
const STORE_REPO = "example-org/collector";
const GITHUB_REPO = "example-org/situation";
const KEY_NAME = "CARD_STORE_TEST_KEY";
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const MAC = "127.0.0.1:4000";
const URL_OF = "https://github.com/example-org/situation/issues/41";

const dir = mkdtempSync(join(tmpdir(), "collector-ticket-store-"));
const configPath = join(dir, "config.json");
const db = join(dir, "cards.db");
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = configPath;
process.env[KEY_NAME] = WORKMAC;

const mocks = vi.hoisted(() => ({
  runText: vi.fn(async (_cmd: string[], _o?: unknown) => ({ ok: true, stdout: "", error: null as string | null })),
  poll: vi.fn(async (_why?: string) => {}),
  roster: vi.fn(async () => ["example-org/collector", "example-org/situation"] as string[] | null),
}));

vi.mock("@/lib/server/run", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/run")>("@/lib/server/run");
  return { ...actual, runText: mocks.runText };
});
vi.mock("@/lib/server/board", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/board")>("@/lib/server/board");
  return { ...actual, poll: mocks.poll, readStatusRepos: mocks.roster };
});

let port = 0;
let deadPort = 0;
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

let configStamp = Date.now() / 1000;

const configure = async (url: string) => {
  writeFileSync(configPath, JSON.stringify({ store: { url, key: KEY_NAME } }));
  configStamp += 1;
  utimesSync(configPath, configStamp, configStamp);
};

const store = (path: string, init: RequestInit = {}) =>
  fetch(`${base()}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${WORKMAC}`, "content-type": "application/json", ...init.headers },
  });

const seeded = () =>
  store("/v1/cards", {
    method: "POST",
    body: JSON.stringify({
      repo: STORE_REPO,
      title: "A card the store already holds",
      body: "",
      status: "needs-triage",
      priority: "P2",
      type: "feature",
      area: "agents",
      who: "owner",
    }),
  });

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined)
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    const answer = await store("/v1/cards").catch(() => null);
    if (answer?.status === 200) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

let route: {
  GET: (req: Request) => Response | Promise<Response>;
  POST: (req: Request) => Response | Promise<Response>;
};

const post = (body: Record<string, unknown>) =>
  route.POST(
    new Request(`http://${MAC}/api/ticket`, {
      method: "POST",
      headers: { host: MAC, "sec-fetch-site": "same-origin", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

const card = {
  repo: STORE_REPO,
  title: "File the store's card in the store",
  body: "The form filed a GitHub issue for a repo the store holds.",
  type: "feature",
  priority: "P2",
  status: "needs-triage",
  area: "ui",
};

const ok = (stdout = "") => ({ ok: true, stdout, error: null });
const fail = (error: string) => ({ ok: false, stdout: "", error });

beforeAll(async () => {
  port = await freePort();
  deadPort = await freePort();
  await configure(base());
  server = spawn("bun", [STORE], {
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
  expect((await seeded()).status).toBe(201);
  route = await import("@/app/api/ticket/route");
}, 40_000);

afterAll(() => {
  server?.kill();
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  delete process.env[KEY_NAME];
  rmSync(dir, { recursive: true, force: true });
});

describe("the New card form files a store repo's card in the store (collector#623)", () => {
  beforeEach(async () => {
    mocks.runText.mockReset();
    mocks.runText.mockImplementation(async (cmd: string[]) =>
      cmd[0] === "gh" ? ok(`${URL_OF}\n`) : ok("situation#41 -> ready-for-agent"),
    );
    mocks.poll.mockClear();
    mocks.roster.mockClear();
    await configure(base());
  });

  it("makes the card in the store with its title, body, type, priority, status and area", async () => {
    const answer = await post(card);
    expect(answer.status).toBe(200);
    const body = await answer.json();
    expect(body).toMatchObject({ ok: true, number: 2, url: `#/card/${STORE_REPO}/2` });
    expect(mocks.runText).not.toHaveBeenCalled();
    expect(mocks.poll).toHaveBeenCalledWith("new-ticket");

    const made = await (await store(`/v1/cards/${STORE_REPO}/2`)).json();
    expect(made.card).toMatchObject({
      repo: STORE_REPO,
      number: 2,
      title: card.title,
      body: card.body,
      type: "feature",
      priority: "P2",
      status: "needs-triage",
      area: "ui",
    });
    const { events } = await (await store(`/v1/cards/${STORE_REPO}/2/events`)).json();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ who: "owner", field: "card" });
  });

  it("still makes a GitHub issue for a repo the store does not hold", async () => {
    const answer = await post({
      repo: GITHUB_REPO,
      title: "Map pins drift",
      body: "Seen on 3D.",
      type: "enhancement",
      priority: "P2",
      status: "ready-for-agent",
    });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ ok: true, url: URL_OF, number: 41 });
    const cmds = mocks.runText.mock.calls.map((call) => call[0]);
    expect(cmds[0]).toEqual([
      "gh",
      "issue",
      "create",
      "-R",
      GITHUB_REPO,
      "--title",
      "Map pins drift",
      "--label",
      "type:enhancement",
      "--body-file",
      "-",
    ]);
    expect(mocks.runText.mock.calls[0][1]).toMatchObject({ input: "Seen on 3D." });
    expect(cmds[1].slice(-3)).toEqual(["set", `${GITHUB_REPO}#41`, "ready-for-agent"]);
  });

  it("refuses a type or an area that is not on its list before anything runs", async () => {
    const wrongType = await post({ ...card, type: "idea" });
    expect(wrongType.status).toBe(400);
    expect((await wrongType.json()).why).toBe("The type is one of bug, feature, enhancement, tech-debt, chore.");
    const wrongArea = await post({ ...card, area: "bugs" });
    expect(wrongArea.status).toBe(400);
    expect((await wrongArea.json()).why).toContain("idea");
    const noPriority = await post({ ...card, priority: "none" });
    expect(noPriority.status).toBe(400);
    expect((await noPriority.json()).why).toContain("P0, P1, P2, P3");
    expect(mocks.runText).not.toHaveBeenCalled();
  });

  it("answers the roster and the repos the store holds on GET", async () => {
    const answer = await route.GET(new Request(`http://${MAC}/api/ticket`, { headers: { host: MAC } }));
    expect(await answer.json()).toEqual({ repos: [STORE_REPO, GITHUB_REPO], storeRepos: [STORE_REPO] });
  });
});

describe("a failure is one sentence that names the step and the reason", () => {
  beforeEach(async () => {
    mocks.runText.mockReset();
    mocks.runText.mockImplementation(async (cmd: string[]) =>
      cmd[0] === "gh" ? ok(`${URL_OF}\n`) : ok("situation#41 -> ready-for-agent"),
    );
    mocks.poll.mockClear();
  });

  it("names the card store when it cannot answer, and makes nothing on GitHub", async () => {
    await configure(`http://127.0.0.1:${deadPort}`);
    const answer = await post(card);
    await configure(base());
    expect(answer.status).toBe(502);
    const body = await answer.json();
    expect(body.ok).toBe(false);
    expect(body.why).toMatch(/^The card store did not make the card: /);
    expect(body.why).toContain("did not answer");
    expect(body.step).toBeUndefined();
    expect(mocks.runText).not.toHaveBeenCalled();
  });

  it("names GitHub and its reason when the issue cannot be made", async () => {
    mocks.runText.mockImplementationOnce(async () => fail("could not add label: 'enhancement' not found"));
    const answer = await post({
      repo: GITHUB_REPO,
      title: "Map pins drift",
      body: "",
      type: "enhancement",
      priority: "none",
      status: "needs-triage",
    });
    expect(answer.status).toBe(502);
    const body = await answer.json();
    expect(body.why).toBe("GitHub did not make the issue: could not add label: 'enhancement' not found.");
    expect(body.step).toBeUndefined();
    expect(body.url).toBeUndefined();
    expect(mocks.poll).not.toHaveBeenCalled();
  });

  it("names the card GitHub made when it cannot be moved, with its link", async () => {
    mocks.runText.mockImplementation(async (cmd: string[]) =>
      cmd[0] === "gh" ? ok(`${URL_OF}\n`) : fail("priority gate: set a priority first"),
    );
    const answer = await post({
      repo: GITHUB_REPO,
      title: "Map pins drift",
      body: "",
      type: "enhancement",
      priority: "P1",
      status: "ready-for-agent",
    });
    expect(answer.status).toBe(502);
    const body = await answer.json();
    expect(body).toMatchObject({ ok: false, url: URL_OF, number: 41 });
    expect(body.why).toBe(
      "GitHub made example-org/situation#41 but did not move it: priority gate: set a priority first.",
    );
    expect(mocks.poll).toHaveBeenCalledWith("new-ticket");
  });
});
