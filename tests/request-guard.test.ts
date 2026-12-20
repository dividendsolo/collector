import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fromAnotherSite, guard, hostName, isLoopbackHost } from "@/lib/server/guard";

vi.mock("@/lib/server/paths", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "collector-guard-root-"));
  (globalThis as { __guardRoot?: string }).__guardRoot = root;
  const actual = await vi.importActual<typeof import("@/lib/server/paths")>("@/lib/server/paths");
  return { ...actual, ROOT: root };
});

const clicks = vi.hoisted(() => ({
  startTailscale: vi.fn(async () => ({ ok: true, state: "Running" })),
  restartSshJobs: vi.fn(async () => [] as string[]),
  startGateway: vi.fn(async () => ({ ok: true, state: "running", pid: "1064" })),
}));

vi.mock("@/lib/server/tailscale", () => ({
  startTailscale: clicks.startTailscale,
  restartSshJobs: clicks.restartSshJobs,
}));
vi.mock("@/lib/server/hermes", () => ({ startGateway: clicks.startGateway }));
vi.mock("@/lib/server/machines", () => ({
  snapshot: { peek: () => ({ machines: [] }), get: async () => ({ machines: [] }) },
}));

let tailscale: (req: Request) => Response | Promise<Response>;
let hermes: (req: Request) => Response | Promise<Response>;
let version: (req: Request) => Response | Promise<Response>;

beforeAll(async () => {
  tailscale = (await import("@/app/api/tailscale/route")).POST;
  hermes = (await import("@/app/api/hermes/route")).POST;
  version = (await import("@/app/api/version/route")).GET;
});

afterAll(() => {
  fs.rmSync((globalThis as { __guardRoot?: string }).__guardRoot as string, { recursive: true, force: true });
});

const HOST = "127.0.0.1:4000";

const post = (headers: Record<string, string>) =>
  hermes(new Request(`http://${HOST}/api/hermes`, { method: "POST", headers }));

const read = (headers: Record<string, string>) => version(new Request(`http://${HOST}/api/version`, { headers }));

describe("isLoopbackHost", () => {
  it("knows the names this machine's Collector is reached by", () => {
    for (const own of [
      "127.0.0.1",
      "127.0.0.1:4000",
      "127.1.2.3:4000",
      "localhost",
      "localhost:4000",
      "[::1]:4000",
      "::1",
    ])
      expect(isLoopbackHost(own), own).toBe(true);
  });
  it("reads a trailing dot as the same name, the way a resolver does", () => {
    expect(hostName("localhost.:4000")).toBe("localhost");
    expect(isLoopbackHost("localhost.:4000")).toBe(true);
    expect(isLoopbackHost("127.0.0.1.:4000")).toBe(true);
    expect(isLoopbackHost("evil.example.com.")).toBe(false);
  });
  it("refuses any other name, and one that only looks like a loopback address", () => {
    for (const other of [
      "evil.example.com",
      "evil.example.com:4000",
      "192.0.2.5:4000",
      "127.0.0.1.evil.example.com",
      "127.0.0.1x",
      "127.0.0.256",
      "",
    ])
      expect(isLoopbackHost(other), other).toBe(false);
  });
});

describe("a write from another site (collector#69)", () => {
  it("refuses a post that says it comes from another site, and the click never runs", async () => {
    const r = await post({ host: HOST, origin: "https://evil.example.com", "sec-fetch-site": "cross-site" });
    expect(r.status).toBe(403);
    expect((await r.json()).why).toBe("a write comes from this page only");
    expect((await post({ host: HOST, origin: "https://evil.example.com" })).status).toBe(403);
    expect((await post({ host: HOST, origin: "http://127.0.0.1:3000" })).status).toBe(403);
  });

  it("answers the page's own click, and a shell or an agent that sends no browser headers", async () => {
    const own = await post({ host: HOST, origin: `http://${HOST}`, "sec-fetch-site": "same-origin" });
    expect(own.status).toBe(200);
    expect((await post({ host: HOST })).status).toBe(200);
  });

  it("refuses a write to a name that is not this machine's, even from this page's own site", async () => {
    const r = await post({
      host: "evil.example.com",
      origin: "http://evil.example.com",
      "sec-fetch-site": "same-origin",
    });
    expect(r.status).toBe(403);
  });
});

describe("Start Tailscale and Start Hermes answer this page only (collector#71)", () => {
  const CROSS = { origin: "https://evil.example.com", "sec-fetch-site": "cross-site" };
  const OWN = { origin: `http://${HOST}`, "sec-fetch-site": "same-origin" };

  const post = async (
    route: (req: Request) => Response | Promise<Response>,
    path: string,
    headers: Record<string, string>,
  ) => route(new Request(`http://${HOST}${path}`, { method: "POST", headers }));

  it("Start Tailscale refuses a post from another site and never starts the tailnet", async () => {
    clicks.startTailscale.mockClear();
    clicks.restartSshJobs.mockClear();

    const r = await post(tailscale, "/api/tailscale", { host: HOST, ...CROSS });
    expect(r.status).toBe(403);
    expect((await r.json()).why).toBe("a write comes from this page only");
    expect((await post(tailscale, "/api/tailscale", { host: HOST, origin: "https://evil.example.com" })).status).toBe(
      403,
    );
    expect((await post(tailscale, "/api/tailscale", { host: HOST, origin: "http://127.0.0.1:3000" })).status).toBe(403);

    expect(clicks.startTailscale).not.toHaveBeenCalled();
    expect(clicks.restartSshJobs).not.toHaveBeenCalled();
  });

  it("Start Tailscale still starts the tailnet on the page's own click, and for a shell with no browser headers", async () => {
    clicks.startTailscale.mockClear();
    clicks.restartSshJobs.mockClear();

    const own = await post(tailscale, "/api/tailscale", { host: HOST, ...OWN });
    expect(own.status).toBe(200);
    expect(await own.json()).toEqual({ ok: true, state: "Running" });
    expect(clicks.startTailscale).toHaveBeenCalledTimes(1);
    expect(clicks.restartSshJobs).toHaveBeenCalledTimes(1);

    expect((await post(tailscale, "/api/tailscale", { host: HOST })).status).toBe(200);
    expect(clicks.startTailscale).toHaveBeenCalledTimes(2);
  });

  it("Start Hermes refuses a post from another site and never kickstarts the gateway", async () => {
    clicks.startGateway.mockClear();

    const r = await post(hermes, "/api/hermes", { host: HOST, ...CROSS });
    expect(r.status).toBe(403);
    expect((await r.json()).why).toBe("a write comes from this page only");
    expect((await post(hermes, "/api/hermes", { host: HOST, origin: "https://evil.example.com" })).status).toBe(403);

    expect(clicks.startGateway).not.toHaveBeenCalled();
  });

  it("Start Hermes still kickstarts the gateway on the page's own click, and for a shell with no browser headers", async () => {
    clicks.startGateway.mockClear();

    const own = await post(hermes, "/api/hermes", { host: HOST, ...OWN });
    expect(own.status).toBe(200);
    expect(await own.json()).toEqual({ ok: true, state: "running", pid: "1064" });
    expect(clicks.startGateway).toHaveBeenCalledTimes(1);

    expect((await post(hermes, "/api/hermes", { host: HOST })).status).toBe(200);
    expect(clicks.startGateway).toHaveBeenCalledTimes(2);
  });
});

describe("a read through a name that is not this machine's (DNS rebinding)", () => {
  it("refuses a Host of another name on a GET route, and answers this machine's own", async () => {
    expect((await read({ host: "evil.example.com" })).status).toBe(403);
    expect((await read({ host: "attacker.example.com:4000" })).status).toBe(403);
    for (const own of [HOST, "localhost:4000", "[::1]:4000"]) expect((await read({ host: own })).status, own).toBe(200);
    expect(await (await read({ host: HOST })).text()).toBe("dev");
  });
});

describe("the container's own Kiri name (collector#556)", () => {
  it("answers collector.kiri.local only where COLLECTOR_LOCAL_NAMES lists it, as this machine's own address", () => {
    const at = (host: string) => guard(new Request("http://collector.kiri.local/api/state", { headers: { host } }));
    expect(at("collector.kiri.local:8443")?.status).toBe(403);
    vi.stubEnv("COLLECTOR_LOCAL_NAMES", "collector.kiri.local");
    try {
      expect(at("collector.kiri.local:8443")).toBeNull();
      expect(at("Collector.Kiri.Local")).toBeNull();
      expect(at("other.kiri.local:8443")?.status).toBe(403);
      expect(at("collector.kiri.local.evil.example.com")?.status).toBe(403);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("fromAnotherSite", () => {
  const at = (headers: Record<string, string>) => new Request(`http://${HOST}/api/hermes`, { method: "POST", headers });

  it("reads the browser's own statement first, then the Origin", () => {
    expect(fromAnotherSite(at({ "sec-fetch-site": "cross-site" }), new URL(`http://${HOST}/api/hermes`))).toBe(true);
    expect(fromAnotherSite(at({ "sec-fetch-site": "same-origin" }), new URL(`http://${HOST}/api/hermes`))).toBe(false);
    expect(fromAnotherSite(at({ origin: "https://evil.example.com" }), new URL(`http://${HOST}/api/hermes`))).toBe(
      true,
    );
    expect(fromAnotherSite(at({ origin: `http://${HOST}` }), new URL(`http://${HOST}/api/hermes`))).toBe(false);
    expect(fromAnotherSite(at({ origin: "not-a-url" }), new URL(`http://${HOST}/api/hermes`))).toBe(true);
    expect(fromAnotherSite(at({}), new URL(`http://${HOST}/api/hermes`))).toBe(false);
  });
});

describe("guard", () => {
  it("lets a guarded request through as null, and answers the refusal itself", () => {
    expect(guard(new Request(`http://${HOST}/api/state`, { headers: { host: HOST } }))).toBeNull();
    expect(guard(new Request(`http://${HOST}/api/state`, { headers: { host: "evil.example.com" } }))?.status).toBe(403);
    expect(
      guard(new Request(`http://${HOST}/api/state`, { headers: { host: HOST, origin: "https://evil.example.com" } })),
    ).toBeNull();
    const write = guard(
      new Request(`http://${HOST}/api/hermes`, {
        method: "POST",
        headers: { host: HOST, "sec-fetch-site": "cross-site" },
      }),
    );
    expect(write?.status).toBe(403);
  });
});

const routeFiles = () => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === "route.ts") out.push(p);
    }
  };
  walk(path.join(process.cwd(), "app", "api"));
  return out.sort();
};

const handlersIn = (src: string) =>
  src.match(/^export (?:async )?(?:function|const) (?:GET|POST|PUT|PATCH|DELETE)\b/gm) || [];

describe("every route in the repo", () => {
  it("calls the one guard first, in every handler it exports", () => {
    const files = routeFiles();
    expect(files.length).toBeGreaterThan(15);
    for (const file of files) {
      const src = fs.readFileSync(file, "utf8");
      const name = path.relative(process.cwd(), file);
      const handlers = handlersIn(src);
      expect(handlers.length, `${name} exports no handler`).toBeGreaterThan(0);
      expect(src, `${name} calls guard(req) itself`).not.toMatch(/\bguard\(req\)/);
      expect(src, `${name} does not import the route seam`).toContain('from "@/lib/server/route"');
      const guarded = src.match(/\b(?:route|write)\(/g)?.length || 0;
      expect(guarded, `${name} has an unguarded handler`).toBeGreaterThanOrEqual(handlers.length);
    }
  });

  it("sends every non-GET handler through the route seam, so a new write route that skips it fails", () => {
    const writers = routeFiles().filter((f) => handlersIn(fs.readFileSync(f, "utf8")).some((h) => !h.endsWith("GET")));
    expect(writers.length).toBeGreaterThan(15);
    for (const file of writers) {
      const src = fs.readFileSync(file, "utf8");
      const name = path.relative(process.cwd(), file);
      const verbs = [...src.matchAll(/^export (?:async )?(?:function|const) (POST|PUT|PATCH|DELETE)\b/gm)].map(
        (m) => m[1],
      );
      expect(verbs.length, `${name} exports no write handler`).toBeGreaterThan(0);
      for (const verb of verbs) {
        expect(src, `${name} ${verb} skips the route seam`).toMatch(
          new RegExp(`^export const ${verb} = (?:route|write)\\(`, "m"),
        );
      }
    }
  });

  it("sends every GET handler through the route seam, so a new read route that skips it fails", () => {
    const readers = routeFiles().filter((f) => handlersIn(fs.readFileSync(f, "utf8")).some((h) => h.endsWith("GET")));
    expect(readers.length).toBeGreaterThan(30);
    for (const file of readers) {
      const src = fs.readFileSync(file, "utf8");
      const name = path.relative(process.cwd(), file);
      expect(src, `${name} exports GET without the route seam`).toContain("export const GET = route(");
    }
  });

  it("states the phone decision in every write handler, so no route list is kept by hand", () => {
    const writes = routeFiles().filter((f) => handlersIn(fs.readFileSync(f, "utf8")).some((h) => !h.endsWith("GET")));
    expect(writes.length).toBeGreaterThan(15);
    const HANDLER = /^(?:async )?(?:function|const) (GET|POST|PUT|PATCH|DELETE)\b/;
    for (const file of writes) {
      const name = path.relative(process.cwd(), file);
      const handlers = fs
        .readFileSync(file, "utf8")
        .split(/^export /m)
        .filter((chunk) => HANDLER.test(chunk))
        .map((chunk) => ({ verb: HANDLER.exec(chunk)?.[1], chunk }));
      for (const { verb, chunk } of handlers) {
        if (!verb || verb === "GET") continue;
        expect(chunk, `${name} ${verb} leaves the phone decision to chance`).toMatch(/\bphone\s*:/);
      }
    }
  });
});
