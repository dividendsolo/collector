import fs from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as aiProviders from "@/app/api/ai-providers/route";
import * as briefs from "@/app/api/briefs/route";
import * as cardMove from "@/app/api/card-move/route";
import * as cardStart from "@/app/api/card-start/route";
import * as cardStore from "@/app/api/card-store/route";
import * as debugFix from "@/app/api/debug-fix/route";
import * as focus from "@/app/api/focus/route";
import * as inbox from "@/app/api/inbox/route";
import * as modelLogin from "@/app/api/model-login/route";
import * as openX from "@/app/api/open-x/route";
import * as projects from "@/app/api/projects/route";
import * as proposals from "@/app/api/proposals/route";
import * as proposalSend from "@/app/api/proposals/send/route";
import * as release from "@/app/api/release/route";
import * as settings from "@/app/api/settings/route";
import * as ticket from "@/app/api/ticket/route";
import * as update from "@/app/api/update/route";
import * as walkBrief from "@/app/api/walk-brief/route";
import * as xReplies from "@/app/api/x-replies/route";
import { refuse } from "@/lib/server/refusal";
import { route, write } from "@/lib/server/route";
import { StateFileError } from "@/lib/server/state-file";

const PHONE = "100.64.0.7";
const dirs = vi.hoisted(() => ({ root: "" }));
const stubs = vi.hoisted(() => ({ writeStoreCard: vi.fn(), startUpdate: vi.fn() }));

vi.mock("@/lib/server/card-store", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/card-store")>("@/lib/server/card-store");
  stubs.writeStoreCard.mockImplementation(actual.writeStoreCard);
  return { ...actual, writeStoreCard: stubs.writeStoreCard };
});

vi.mock("@/lib/update", async () => {
  const actual = await vi.importActual<typeof import("@/lib/update")>("@/lib/update");
  stubs.startUpdate.mockImplementation(actual.startUpdate);
  return { ...actual, startUpdate: stubs.startUpdate };
});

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

const BROKEN_BODY = '{"repo": ';

const post = (body: string, headers: Record<string, string> = {}, method = "POST") =>
  new Request(`http://${HOST}/api/write`, {
    method,
    headers: {
      host: HOST,
      origin: `http://${HOST}`,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      ...headers,
    },
    body,
  });

const silence = vi.fn(() => ({ ok: true }));

describe("route seam: the body a write takes", () => {
  it("answers a body that does not parse with 400 { why } and never runs the handler", async () => {
    const POST = write(silence, { body: z.object({ repo: z.string() }) });
    const res = await POST(post(BROKEN_BODY));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ why: expect.any(String) });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(silence).not.toHaveBeenCalled();
  });

  it("answers a body that fails the schema with 400 { why } and never runs the handler", async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const POST = write(handler, { body: z.object({ repo: z.string() }) });
    const res = await POST(post(JSON.stringify({ repo: 7 })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ why: expect.stringContaining("repo") });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(handler).not.toHaveBeenCalled();
  });

  it("gives the handler the parsed body", async () => {
    const handler = vi.fn((body: { repo: string }) => ({ repo: body.repo }));
    const POST = write(handler, { body: z.object({ repo: z.string() }) });
    const res = await POST(post(JSON.stringify({ repo: "acme/a", extra: true })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ repo: "acme/a" });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("answers a wrong content-type with 404 { why } and never runs the handler", async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const POST = write(handler, { body: z.object({ repo: z.string() }), json: true });
    const res = await POST(post(JSON.stringify({ repo: "acme/a" }), { "content-type": "text/plain" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ why: expect.any(String) });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(handler).not.toHaveBeenCalled();
  });

  it("takes a JSON content-type that carries a charset", async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const POST = write(handler, { body: z.object({ repo: z.string() }), json: true });
    const res = await POST(
      post(JSON.stringify({ repo: "acme/a" }), { "content-type": "application/json; charset=utf-8" }),
    );
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("turns a thrown refusal into its own status with { why } and no-store", async () => {
    const POST = write(async () => {
      throw refuse("a card store is not set", 503);
    });
    const res = await POST(post(""));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ why: "a card store is not set" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("maps a module's own error class in one place", async () => {
    const POST = write(async () => {
      throw new StateFileError("config.json is not readable");
    });
    const res = await POST(post(""));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ why: "config.json is not readable" });
  });

  it("lets an error that is not a refusal reach the caller", async () => {
    const POST = write(async () => {
      throw new Error("boom");
    });
    await expect(POST(post(""))).rejects.toThrow("boom");
  });
});

const writes: { name: string; send: (req: Request) => Promise<Response> }[] = [
  { name: "ai-providers POST", send: aiProviders.POST },
  { name: "briefs POST", send: briefs.POST },
  { name: "card-move POST", send: cardMove.POST },
  { name: "card-start POST", send: cardStart.POST },
  { name: "card-store PATCH", send: cardStore.PATCH },
  { name: "debug-fix POST", send: debugFix.POST },
  { name: "debug-fix DELETE", send: debugFix.DELETE },
  { name: "focus POST", send: focus.POST },
  { name: "inbox POST", send: inbox.POST },
  { name: "model-login POST", send: modelLogin.POST },
  { name: "open-x POST", send: openX.POST },
  { name: "projects POST", send: projects.POST },
  { name: "proposals POST", send: proposals.POST },
  { name: "proposals PUT", send: proposals.PUT },
  { name: "proposals/send POST", send: proposalSend.POST },
  { name: "release POST", send: release.POST },
  { name: "settings POST", send: settings.POST },
  { name: "ticket POST", send: ticket.POST },
  { name: "walk-brief POST", send: walkBrief.POST },
  { name: "x-replies POST", send: xReplies.POST },
];

describe("every write answers a body that does not parse the same way", () => {
  it.each(writes)("$name answers 400 with one { why } and no-store", async ({ send }) => {
    const res = await send(post(BROKEN_BODY));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ why: expect.any(String) });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

const jsonOnly: { name: string; send: (req: Request) => Promise<Response>; body: unknown }[] = [
  { name: "projects POST", send: projects.POST, body: { repos: ["acme/a"] } },
  { name: "settings POST", send: settings.POST, body: { id: "x", value: 1 } },
  { name: "update POST", send: update.POST, body: {} },
];

describe("a write that takes only JSON refuses another content-type", () => {
  it.each(jsonOnly)("$name answers 404 with one { why } and no-store", async ({ send, body }) => {
    stubs.startUpdate.mockClear();
    const res = await send(post(JSON.stringify(body), { "content-type": "text/plain" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ why: expect.any(String) });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(stubs.startUpdate).not.toHaveBeenCalled();
  });
});

describe("card-store PATCH", () => {
  it("answers an error that is not a refusal with 500 and its why", async () => {
    stubs.writeStoreCard.mockRejectedValueOnce(new Error("disk full"));
    const res = await cardStore.PATCH(
      post(JSON.stringify({ repo: "acme/a", number: 1, status: "ready" }), {}, "PATCH"),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ why: "Error: disk full" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
