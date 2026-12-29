import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { recordCommand, recordReply, replyPostId, sentReply } from "@/lib/server/x-replies";

const mocks = vi.hoisted(() => ({ briefBody: vi.fn(), runText: vi.fn() }));
vi.mock("@/lib/server/briefs", () => ({ briefBody: mocks.briefBody }));
vi.mock("@/lib/server/run", async (real) => ({
  ...(await real<typeof import("@/lib/server/run")>()),
  runText: mocks.runText,
}));
vi.mock("@/lib/server/config", async (real) => ({
  ...(await real<typeof import("@/lib/server/config")>()),
  config: () => ({ machines: [{ name: "box", ssh: "me@box.example.com" }], serve_devices: ["100.64.0.7"] }),
}));

const ROAST = "https://roast.example.com/r/abc";
const LINK = `https://x.com/intent/tweet?in_reply_to=222&text=${encodeURIComponent(`The biggest problem: x.\n\nhere: ${ROAST}`)}`;
const BRIEF = `1. https://x.com/ann/status/111
   @ann, 2026-12-29, X
   Our app:     Docket, fits as is
   Post it:     [Reply on X](https://x.com/intent/tweet?in_reply_to=111)

2. https://x.com/bob/status/222
   Answered:    Dec 20, 46/100, https://roast.example.com/r/old
   @bob, 2026-12-29, X
   Our app:     PageRoast, missing: a thing
   Page:        https://bob.example.com/
   Post it:     [Reply with 2nd roast](${LINK})
`;
const NOW = new Date("2026-12-29T20:31:57.123Z");
const ROW = {
  at: "2026-12-29T20:31:57+00:00",
  post: "https://x.com/bob/status/222",
  page: "https://bob.example.com/",
  app: "PageRoast",
  decision: "sent",
  roast: ROAST,
} as const;

const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const PHONE = {
  ...PAGE,
  host: "workmac.tail1234.ts.net",
  "tailscale-user-login": "test-user@example.com",
  "x-forwarded-for": "100.64.0.7",
};
const send = async (body: unknown, headers: Record<string, string> = PAGE) => {
  const { POST } = await import("@/app/api/x-replies/route");
  return POST(new Request(`http://${HOST}/api/x-replies`, { method: "POST", headers, body: JSON.stringify(body) }));
};
const CLICK = { machine: "box", file: "lead-watch.md", url: LINK };

beforeEach(() => {
  mocks.briefBody.mockReset().mockResolvedValue({ brief: { body: BRIEF } });
  mocks.runText.mockReset().mockResolvedValue({ ok: true, stdout: "", error: null });
});

describe("a reply records who got it (the owner, 2026-12-29)", () => {
  it("reads the person, page, app and new roast from the lead that was clicked", () => {
    expect(sentReply(BRIEF, "222", NOW)).toEqual(ROW);
    expect(sentReply(BRIEF, "111", NOW)).toEqual({
      ...ROW,
      post: "https://x.com/ann/status/111",
      page: "",
      app: "Docket",
      roast: "",
    });
    expect(sentReply(BRIEF, "22", NOW)).toBeNull();
  });

  it("takes only a number as the post id", () => {
    expect(replyPostId(LINK)).toBe("222");
    expect(replyPostId("https://x.com/intent/tweet?in_reply_to=1'%3Brm")).toBeNull();
    expect(replyPostId("https://x.com/intent/tweet")).toBeNull();
  });

  it("saves the row on the brief's machine", async () => {
    expect((await send(CLICK)).status).toBe(200);
    const [cmd, opts] = mocks.runText.mock.calls[0];
    expect(cmd).toContain("me@box.example.com");
    expect(JSON.parse(opts.input)).toEqual({ ...ROW, at: expect.any(String) });
  });

  it("saves a click from the phone too", async () => {
    expect((await send(CLICK, PHONE)).status).toBe(200);
    expect(mocks.runText).toHaveBeenCalledTimes(1);
  });

  it("says so when the machine does not answer", async () => {
    mocks.runText.mockResolvedValue({ ok: false, stdout: "", error: "timed out after 15 s" });
    const res = await send(CLICK);
    expect(res.status).toBe(502);
    expect((await res.json()).why).toBe("Your reply was not recorded: box did not save it: timed out after 15 s");
  });

  it("saves nothing for a post that is not in the brief", async () => {
    expect((await send({ ...CLICK, url: "https://x.com/intent/tweet?in_reply_to=999" })).status).toBe(404);
    expect((await send({ ...CLICK, url: "https://example.com/?in_reply_to=222" })).status).toBe(400);
    expect(mocks.runText).not.toHaveBeenCalled();
  });

  it("sends one save for a double click", async () => {
    const run = vi.fn(async () => ({ ok: true, stdout: "", error: null }));
    await Promise.all([
      recordReply({ ssh: "me@box" }, "222", ROW, run),
      recordReply({ ssh: "me@box" }, "222", ROW, run),
    ]);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("the log keeps one sent row per post", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "collector-x-replies-"));
  const log = path.join(home, ".hermes/lead-watch/decisions.jsonl");
  afterAll(() => fs.rmSync(home, { recursive: true, force: true }));
  const save = () =>
    execFileSync("/bin/sh", ["-c", recordCommand("222")], { cwd: home, input: `${JSON.stringify(ROW)}\n` });
  const rows = () => fs.readFileSync(log, "utf8").trim().split("\n");

  it("adds the first, skips the second, and still adds after a skipped one", () => {
    fs.mkdirSync(path.dirname(log), { recursive: true });
    save();
    save();
    expect(rows()).toHaveLength(1);
    fs.writeFileSync(log, `{"post": "${ROW.post}", "decision": "skipped"}\n`);
    save();
    expect(rows()).toHaveLength(2);
    fs.writeFileSync(log, `{"post": "${ROW.post}", "decision": "sent"}\n`);
    save();
    expect(rows()).toHaveLength(1);
  });
});
