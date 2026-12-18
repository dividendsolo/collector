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
const promptBefore = process.env.COLLECTOR_FULL_PROMPT;
const repoBefore = process.env.COLLECTOR_FULL_ROAST_REPO;
const ghBinBefore = process.env.COLLECTOR_GH_BIN;
const CONFIG = path.join(dir, "config.json");
const STORE = path.join(dir, "full-roasts.json");
const PROMPT = path.join(dir, "full.md");
const BIN = path.join(dir, "bin");
const ARGS = path.join(dir, "gh-args.txt");

process.env.COLLECTOR_CONFIG = CONFIG;
process.env.COLLECTOR_FULL_PROMPT = PROMPT;
process.env.COLLECTOR_FULL_ROAST_REPO = "example/roasts";
process.env.COLLECTOR_GH_BIN = BIN;

const ZERO = "https://northwind.example";
const ANALYTICS = "https://analytics.example.com";

const SITES = {
  services: [
    { name: "Northwind", url: ZERO, paid: true },
    { name: "Analytics", url: ANALYTICS },
    { name: "File", url: "file:///tmp/x" },
    { name: "No url" },
  ],
};

const CFG = () => SITES as unknown as Config;

const COPY = Array.from(
  { length: 30 },
  (_, i) => `Line ${i} of the page: the words a visitor actually reads here.`,
).join(" ");
const PAGE = `<html><head><title>Northwind — stop overpaying for your stack</title>
<meta name="description" content="One flat price for the whole stack.">
<meta property="og:title" content="Northwind"><meta property="viewport" content="width=device-width">
<script src="/a.js"></script><style>body{color:red}</style></head>
<body><h1>Stop overpaying for your stack</h1><h2>One flat price</h2>
<button class="cta">Start free</button><img src="/x.png"><p>${COPY}</p></body></html>`;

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
  fs.writeFileSync(PROMPT, "# Full teardown prompt\nQuote the page's own words.");
  fs.rmSync(STORE, { force: true });
  fs.rmSync(ARGS, { force: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

afterAll(() => {
  for (const [key, before] of [
    ["COLLECTOR_CONFIG", configBefore],
    ["COLLECTOR_FULL_PROMPT", promptBefore],
    ["COLLECTOR_FULL_ROAST_REPO", repoBefore],
    ["COLLECTOR_GH_BIN", ghBinBefore],
  ] as const) {
    if (before === undefined) delete process.env[key];
    else process.env[key] = before;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

const stored = () => JSON.parse(fs.readFileSync(STORE, "utf8"));

describe("the pages a full teardown may run against (collector#372)", () => {
  it("is the sites in Service health, read from config.json", () => {
    expect(mod.roastSites(CFG()).map((s) => s.name)).toEqual(["Northwind", "Analytics"]);
  });

  it("refuses every other URL, and nothing else", () => {
    expect(mod.siteOf(CFG(), ZERO)?.name).toBe("Northwind");
    expect(mod.siteOf(CFG(), "https://evil.example.com")).toBeNull();
    expect(mod.siteOf(CFG(), `${ZERO}/pricing`)).toBeNull();
    expect(mod.siteOf(CFG(), "http://localhost:4000")).toBeNull();
    expect(mod.siteOf({} as never, ZERO)).toBeNull();
  });

  it("refuses a URL outside the list before it reads the page or the model", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(mod.runFullRoast(CFG(), "https://evil.example.com", "k3y", "SYS")).rejects.toThrow(
      "not a service in config.json",
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(fs.existsSync(STORE)).toBe(false);
  });
});

describe("one site's full teardown (collector#372)", () => {
  const answers = (out: string) =>
    vi.fn(async (url: string) =>
      String(url).startsWith(mod.ANTHROPIC)
        ? new Response(
            JSON.stringify({ content: [{ text: out }], usage: { input_tokens: 1200, output_tokens: 800 } }),
            { status: 200 },
          )
        : new Response(PAGE, { status: 200 }),
    );

  it("reads the page, asks the model the way Quarry's generateFull does, and keeps the teardown", async () => {
    const fetch = answers(TEARDOWN);
    vi.stubGlobal("fetch", fetch);
    const { usage } = await mod.runFullRoast(CFG(), ZERO, "k3y", "# Full teardown prompt");
    expect(usage).toEqual({ input_tokens: 1200, output_tokens: 800 });

    const [pageUrl] = fetch.mock.calls[0] as unknown as [string];
    expect(pageUrl).toBe(ZERO);
    const [apiUrl, init] = fetch.mock.calls[1] as unknown as [
      string,
      RequestInit & { headers: Record<string, string> },
    ];
    expect(apiUrl).toBe(`${mod.ANTHROPIC}/v1/messages`);
    expect(init.headers["x-api-key"]).toBe("k3y");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(mod.ROAST_MAX_TOKENS).toBe(40000);
    expect(body.max_tokens).toBe(mod.ROAST_MAX_TOKENS);
    expect(body.system).toBe("# Full teardown prompt");
    expect(body.messages[0].content).toContain("<title>: Northwind — stop overpaying for your stack");
    expect(body.messages[0].content).toContain("Mobile viewport tag: yes");
    expect(body.messages[0].content).toContain('Buttons/CTAs: ["Start free"]');
    expect(body.messages[0].content).toContain("Images: 1 (missing alt: 1)");
    expect(body.messages[0].content).toContain("Stop overpaying for your stack");
    expect(body.messages[0].content).not.toContain("<script");

    const entry = stored()[ZERO];
    expect(entry.text).toBe(TEARDOWN);
    expect(entry.model).toBe("claude-sonnet-5-5");
    expect(Number.isFinite(entry.at)).toBe(true);
  });

  it("keeps a site's earlier teardown when another site is written", async () => {
    vi.stubGlobal("fetch", answers(TEARDOWN));
    await mod.runFullRoast(CFG(), ZERO, "k3y", "SYS");
    await mod.runFullRoast(CFG(), ANALYTICS, "k3y", "SYS");
    expect(Object.keys(stored())).toEqual([ZERO, ANALYTICS]);
    expect(mod.readFullRoasts()[ZERO].text).toBe(TEARDOWN);
  });

  it("refuses a page with almost no readable text instead of roasting it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html><title>Soon</title><body></body></html>", { status: 200 })),
    );
    await expect(mod.runFullRoast(CFG(), ANALYTICS, "k3y", "SYS")).rejects.toThrow("almost no readable text");
    expect(fs.existsSync(STORE)).toBe(false);
  });

  it("names a refusal of the model, and keeps no teardown", async () => {
    const fetch = vi.fn(async (url: string) =>
      String(url).startsWith(mod.ANTHROPIC)
        ? new Response(JSON.stringify({ error: { message: "credit balance is too low" } }), { status: 400 })
        : new Response(PAGE, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetch);
    await expect(mod.runFullRoast(CFG(), ZERO, "k3y", "SYS")).rejects.toThrow("credit balance is too low");
    expect(fs.existsSync(STORE)).toBe(false);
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

describe("the prompt stays Quarry's own (collector#372)", () => {
  it("reads a checkout's prompts/full.md when COLLECTOR_FULL_PROMPT names one", async () => {
    fs.writeFileSync(PROMPT, "# From the checkout\nOnly this.");
    expect(await mod.fullPrompt()).toContain("Only this.");
  });

  it("fetches prompts/full.md from the repo the setting names, so no copy of it lives here", async () => {
    fs.mkdirSync(BIN, { recursive: true });
    const gh = path.join(BIN, "gh");
    fs.writeFileSync(gh, `#!/bin/sh\nprintf '%s\\n' "$@" > ${ARGS}\nprintf '%s\\n' "# From the prompt's own repo"\n`);
    fs.chmodSync(gh, 0o755);
    delete process.env.COLLECTOR_FULL_PROMPT;
    try {
      expect(await mod.fullPrompt()).toContain("From the prompt's own repo");
      const called = fs.readFileSync(ARGS, "utf8");
      expect(called).toContain("repos/example/roasts/contents/prompts/full.md");
    } finally {
      process.env.COLLECTOR_FULL_PROMPT = PROMPT;
    }
  });

  it("says so when the prompt cannot be read, rather than roasting with nothing", async () => {
    fs.mkdirSync(BIN, { recursive: true });
    const gh = path.join(BIN, "gh");
    fs.writeFileSync(gh, "#!/bin/sh\nexit 1\n");
    fs.chmodSync(gh, 0o755);
    delete process.env.COLLECTOR_FULL_PROMPT;
    try {
      await expect(mod.fullPrompt()).rejects.toThrow("could not read prompts/full.md from example/roasts");
    } finally {
      process.env.COLLECTOR_FULL_PROMPT = PROMPT;
    }
  });

  it("names the setting when nothing says where the prompt is", async () => {
    const repo = process.env[mod.PROMPT_REPO_ENV];
    delete process.env.COLLECTOR_FULL_PROMPT;
    delete process.env[mod.PROMPT_REPO_ENV];
    try {
      await expect(mod.fullPrompt()).rejects.toThrow(mod.PROMPT_REPO_ENV);
    } finally {
      process.env.COLLECTOR_FULL_PROMPT = PROMPT;
      if (repo !== undefined) process.env[mod.PROMPT_REPO_ENV] = repo;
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
    expect(render([svc(null)])).toMatch(/<span class="col-roast sub"><span class="faint">N\/A<\/span><\/span>/);
    expect(render([svc(null)])).not.toContain("—");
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
