import fs from "node:fs";
import { createServer, type Server } from "node:http";
import { createServer as probeServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-first-poll-"));
const envBefore = { config: process.env.COLLECTOR_CONFIG, key: process.env.CARD_STORE_KEY };
const CONFIG = path.join(dir, "config.json");
process.env.COLLECTOR_CONFIG = CONFIG;
process.env.CARD_STORE_KEY = "the-key-the-stand-in-never-reads";

const ROSTER = ["example-org/dividend-solo", "example-org/omarchy4mac", "example-org/skills"];
const asked: string[] = [];

const issue = (repo: string, number: number) => ({
  number,
  title: `${repo}#${number}`,
  url: `https://github.com/${repo}/issues/${number}`,
  body: "",
  createdAt: "2026-12-07T12:00:00Z",
  state: "OPEN",
  repository: { name: repo.split("/")[1] },
  labels: { nodes: [{ name: "needs-info" }] },
  timelineItems: { nodes: [] },
});

const card = {
  repo: "example-org/dividend-solo",
  number: 317,
  title: "SEO: the /work-with-me and /lab titles carry no brand or no query",
  body: "",
  status: "agent-in-progress",
  priority: "P1",
  type: "feature",
  area: "seo",
  labels: [],
  attachments: [],
  blockedBy: [],
  notBefore: null,
  createdAt: "2026-11-16T12:00:00.000Z",
  updatedAt: "2026-12-07T17:45:39.468Z",
};

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = probeServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const chosen = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(chosen));
    });
  });

let port = 0;
let serving: Server | null = null;

const up = () =>
  new Promise<void>((resolve) => {
    serving = createServer((request, answer) => {
      answer.writeHead(200, { "content-type": "application/json" });
      const url = request.url || "";
      answer.end(JSON.stringify(url.startsWith("/v1/cards/") ? { card, events: [], comments: [] } : { cards: [card] }));
    });
    serving.listen(port, "127.0.0.1", () => resolve());
  });

beforeAll(async () => {
  port = await freePort();
  fs.writeFileSync(
    CONFIG,
    JSON.stringify({
      store: { url: `http://127.0.0.1:${port}`, key: "CARD_STORE_KEY" },
      board: {
        lanes: { "needs-info": null, "agent-in-progress": null },
        priorities: { P0: "P0", P1: "P1", P2: "P2" },
      },
    }),
  );
  await up();
}, 30_000);

afterAll(() => {
  serving?.close();
  if (envBefore.config === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore.config;
  if (envBefore.key === undefined) delete process.env.CARD_STORE_KEY;
  else process.env.CARD_STORE_KEY = envBefore.key;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("a moved repo's card on the board's first poll", () => {
  it("is the store's card, so the stale GitHub label on its dead issue never becomes a row", async () => {
    vi.doMock("@/lib/server/run", () => ({
      run: async (cmd: string[]) => {
        if (cmd[0].endsWith("status") && cmd[1] === "repos") return [ROSTER, null];
        const q = cmd.find((a) => a.startsWith("q="))?.slice(2) || "";
        asked.push(q);
        const repos = ROSTER.filter((r) => q.includes(`repo:${r}`));
        return [
          {
            data: {
              search: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: repos.map((r) => issue(r, r.endsWith("dividend-solo") ? 317 : 42)),
              },
              rateLimit: { remaining: 4000, cost: 1, resetAt: "2026-12-07T19:00:00Z" },
            },
          },
          null,
        ];
      },
    }));
    const board = await import("@/lib/server/board");
    await board.poll("the first poll after a restart");
    const rows = board.boardRows() || [];
    const moved = rows.filter((r) => r.repo === "dividend-solo" && r.number === 317);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ lane: "agent-in-progress", url: "#/card/example-org/dividend-solo/317" });
    expect(asked.join(" ")).not.toContain("dividend-solo");
  }, 30_000);
});
