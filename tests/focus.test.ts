import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Focus } from "@/lib/focus";

const ROSTER = ["example-org/collector-private", "example-org/situation"];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-focus-"));
const TEST_CONFIG = path.join(dir, "config.json");
const REAL_CONFIG = path.join(process.cwd(), "config.json");
const stamp = (p: string) => {
  try {
    const s = fs.statSync(p);
    return `${s.size}:${s.mtimeMs}`;
  } catch {
    return "missing";
  }
};
const realBefore = stamp(REAL_CONFIG);
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = TEST_CONFIG;

vi.mock("@/lib/server/board", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/board")>("@/lib/server/board");
  return { ...actual, readStatusRepos: async () => ROSTER };
});

type Routes = {
  GET: (req: Request) => Promise<Response>;
  POST: (req: Request) => Promise<Response>;
  DELETE: (req: Request) => Promise<Response>;
};
type FocusModule = typeof import("@/lib/server/focus");
type PathsModule = typeof import("@/lib/server/paths");

let routes: Routes;
let focusServer: FocusModule;
let paths: PathsModule;

beforeAll(async () => {
  fs.writeFileSync(TEST_CONFIG, `${JSON.stringify({ projects: ["example-org/collector-private"] }, null, 2)}\n`);
  routes = await import("@/app/api/focus/route");
  focusServer = await import("@/lib/server/focus");
  paths = await import("@/lib/server/paths");
});

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  fs.rmSync(path.join(dir, "focus.json"), { force: true });
});

const request = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://127.0.0.1:4000/api/focus", {
    method,
    headers: {
      host: "127.0.0.1:4000",
      "sec-fetch-site": "same-origin",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const get = async (): Promise<Focus> => {
  const r = await routes.GET(request("GET"));
  expect(r.status).toBe(200);
  return r.json();
};

describe("the focus value in Collector", () => {
  it("stores focus.json beside the config named by COLLECTOR_CONFIG", () => {
    expect(paths.FOCUS_PATH).toBe(path.join(dir, "focus.json"));
    expect(TEST_CONFIG).not.toBe(REAL_CONFIG);
  });

  it("reads the empty value before anything is set", async () => {
    expect(await get()).toEqual({ kind: null, product: null, setAt: null });
  });

  it("sets kind and product, stamps setAt, and reads the same value back", async () => {
    const r = await routes.POST(request("POST", { kind: "seo", product: "collector-private" }));
    expect(r.status).toBe(200);
    const set: Focus = await r.json();
    expect(set.kind).toBe("seo");
    expect(set.product).toBe("collector-private");
    expect(typeof set.setAt).toBe("string");
    expect(Number.isNaN(Date.parse(set.setAt as string))).toBe(false);
    expect(await get()).toEqual(set);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "focus.json"), "utf8"))).toEqual(set);
    expect(stamp(REAL_CONFIG)).toBe(realBefore);
  });

  it("keeps one part empty when only kind or only product is given", async () => {
    await routes.POST(request("POST", { kind: "ui" }));
    const kindOnly = await get();
    expect(kindOnly.kind).toBe("ui");
    expect(kindOnly.product).toBeNull();

    await routes.POST(request("POST", { product: "situation" }));
    const productOnly = await get();
    expect(productOnly.kind).toBeNull();
    expect(productOnly.product).toBe("situation");
  });

  it("clears the value and removes the file", async () => {
    await routes.POST(request("POST", { kind: "agents", product: "collector-private" }));
    const r = await routes.DELETE(request("DELETE"));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ kind: null, product: null, setAt: null });
    expect(await get()).toEqual({ kind: null, product: null, setAt: null });
    expect(fs.existsSync(path.join(dir, "focus.json"))).toBe(false);
  });

  it("clears when the last part is set back to empty", async () => {
    await routes.POST(request("POST", { kind: "seo" }));
    const r = await routes.POST(request("POST", { kind: null, product: null }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ kind: null, product: null, setAt: null });
    expect(await get()).toEqual({ kind: null, product: null, setAt: null });
  });

  it("answers 400 for an unknown kind and keeps the value as it was", async () => {
    const set = await routes.POST(request("POST", { kind: "seo" }));
    const beforeFocus = await set.json();
    const r = await routes.POST(request("POST", { kind: "not-a-kind" }));
    expect(r.status).toBe(400);
    expect((await r.json()).why).toContain("kind is one of");
    expect(await get()).toEqual(beforeFocus);
  });

  it("answers 400 for a repo outside the roster", async () => {
    const r = await routes.POST(request("POST", { product: "someone-else" }));
    expect(r.status).toBe(400);
    expect((await r.json()).why).toContain("roster");
    expect(await get()).toEqual({ kind: null, product: null, setAt: null });
  });

  it("answers 400 for a body that is not JSON", async () => {
    const r = await routes.POST(
      new Request("http://127.0.0.1:4000/api/focus", {
        method: "POST",
        headers: { host: "127.0.0.1:4000", "sec-fetch-site": "same-origin", "content-type": "application/json" },
        body: "{",
      }),
    );
    expect(r.status).toBe(400);
  });

  it("refuses a write from another site and keeps the value", async () => {
    const r = await routes.POST(request("POST", { kind: "seo" }, { "sec-fetch-site": "cross-site" }));
    expect(r.status).toBe(403);
    expect(await get()).toEqual({ kind: null, product: null, setAt: null });
  });

  it("refuses a phone write", async () => {
    const r = await routes.DELETE(
      new Request("https://collector.tailnet.ts.net/api/focus", {
        method: "DELETE",
        headers: {
          host: "collector.tailnet.ts.net",
          "sec-fetch-site": "same-origin",
          "tailscale-user-login": "owner@example.com",
          "x-forwarded-for": "100.101.102.103",
        },
      }),
    );
    expect(r.status).toBe(403);
  });

  it("reads back the stored value through the module", async () => {
    await routes.POST(request("POST", { kind: "growth" }));
    expect(focusServer.readFocus()).toMatchObject({ kind: "growth", product: null });
    expect(focusServer.clearFocus()).toEqual({ kind: null, product: null, setAt: null });
  });
});
