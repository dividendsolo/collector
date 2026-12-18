import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Blocker, Row } from "@/lib/server/board";
import type { CardSource } from "@/lib/server/card-source";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-poll-blockers-"));
const CONFIG = path.join(dir, "config.json");
process.env.COLLECTOR_CONFIG = CONFIG;

const blockedRow = (): Row => ({
  repo: "collector",
  number: 13,
  title: "Blocked 13",
  url: "https://github.com/example-org/collector/issues/13",
  lane: "blocked",
  priority: "P1",
  created: "2026-12-01T00:00:00Z",
  labels: ["blocked", "P1"],
});

const blocker = (n: number): Blocker => ({
  ref: `collector#${n}`,
  url: `https://github.com/example-org/collector/issues/${n}`,
  open: true,
});

function deferred<T>() {
  let resolve: (v: T) => void = () => {};
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function blockerSource(answer: () => Promise<Blocker[]>): CardSource {
  return {
    rows: async () => [blockedRow()],
    holds: () => new Map(),
    reasons: async () => new Map(),
    blockers: async (all) => {
      const blockers = await answer();
      return new Map(all.map((r) => [r.url, blockers]));
    },
  };
}

type View = { work: { cards: { number: number; blockers?: Blocker[] }[] } };
const shownBlockers = (v: View) => v.work.cards.find((c) => c.number === 13)?.blockers;

async function until(check: () => boolean) {
  for (let tries = 0; tries < 200 && !check(); tries++) await new Promise((r) => setTimeout(r, 5));
}

beforeAll(() => {
  fs.writeFileSync(
    CONFIG,
    JSON.stringify({
      statuses: { waiting: ["needs-info"], working: ["agent-in-progress"], done: ["closed"] },
      board: { lanes: { blocked: null }, priorities: { P1: "P1" } },
      tickets: { all: ["blocked"], count: [] },
    }),
  );
});

const holdTheTimer = () => {
  (globalThis as unknown as Record<string, { timer: unknown }>)["__collector:board"].timer = setTimeout(() => {}, 0);
};

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("blockers are read after the poll", () => {
  it("emits the board before a slow blocker read answers, then again with the blockers", async () => {
    const { pollSources, view, subscribe } = await import("@/lib/server/board");
    holdTheTimer();
    const slow = deferred<Blocker[]>();
    const seen: View[] = [];
    await pollSources([blockerSource(() => slow.promise)], "test");
    const stop = subscribe((v) => seen.push(v));

    expect(shownBlockers(view())).toEqual([]);
    slow.resolve([blocker(41)]);
    await until(() => seen.some((v) => shownBlockers(v)?.[0]?.ref === "collector#41"));
    stop();

    expect(shownBlockers(seen[seen.length - 1])).toEqual([blocker(41)]);
  });

  it("sends a subscriber a second board event when only a card's blockers change", async () => {
    const { pollSources, view, subscribe } = await import("@/lib/server/board");
    let now = [blocker(41)];
    const source = blockerSource(async () => now);
    await pollSources([source], "test");
    await until(() => shownBlockers(view())?.[0]?.ref === "collector#41");

    const seen: View[] = [];
    const stop = subscribe((v) => seen.push(v));
    const first = seen.length;
    now = [blocker(42)];
    await pollSources([source], "test");
    await until(() => seen.slice(first).some((v) => shownBlockers(v)?.[0]?.ref === "collector#42"));
    stop();

    expect(seen.length).toBeGreaterThan(first);
    expect(shownBlockers(seen[seen.length - 1])).toEqual([blocker(42)]);
  });
});
