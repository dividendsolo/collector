import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const swr = vi.hoisted(() => ({ byKey: {} as Record<string, { data?: unknown; error?: Error }> }));
vi.mock("swr", () => ({ default: (key: string) => swr.byKey[key] ?? {}, mutate: vi.fn() }));

const { fetcher } = await import("@/components/data");
const { RoastPage } = await import("@/components/roast");
const { BriefPage } = await import("@/components/briefs");

const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

describe("the API fetcher on a refusal", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("throws the answer's why, so a page can show the reason", async () => {
    vi.stubGlobal("fetch", answer(404, { why: "no full teardown of Abide yet" }));
    await expect(fetcher("/api/full-roast?url=x")).rejects.toThrow("no full teardown of Abide yet");
  });

  it("falls back to the HTTP status when the answer has no why", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>", { status: 502 })),
    );
    await expect(fetcher("/api/state")).rejects.toThrow("HTTP 502");
  });
});

describe("the teardown page when the server refuses", () => {
  const outside = "https://example.com";
  const key = `/api/full-roast?url=${encodeURIComponent(outside)}`;
  beforeEach(() => {
    swr.byKey = {};
  });

  it("shows the reason instead of reading forever", () => {
    swr.byKey[key] = { error: new Error("a full teardown is kept for the services in config.json only") };
    const html = renderToStaticMarkup(createElement(RoastPage, { url: outside }));
    expect(html).toContain("a full teardown is kept for the services in config.json only");
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("Reading the teardown");
  });

  it("reads while nothing has come back yet", () => {
    const html = renderToStaticMarkup(createElement(RoastPage, { url: outside }));
    expect(html).toContain("Reading the teardown");
  });
});

describe("a brief the server cannot find", () => {
  it("shows the reason instead of the skeleton", () => {
    const file = "2026-11-16T123044Z-gone-a4a987.md";
    swr.byKey = {
      "/api/briefs": { data: { at: 0, inbox: [], archived: [] } },
      [`/api/brief?machine=buildbox&file=${encodeURIComponent(file)}`]: { error: new Error("no such brief") },
    };
    const html = renderToStaticMarkup(createElement(BriefPage, { machine: "buildbox", file }));
    expect(html).toContain("no such brief");
    expect(html).not.toContain("brief-skel");
  });
});
