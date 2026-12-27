import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceRows, type Svc } from "@/components/services";
import { fullRoastHref, teardownFixes, teardownScore, teardownScoreAfter } from "@/lib/full-roast";
import { roastBand } from "@/lib/roast";
import type { Config } from "@/lib/server/config";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-full-roast-"));
const configBefore = process.env.COLLECTOR_CONFIG;
const CONFIG = path.join(dir, "config.json");
const STORE = path.join(dir, "full-roasts.json");
const TRIES = path.join(dir, "roast-tries.json");

process.env.COLLECTOR_CONFIG = CONFIG;

const ZERO = "https://northwind.example";
const ANALYTICS = "https://analytics.example.com";

const SITES = {
  services: [
    { name: "Northwind", url: ZERO, paid: true },
    { name: "Analytics", url: ANALYTICS },
    { name: "Health", url: "http://counter.tail000000.ts.net:3300/up" },
    { name: "File", url: "file:///tmp/x" },
    { name: "No url" },
  ],
};

const CFG = () => SITES as unknown as Config;

const TEARDOWN = "## Summary\n72/100. The offer is clear; the proof is missing.";
const AT = Date.UTC(2026, 10, 30, 15);

const HOST = "127.0.0.1:4000";
const HEAD = { host: HOST, "sec-fetch-site": "same-origin" };

type RoastModule = typeof import("@/lib/server/full-roast");
type Handler = (req: Request) => Response | Promise<Response>;

let mod: RoastModule;
let get: Handler;

beforeAll(async () => {
  mod = await import("@/lib/server/full-roast");
  get = (await import("@/app/api/full-roast/route")).GET;
});

beforeEach(() => {
  fs.writeFileSync(CONFIG, JSON.stringify(SITES));
  fs.rmSync(STORE, { force: true });
  fs.rmSync(TRIES, { force: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

afterAll(() => {
  for (const [key, before] of [["COLLECTOR_CONFIG", configBefore]] as const) {
    if (before === undefined) delete process.env[key];
    else process.env[key] = before;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

const stored = () => JSON.parse(fs.readFileSync(STORE, "utf8"));

describe("the pages a full teardown may run against (collector#372)", () => {
  it("is the pages in Service health, without the health-check addresses", () => {
    expect(mod.roastSites(CFG()).map((s) => s.name)).toEqual(["Northwind", "Analytics"]);
  });

  it("refuses every other URL, and nothing else", () => {
    expect(mod.siteOf(CFG(), ZERO)?.name).toBe("Northwind");
    expect(mod.siteOf(CFG(), "https://evil.example.com")).toBeNull();
    expect(mod.siteOf(CFG(), `${ZERO}/pricing`)).toBeNull();
    expect(mod.siteOf(CFG(), "http://localhost:4000")).toBeNull();
    expect(mod.siteOf({} as never, ZERO)).toBeNull();
  });

  it("refuses a URL outside the list before it asks PageRoast", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(mod.runFullRoast(CFG(), "https://evil.example.com", "k3y", now)).rejects.toThrow(
      "not a page in config.json",
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(fs.existsSync(STORE)).toBe(false);
  });
});

const now = async () => {};

type Reply = { status?: number; body: unknown };

const pageroast = (reads: Reply[], start: Reply = { status: 202, body: { id: "r1", status: "working" } }) => {
  const left = [...reads];
  return vi.fn(async (_url: string, init: RequestInit) => {
    const reply = init.method === "POST" ? start : (left.shift() as Reply);
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  });
};

const working = { body: { id: "r1", status: "working", markdown: null } };
const done = { body: { id: "r1", status: "done", markdown: TEARDOWN } };
const tries = () => JSON.parse(fs.readFileSync(TRIES, "utf8"));

describe("one page's full teardown comes from PageRoast (collector#87)", () => {
  beforeEach(() => vi.stubEnv("PAGEROAST_URL", "https://roasts.example/"));

  it.each(["", "http://roasts.example"])(
    "sends the key nowhere when PAGEROAST_URL is %j, and says why",
    async (url) => {
      vi.stubEnv("PAGEROAST_URL", url);
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      await expect(mod.runFullRoast(CFG(), ZERO, "k3y", now)).rejects.toThrow("PAGEROAST_URL");
      expect(fetch).not.toHaveBeenCalled();
      expect(tries()[ZERO].why).toContain("PAGEROAST_URL");
    },
  );

  it("starts it with the admin key, waits until it is done, and keeps its text", async () => {
    const fetch = pageroast([working, working, done]);
    vi.stubGlobal("fetch", fetch);
    await mod.runFullRoast(CFG(), ZERO, "k3y", now);

    const [startUrl, start] = fetch.mock.calls[0];
    expect(startUrl).toBe("https://roasts.example/api/teardown");
    expect(JSON.parse(String(start.body))).toEqual({ url: ZERO });
    expect(fetch.mock.calls[1][0]).toBe("https://roasts.example/api/teardown?id=r1");
    expect(fetch).toHaveBeenCalledTimes(4);
    for (const [, init] of fetch.mock.calls) {
      expect(init.headers).toMatchObject({ "x-admin": "k3y" });
      expect(init.redirect).toBe("error");
    }
    expect(stored()[ZERO]).toMatchObject({ text: TEARDOWN, model: "pageroast" });
    expect(tries()[ZERO].why).toBeNull();
  });

  it("keeps a page's earlier teardown when another page is written", async () => {
    vi.stubGlobal("fetch", pageroast([done, done]));
    await mod.runFullRoast(CFG(), ZERO, "k3y", now);
    await mod.runFullRoast(CFG(), ANALYTICS, "k3y", now);
    expect(Object.keys(stored())).toEqual([ZERO, ANALYTICS]);
  });

  it.each([
    [
      "a refusal",
      pageroast([], { status: 401, body: { error: "Unauthorized" } }),
      "PageRoast answered 401: Unauthorized",
    ],
    ["a failed teardown", pageroast([{ body: { status: "error" } }]), "could not finish the teardown"],
    ["an empty teardown", pageroast([{ body: { status: "done", markdown: " " } }]), "came back empty"],
    ["no id", pageroast([], { body: {} }), "started no teardown"],
  ])("keeps the old teardown and the reason after %s", async (_name, fetch, why) => {
    fs.writeFileSync(STORE, JSON.stringify({ [ZERO]: { at: AT, model: "m", text: TEARDOWN } }));
    vi.stubGlobal("fetch", fetch);
    await expect(mod.runFullRoast(CFG(), ZERO, "k3y", now)).rejects.toThrow(why);
    expect(stored()[ZERO].at).toBe(AT);
    expect(tries()[ZERO].why).toContain(why);
  });

  it("gives up when the teardown never finishes", async () => {
    const fetch = vi.fn(
      async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ id: "r1", status: "working" })),
    );
    vi.stubGlobal("fetch", fetch);
    await expect(mod.runFullRoast(CFG(), ZERO, "k3y", now)).rejects.toThrow("in 20 minutes");
  });

  it("never starts a second teardown by itself when the start fails", async () => {
    const fetch = pageroast([], { status: 502, body: {} });
    vi.stubGlobal("fetch", fetch);
    await expect(mod.runFullRoast(CFG(), ZERO, "k3y", now)).rejects.toThrow("502");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("clears the reason once a teardown works again", async () => {
    fs.writeFileSync(TRIES, JSON.stringify({ [ZERO]: { at: AT, why: "it broke" } }));
    vi.stubGlobal("fetch", pageroast([done]));
    await mod.runFullRoast(CFG(), ZERO, "k3y", now);
    expect(mod.readRoastTries()[ZERO].why).toBeNull();
  });

  it("reads a store a hand edit broke as no teardowns at all", () => {
    for (const junk of [
      "not json",
      "[]",
      '"a string"',
      `{"${ZERO}": {"at": "yesterday", "text": "${TEARDOWN}"}}`,
      `{"${ZERO}": {"at": 1, "text": "   "}}`,
      `{"${ZERO}": "text"}`,
    ]) {
      fs.writeFileSync(STORE, junk);
      expect(mod.readFullRoasts()).toEqual({});
    }
  });
});

describe("Collector holds no roaster of its own (collector#87)", () => {
  it("names no model, no model vendor and no prompt", () => {
    for (const f of ["lib/server/full-roast.ts", "lib/server/reroast.ts", "scripts/full-roast.ts"]) {
      expect(fs.readFileSync(path.join(process.cwd(), f), "utf8"), f).not.toMatch(
        /anthropic|claude|prompts?\b|COLLECTOR_FULL/i,
      );
    }
  });
});

describe("reading one from Collector (collector#372)", () => {
  const ask = (url: string) =>
    get(new Request(`http://${HOST}/api/full-roast?url=${encodeURIComponent(url)}`, { headers: HEAD }));

  it("answers the stored teardown of a site in config.json", async () => {
    fs.writeFileSync(STORE, JSON.stringify({ [ZERO]: { at: AT, model: "claude-sonnet-5-5", text: TEARDOWN } }));
    const r = await ask(ZERO);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ name: "Northwind", url: ZERO, at: AT, text: TEARDOWN });
  });

  it("refuses a URL that is not in config.json, with the reason", async () => {
    fs.writeFileSync(STORE, JSON.stringify({ "https://evil.example.com": { at: AT, model: "x", text: TEARDOWN } }));
    const r = await ask("https://evil.example.com");
    expect(r.status).toBe(400);
    expect((await r.json()).why).toContain("config.json only");
  });

  it("answers 404 for a site with no teardown yet, naming it", async () => {
    const r = await ask(ZERO);
    expect(r.status).toBe(404);
    expect((await r.json()).why).toBe("no full teardown of Northwind yet");
  });
});

const FIX_LIST_TEARDOWN = `## Summary

**Score: 74/100.** This is a good page.

## Prioritized fix list

1. **[High impact] [~15 min]** Rewrite the H1 and sub to Option A (outcome + Navy's guide + 2 minutes).
2. [High] [~10 min] Move "3 days of Premium free, no card." under the hero button.
3. **[Med] [~2–4 hrs, mostly outreach]** Collect real user proof: quotes, before/after PST, counts.
4. [Low] [~5 min] De-duplicate the two headings.

## Fix it with an AI coding agent

Paste this.
`;

describe("a teardown's score", () => {
  it("reads the score line the teardown opens with", () => {
    expect(teardownScore("## Summary\n\n**Score: 74/100.** This is a good page.")).toBe(74);
    expect(teardownScore("## Summary\n\nScore: 58 / 100\n")).toBe(58);
  });

  it("answers null when there is no score line, or a number out of range", () => {
    expect(teardownScore("## Summary\n\nNo score here.")).toBeNull();
    expect(teardownScore("**Score: 140/100.**")).toBeNull();
  });
});

describe("a teardown's score after its top three fixes", () => {
  it("reads the line the Summary ends with", () => {
    expect(teardownScoreAfter("**Score: 74/100.**\n\nScore after the top 3 fixes: 86/100")).toBe(86);
    expect(teardownScoreAfter("**Score after the top 3 fixes: 81/100.**")).toBe(81);
  });

  it("answers null for an older teardown without that line, or a number out of range", () => {
    expect(teardownScoreAfter("**Score: 74/100.**")).toBeNull();
    expect(teardownScoreAfter("Score after the top 3 fixes: 140/100")).toBeNull();
  });

  it("is not read as the score itself", () => {
    expect(teardownScore("Score after the top 3 fixes: 86/100\n\n**Score: 74/100.**")).toBe(74);
  });
});

describe("a teardown's first fixes, for the hover card", () => {
  it("reads the first three items of the prioritized fix list, with their impact and time", () => {
    expect(teardownFixes(FIX_LIST_TEARDOWN)).toEqual([
      { fix: "Rewrite the H1 and sub to Option A (outcome + Navy's guide + 2 minutes).", tag: "High impact · ~15 min" },
      { fix: 'Move "3 days of Premium free, no card." under the hero button.', tag: "High · ~10 min" },
      { fix: "Collect real user proof: quotes, before/after PST, counts.", tag: "Med · ~2–4 hrs, mostly outreach" },
    ]);
  });

  it("writes every tag the same way, whether the teardown split it with brackets or a slash", () => {
    expect(teardownFixes("## Prioritized fix list\n\n1. **[High / 15 min]** Rewrite the H1.\n")).toEqual([
      { fix: "Rewrite the H1.", tag: "High · ~15 min" },
    ]);
  });

  it("answers no fixes for a teardown with no fix list", () => {
    expect(teardownFixes("## Summary\n\n**Score: 74/100.**")).toEqual([]);
  });

  it("keeps an item with no tags, as the fix alone", () => {
    expect(teardownFixes("## Prioritized fix list\n\n1. Just do this.\n")).toEqual([{ fix: "Just do this.", tag: "" }]);
  });
});

describe("the Roast pill reads only the full teardown (collector#371)", () => {
  const FULL = { url: ZERO, at: AT, score: 74, fixes: teardownFixes(FIX_LIST_TEARDOWN) };

  const svc = (full: Svc["full"], over: Partial<Svc> = {}): Svc => ({
    name: "Northwind",
    url: ZERO,
    status: "online",
    ms: 120,
    error: null,
    hosting: null,
    paid: true,
    full,
    ...over,
  });
  const render = (list: Svc[]) => renderToStaticMarkup(createElement(ServiceRows, { list }));
  const pill = (html: string) => html.match(/<a class="roast[^"]*"[^>]*>[^<]*<\/a>/)?.[0] || "";

  beforeEach(() => vi.stubEnv("TZ", "America/New_York"));

  it("shows the teardown's score and date, opens the teardown in this page, and colours it by its band", () => {
    const p = pill(render([svc(FULL)]));
    expect(p).toContain(`href="${fullRoastHref(ZERO)}"`);
    expect(p).toContain(">74<");
    expect(p).toContain(`class="roast ${roastBand(74)}"`);
    expect(p).not.toContain("quarry.dividendsolo.com");
    expect(p).not.toContain("target=");
  });

  it("shows the first three fixes on hover, tinted by the band", () => {
    const p = pill(render([svc(FULL)]));
    expect(p).toContain('data-tip-title="What to fix first"');
    expect(p).toContain(`data-tip-tone="${roastBand(74)}"`);
    const items = JSON.parse(
      (p.match(/data-tip-items="([^"]*)"/)?.[1] || "[]")
        .replaceAll("&quot;", '"')
        .replaceAll("&#x27;", "'")
        .replaceAll("&amp;", "&"),
    );
    expect(items).toEqual(FULL.fixes.map((f) => [f.fix, f.tag]));
  });

  it("shows an arrow to the score after the top fixes, coloured by that score's band", () => {
    const html = render([svc({ ...FULL, after: 86 })]);
    expect(pill(html)).toContain(">74<");
    expect(html).toContain(
      `<span class="roast-after" title="Score after the top 3 fixes"><span class="arrow">→</span> <span class="${roastBand(86)}">86</span></span>`,
    );
  });

  it("puts the date first, in parentheses, then the score, then the arrow", () => {
    const html = render([svc({ ...FULL, after: 86 })]);
    const cell = html.slice(html.indexOf('class="col-roast'), html.indexOf('class="col-ms'));
    const text = cell
      .replace(/^[^>]*>/, "")
      .replace(/<[^>]*$/, "")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    expect(text).toMatch(/^\(Nov 30\) 74 ?→ 86/);
    expect(html).toContain('<span class="roast-day">(Nov 30)</span>');
  });

  it("shows no arrow for a teardown without that score, or one no higher than today", () => {
    expect(render([svc(FULL)])).not.toContain("roast-after");
    expect(render([svc({ ...FULL, after: 74 })])).not.toContain("roast-after");
  });

  it("names the score after the fixes in the hover card's title", () => {
    expect(pill(render([svc({ ...FULL, after: 86 })]))).toContain('data-tip-title="What to fix first: 74 → 86"');
  });

  it("gives a teardown with no fix list no hover card", () => {
    expect(pill(render([svc({ ...FULL, fixes: [] })]))).not.toContain("data-tip");
  });

  it("shows the date alone, uncoloured, for a teardown with no score line", () => {
    const html = render([svc({ ...FULL, score: null })]);
    expect(html).toMatch(/<a class="roast" [^>]*><span class="roast-day">\(Nov 30\)<\/span><\/a>/);
  });

  it("shows N/A for a site with no teardown", () => {
    expect(render([svc(null)])).toMatch(/<span class="col-roast sub services-sub analytics-sub inbox-sub pages-sub roast-sub running-sub waiting-sub"><span class="faint">N\/A<\/span><\/span>/);
    expect(render([svc(null)])).not.toContain("—");
  });

  it("shows a failed roast beside the old score, with the reason, and only then", () => {
    const html = render([svc(FULL, { roast_failed: "PageRoast answered 502" })]);
    expect(pill(html)).toContain(">74<");
    expect(html).toMatch(/roast-failed"[^>]*data-tip="PageRoast answered 502"[^>]*>failed</);
    expect(render([svc(FULL)])).not.toContain("roast-failed");
  });

  it("has no per-service roast setting: N/A comes only from a missing teardown", () => {
    const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8");
    expect(read("lib/server/config.ts")).not.toMatch(/roast\?: boolean/);
    expect(read("lib/server/services.ts")).not.toContain("roastable");
    expect(read("components/services.tsx")).not.toContain("roastable");
  });
});

describe("Collector never reads Quarry's free roast", () => {
  const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8");
  it("has no free-roast reader and no Quarry report link", () => {
    expect(fs.existsSync(path.join(process.cwd(), "lib", "server", "roast.ts"))).toBe(false);
    for (const f of [
      "lib/server/services.ts",
      "app/api/full-roast/route.ts",
      "components/services.tsx",
      "components/roast.tsx",
    ]) {
      expect(read(f)).not.toMatch(/latestRoast|roastLink|QUARRY_ADMIN|\/api\/latest/);
    }
  });
});
