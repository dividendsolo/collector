import fs from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { route } from "@/lib/server/route";

const PHONE = "100.64.0.7";
const dirs = vi.hoisted(() => ({ root: "" }));

vi.mock("@/lib/server/paths", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const actual = await vi.importActual<typeof import("@/lib/server/paths")>("@/lib/server/paths");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "collector-route-seam-"));
  dirs.root = root;
  const configPath = path.join(root, "config.json");
  fs.writeFileSync(configPath, JSON.stringify({ serve_devices: ["100.64.0.7"] }));
  return { ...actual, ROOT: root, CONFIG_PATH: configPath };
});

afterAll(() => {
  fs.rmSync(dirs.root, { recursive: true, force: true });
});

const HOST = "127.0.0.1:4000";
const TAILNET = "workmac.tailnet.ts.net";

const request = (headers: Record<string, string>, method = "GET") =>
  new Request(`http://${HOST}/api/x`, { method, headers });

const phoneRequest = () =>
  new Request(`http://${TAILNET}/api/x`, {
    method: "POST",
    headers: {
      host: TAILNET,
      "sec-fetch-site": "same-origin",
      "tailscale-user-login": "someone@example.com",
      "x-forwarded-for": PHONE,
    },
  });

describe("route seam", () => {
  it("refuses another host with one { why } body and never runs the handler", async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const GET = route(handler);
    const res = await GET(request({ host: "evil.example.com" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ why: expect.any(String) });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(handler).not.toHaveBeenCalled();
  });

  it("refuses a cross-site write and never runs the handler", async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const POST = route(handler);
    const res = await POST(
      request({ host: HOST, origin: "https://evil.example.com", "sec-fetch-site": "cross-site" }, "POST"),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ why: "a write comes from this page only" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("refuses the phone only when the route asks for it, and never runs the handler", async () => {
    const refused = vi.fn(() => ({ ok: true }));
    const POST = route(refused, { phone: true });
    const res = await POST(phoneRequest());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ why: "this action stays on the Mac" });
    expect(refused).not.toHaveBeenCalled();

    const allowed = vi.fn(() => ({ ok: true }));
    const other = await route(allowed)(phoneRequest());
    expect(other.status).toBe(200);
    expect(allowed).toHaveBeenCalledTimes(1);
  });

  it("lets the phone write where the route states the phone may, and still refuses another host", async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const POST = route(handler, { phone: "anyone" });
    const res = await POST(phoneRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(handler).toHaveBeenCalledTimes(1);

    const refused = await POST(request({ host: "evil.example.com" }, "POST"));
    expect(refused.status).toBe(403);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("sends a returned value as one JSON body with no-store", async () => {
    const GET = route(() => ({ ok: true }));
    const res = await GET(request({ host: HOST }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true });
  });

  it("passes a handler's own Response through with no-store added", async () => {
    const GET = route(
      () => new Response("plain", { status: 201, headers: { "Content-Type": "text/plain", "X-Trace": "yes" } }),
    );
    const res = await GET(request({ host: HOST }));
    expect(res.status).toBe(201);
    expect(res.headers.get("content-type")).toBe("text/plain");
    expect(res.headers.get("x-trace")).toBe("yes");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe("plain");
  });
});
