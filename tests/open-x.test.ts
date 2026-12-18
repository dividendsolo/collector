import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-open-x-"));
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
fs.writeFileSync(process.env.COLLECTOR_CONFIG, JSON.stringify({ serve_devices: ["100.64.0.7"] }));

afterAll(() => {
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

const opened = vi.hoisted(() => ({ urls: [] as string[] }));
vi.mock("@/lib/server/open-url", async (real) => ({
  ...(await real<typeof import("@/lib/server/open-url")>()),
  openOnMac: async (url: string) => {
    opened.urls.push(url);
  },
}));

const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const PHONE = {
  ...PAGE,
  host: "workmac.tail1234.ts.net",
  "tailscale-user-login": "test-user@example.com",
  "x-forwarded-for": "100.64.0.7",
};
const REPLY = "https://x.com/intent/tweet?in_reply_to=2126655294973558978&text=The%20biggest%20problem";
let post: (req: Request) => Promise<Response>;

beforeAll(async () => {
  post = (await import("@/app/api/open-x/route")).POST;
});
beforeEach(() => {
  opened.urls = [];
});

const send = (url: unknown, headers: Record<string, string> = PAGE) =>
  post(new Request(`http://${HOST}/api/open-x`, { method: "POST", headers, body: JSON.stringify({ url }) }));

describe("Reply on X opens through the Mac (the owner, 2026-12-02)", () => {
  it("opens an X reply link with the Mac's open, the way that fills the reply in", async () => {
    expect((await send(REPLY)).status).toBe(200);
    expect(opened.urls).toEqual([REPLY]);
  });

  it("opens nothing but an X reply link", async () => {
    for (const url of [
      "https://evil.example/intent/tweet?in_reply_to=1",
      "file:///etc/passwd",
      "https://x.com/settings",
      "-a Terminal",
      42,
    ])
      expect((await send(url)).status).toBe(400);
    expect(opened.urls).toEqual([]);
  });

  it("refuses the phone, which has no Mac browser to open", async () => {
    expect((await send(REPLY, PHONE)).status).toBe(403);
    expect(opened.urls).toEqual([]);
  });
});

describe("the container has no open, so it runs the host's (collector, 2026-12-14)", () => {
  const envBefore = process.env.COLLECTOR_LOCAL_SSH;
  afterAll(() => {
    if (envBefore === undefined) delete process.env.COLLECTOR_LOCAL_SSH;
    else process.env.COLLECTOR_LOCAL_SSH = envBefore;
  });

  const HOP = "owner@host.docker.internal";

  it("sends open over the host hop when COLLECTOR_LOCAL_SSH is set", async () => {
    process.env.COLLECTOR_LOCAL_SSH = HOP;
    const { openCommand } = await import("@/lib/server/open-url");
    const cmd = openCommand(REPLY);
    expect(cmd[0]).toBe("ssh");
    expect(cmd).toContain(HOP);
    expect(cmd.join(" ")).toContain("open");
  });

  it("runs open directly on the machine itself", async () => {
    delete process.env.COLLECTOR_LOCAL_SSH;
    const { openCommand } = await import("@/lib/server/open-url");
    expect(openCommand(REPLY)).toEqual(["open", REPLY]);
  });
});
