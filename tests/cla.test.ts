import { describe, expect, it } from "vitest";
import { claAllowlistOf } from "@/lib/server/config";
import {
  AGREEMENT,
  type Author,
  check,
  NEED_SIGNATURE,
  recordAgreement,
  type Signature,
  signatureFrom,
} from "../scripts/cla";

const allowlist = ["example-owner"];
const unsigned: Author = { login: "contributor", id: 101 };

const signed = (overrides: Partial<Signature> = {}): Signature => ({
  login: "contributor",
  id: 101,
  pr: 1,
  comment: "https://github.com/example-org/collector/pull/1#issuecomment-1",
  date: "2026-12-16T10:00:00Z",
  ...overrides,
});

const comment = (body: string, login: string): Parameters<typeof signatureFrom>[0] => ({
  body,
  html_url: "https://github.com/example-org/collector/pull/2#issuecomment-2",
  created_at: "2026-12-16T11:00:00Z",
  user: { login, id: 102 },
});

describe("the CLA check", () => {
  it("passes an allowlisted login and bots without a signature", () => {
    expect(check({ login: "example-owner", id: 1 }, [], allowlist).ok).toBe(true);
    expect(check({ login: "dependabot[bot]", id: 49699333 }, [], allowlist).ok).toBe(true);
  });

  it("fails an unsigned author with the one-line message", () => {
    const result = check(unsigned, [], allowlist);
    expect(result).toEqual({
      ok: false,
      message: 'Post "I have read the CLA and I agree." on this pull request to sign CLA.md.',
    });
    expect(NEED_SIGNATURE).toContain('"I have read the CLA and I agree."');
  });

  it("passes a signed id on a later pull request", () => {
    expect(check(unsigned, [signed({ pr: 1 })], allowlist).ok).toBe(true);
  });

  it("passes a renamed login with the signed numeric id", () => {
    expect(
      check({ login: "renamed-account", id: 101 }, [signed({ login: "contributor", id: 101 })], allowlist).ok,
    ).toBe(true);
  });

  it("matches on the numeric id, not the login", () => {
    expect(check({ login: "contributor", id: 999 }, [signed()], allowlist).ok).toBe(false);
  });
});

describe("the CLA allowlist read from config (collector#668)", () => {
  it("takes the logins in the key", () => {
    expect(claAllowlistOf({ cla_allowlist: ["example-owner"] }, {})).toEqual(["example-owner"]);
    expect(
      check({ login: "example-owner", id: 1 }, [], claAllowlistOf({ cla_allowlist: ["example-owner"] }, {})).ok,
    ).toBe(true);
    expect(
      check({ login: "other-owner", id: 2 }, [], claAllowlistOf({ cla_allowlist: ["example-owner"] }, {})).ok,
    ).toBe(false);
  });

  it("adds the GitHub repository owner, the source CI has with no config file", () => {
    const list = claAllowlistOf({}, { GITHUB_REPOSITORY_OWNER: "example-owner" });
    expect(list).toEqual(["example-owner"]);
    expect(check({ login: "example-owner", id: 1 }, [], list).ok).toBe(true);
    expect(check({ login: "contributor", id: 101 }, [], list).ok).toBe(false);
  });

  it("passes only bots when the key is left out and CI names no owner", () => {
    const list = claAllowlistOf({}, {});
    expect(list).toEqual([]);
    expect(check({ login: "example-owner", id: 1 }, [], list).ok).toBe(false);
    expect(check({ login: "dependabot[bot]", id: 2 }, [], list).ok).toBe(true);
  });
});

describe("the agreement comment", () => {
  const author: Author = { login: "contributor", id: 101 };

  it("records a signature when the pull request author posts the exact sentence", () => {
    expect(signatureFrom(comment(AGREEMENT, "contributor"), author, 2)).toEqual({
      login: "contributor",
      id: 101,
      pr: 2,
      comment: "https://github.com/example-org/collector/pull/2#issuecomment-2",
      date: "2026-12-16T11:00:00Z",
    });
  });

  it("does not sign when someone other than the pull request author posts the sentence", () => {
    expect(signatureFrom(comment(AGREEMENT, "someone-else"), author, 2)).toBeNull();
  });

  it("does not sign a comment with other text", () => {
    expect(signatureFrom(comment(`${AGREEMENT} Thanks!`, "contributor"), author, 2)).toBeNull();
    expect(signatureFrom(comment("please merge", "contributor"), author, 2)).toBeNull();
  });
});

describe("recording an agreement", () => {
  const signature: Signature = {
    login: "contributor",
    id: 101,
    pr: 2,
    comment: "https://github.com/example-org/collector/pull/2#issuecomment-2",
    date: "2026-12-16T11:00:00Z",
  };
  const earlier: Signature = { ...signature, login: "earlier", id: 99, pr: 1 };

  const fakeGitHub = (initial: Signature[] = []) => {
    const state = {
      head: "head-1",
      tree: "tree-1",
      signatures: initial,
      checks: new Map<string, string>(),
      calls: [] as string[],
      blob: "",
    };
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const request = async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      state.calls.push(`${method} ${path}`);
      if (method === "GET" && path.endsWith("/git/ref/heads/main")) return reply({ object: { sha: state.head } });
      if (method === "GET" && path.includes("/git/commits/")) return reply({ tree: { sha: state.tree } });
      if (method === "GET" && path.includes("/contents/")) {
        return reply({ content: Buffer.from(JSON.stringify(state.signatures)).toString("base64") });
      }
      if (method === "POST" && path.endsWith("/git/blobs")) {
        state.blob = (JSON.parse(String(init?.body)) as { content: string }).content;
        return reply({ sha: "blob-1" });
      }
      if (method === "POST" && path.endsWith("/git/trees")) return reply({ sha: "tree-2" });
      if (method === "POST" && path.endsWith("/git/commits")) return reply({ sha: "commit-2" });
      if (method === "POST" && path.endsWith("/check-runs")) {
        const body = JSON.parse(String(init?.body)) as { head_sha: string; conclusion: string };
        state.checks.set(body.head_sha, body.conclusion);
        return reply({ id: 1 });
      }
      if (method === "PATCH" && path.endsWith("/git/refs/heads/main")) {
        const body = JSON.parse(String(init?.body)) as { sha: string };
        if (state.checks.get(body.sha) !== "success") {
          return reply({ message: "required status check cla is expected" }, 422);
        }
        state.head = body.sha;
        return reply({ ref: "refs/heads/main", object: { sha: body.sha } });
      }
      return reply({ message: "not found" }, 404);
    };
    return { request, state };
  };

  it("commits the signature with a passing cla check on the new commit before moving main", async () => {
    const { request, state } = fakeGitHub([earlier]);
    const recorded = await recordAgreement(
      request,
      "example-org",
      "collector",
      signature,
      "main",
      "CLA: contributor agreed.",
    );
    expect(recorded).toBe(true);
    expect(state.head).toBe("commit-2");
    expect(JSON.parse(state.blob)).toEqual([earlier, signature]);
    expect(state.checks.get("commit-2")).toBe("success");
    expect(state.calls.indexOf("POST /repos/example-org/collector/check-runs")).toBeLessThan(
      state.calls.indexOf("PATCH /repos/example-org/collector/git/refs/heads/main"),
    );
  });

  it("does not commit again when the id is already signed", async () => {
    const { request, state } = fakeGitHub([signature]);
    const recorded = await recordAgreement(
      request,
      "example-org",
      "collector",
      signature,
      "main",
      "CLA: contributor agreed.",
    );
    expect(recorded).toBe(false);
    expect(state.head).toBe("head-1");
    expect(state.calls.some((call) => call.startsWith("PATCH"))).toBe(false);
  });
});
