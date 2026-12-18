import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { commentKindsError, kindsPath } from "@/lib/server/comment-kinds";
import { askOf, pickReason } from "@/lib/server/text";

const c = (createdAt: string, body: string) => ({ createdAt, url: `https://x/${createdAt}`, body });
const ASK = "**Ask (decision):** Read the post and say yes or no: is the voice yours?\n\n> *Posted by lane set.*";
const NEW_ASK = "**Ask (account):** Warm up the HN account dividend_solo with a few real comments.";
const FIXTURE = process.env.COLLECTOR_COMMENT_KINDS as string;

describe("the Ask format comes from agent-stack's comment_kinds.json (collector#272)", () => {
  it("runs against the fixture copy, not the machine's file", () => {
    expect(FIXTURE).toContain("tests/fixtures/comment_kinds.json");
  });

  it("reads no Ask whose kind the file does not list", () => {
    const body = "**Ask (decade):** Pick one.";
    expect(askOf(body)).toBeNull();
    const r = pickReason([c("2026-10-22T10:00:00Z", body)], ["2026-10-22T10:00:10Z"]);
    expect(r?.text).not.toMatch(/^decade:/);
  });

  it("reads no Ask when the file is missing, and the error names the file", () => {
    process.env.COLLECTOR_COMMENT_KINDS = path.join(os.tmpdir(), "collector-no-kinds.json");
    try {
      expect(askOf(ASK)).toBeNull();
      expect(commentKindsError()).toContain("collector-no-kinds.json");
    } finally {
      process.env.COLLECTOR_COMMENT_KINDS = FIXTURE;
    }
  });

  it("reads the kinds file inside the configured agent stack, and nothing when the key is left out", () => {
    const base = {} as NodeJS.ProcessEnv;
    expect(kindsPath(base, { agent_stack_dir: "~/.local/share/example/current" })).toBe(
      path.join(os.homedir(), ".local", "share", "example", "current", "vps", "scripts", "comment_kinds.json"),
    );
    expect(kindsPath(base, {})).toBe("");
    expect(commentKindsError(base, {})).toBeNull();
  });
});

describe("pickReason", () => {
  it("shows the Ask line, with its kind, over a later plain comment from before the move", () => {
    const r = pickReason(
      [c("2026-10-22T10:00:00Z", ASK), c("2026-10-22T10:00:05Z", "Review done.")],
      ["2026-10-22T10:00:10Z"],
    );
    expect(r?.text).toBe("decision: Read the post and say yes or no: is the voice yours?");
    expect(r?.at).toBe("2026-10-22T10:00:00Z");
  });

  it("shows a new Ask posted while the card already waits, over the one that moved it in", () => {
    const r = pickReason(
      [c("2026-11-12T22:54:05Z", ASK), c("2026-11-13T16:50:00Z", NEW_ASK)],
      ["2026-11-12T22:54:06Z"],
    );
    expect(r?.text).toBe("account: Warm up the HN account dividend_solo with a few real comments.");
    expect(r?.at).toBe("2026-11-13T16:50:00Z");
  });

  it("shows the newest Ask, so an Ask from an earlier stay in the lane does not come back", () => {
    const r = pickReason(
      [c("2026-11-12T22:54:05Z", ASK), c("2026-11-13T17:41:59Z", NEW_ASK)],
      ["2026-11-12T18:34:11Z", "2026-11-12T22:54:05Z", "2026-11-13T17:42:55Z"],
    );
    expect(r?.text).toBe("account: Warm up the HN account dividend_solo with a few real comments.");
    expect(r?.at).toBe("2026-11-13T17:41:59Z");
  });

  it("keeps today's reason when there is no Ask", () => {
    const r = pickReason([c("2026-10-22T10:00:00Z", "This cannot run without the key.")], ["2026-10-22T10:00:10Z"]);
    expect(r?.text).toBe("This cannot run without the key.");
  });
});
