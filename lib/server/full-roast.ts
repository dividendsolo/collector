import fs from "node:fs";
import { type Config, config, type Service } from "./config";
import { envFile } from "./env";
import { fetchWithTimeout } from "./http";
import { FULL_ROASTS_PATH } from "./paths";
import { runText } from "./run";
import { saveStateFile } from "./state-file";

export const ROAST_MODEL = "claude-sonnet-5-5";
export const ROAST_MAX_TOKENS = 40000;
export const PROMPT_REPO_ENV = "COLLECTOR_FULL_ROAST_REPO";
export const PROMPT_FILE = "prompts/full.md";
export const ANTHROPIC = "https://api.anthropic.com";

export const promptRepo = (base: NodeJS.ProcessEnv = process.env): string =>
  envFile()[PROMPT_REPO_ENV] || base[PROMPT_REPO_ENV] || "";

const PAGE_TIMEOUT_S = 30;
const AI_TIMEOUT_S = 600;
const PAGE_TEXT_LIMIT = 9000;
const THIN_PAGE = 300;

export interface FullRoastEntry {
  at: number;
  model: string;
  text: string;
}

export type FullRoasts = Record<string, FullRoastEntry>;

export interface Page {
  url: string;
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: boolean;
  viewport: boolean;
  h1: string[];
  h2: string[];
  h3: string[];
  buttons: string[];
  images: number;
  imagesMissingAlt: number;
  scripts: number;
  htmlKB: number;
  forms: number;
  text: string;
}

const web = (v: unknown): v is string => typeof v === "string" && /^https?:\/\//i.test(v);

export const roastSites = (cfg: Config = config()): Service[] =>
  (cfg.services || []).filter((s) => Boolean(s) && web(s.url));

export const siteOf = (cfg: Config, url: string): Service | null => roastSites(cfg).find((s) => s.url === url) ?? null;

function entryOf(v: unknown): FullRoastEntry | null {
  const e = v as Partial<FullRoastEntry> | null;
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  if (typeof e.text !== "string" || !e.text.trim()) return null;
  if (typeof e.at !== "number" || !Number.isFinite(e.at)) return null;
  return { at: e.at, model: typeof e.model === "string" ? e.model : "", text: e.text };
}

export function readFullRoasts(): FullRoasts {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(FULL_ROASTS_PATH, "utf8"));
  } catch {
    return {};
  }
  const all = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: FullRoasts = {};
  for (const [url, v] of Object.entries(all)) {
    const e = entryOf(v);
    if (e) out[url] = e;
  }
  return out;
}

export function writeFullRoast(url: string, e: FullRoastEntry): void {
  const store = readFullRoasts();
  store[url] = e;
  saveStateFile(FULL_ROASTS_PATH, store);
}

export async function fullPrompt(repo = promptRepo()): Promise<string> {
  const local = process.env.COLLECTOR_FULL_PROMPT || "";
  if (local) return fs.readFileSync(local, "utf8");
  if (!repo) {
    throw new Error(
      `${PROMPT_REPO_ENV} names no repo that holds ${PROMPT_FILE}, and COLLECTOR_FULL_PROMPT names no local copy`,
    );
  }
  const r = await runText(
    ["gh", "api", `repos/${repo}/contents/${PROMPT_FILE}`, "-H", "Accept: application/vnd.github.raw"],
    { timeout: 20 },
  );
  if (!r.ok || !r.stdout.trim()) {
    throw new Error(`could not read ${PROMPT_FILE} from ${repo}: ${r.error || "an empty answer"}`);
  }
  return r.stdout;
}

const strip = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20000)
    .replace(/(.{15,200}?)(?: \1)+/g, "$1");

export function extract(html: string, url: string): Page {
  const meta = (name: string) => {
    const tag = html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, "i"));
    const c = tag?.[0].match(/content=["']([^"']*)["']/i);
    return c ? c[1] : "";
  };
  const all = (re: RegExp, n = 30) =>
    [...new Set([...html.matchAll(re)].map((m) => strip(m[1])).filter(Boolean))].slice(0, n);
  const body = html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  let text = strip(body);
  for (const h of all(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi, 60)) {
    if (h.length > 15) {
      const i = text.indexOf(h);
      if (i >= 0)
        text =
          text.slice(0, i + h.length) +
          text
            .slice(i + h.length)
            .split(h)
            .join(" ");
    }
  }
  return {
    url,
    title: strip((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ""),
    description: meta("description"),
    ogTitle: meta("og:title"),
    ogDescription: meta("og:description"),
    ogImage: Boolean(meta("og:image")),
    viewport: Boolean(meta("viewport")),
    h1: all(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, 5),
    h2: all(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, 20),
    h3: all(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, 20),
    buttons: [
      ...new Set([
        ...all(/<button[^>]*>([\s\S]*?)<\/button>/gi, 40),
        ...all(/<a[^>]*class=["'][^"']*(?:btn|button|cta)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi, 40),
      ]),
    ].slice(0, 25),
    images: imgs.length,
    imagesMissingAlt: imgs.filter((i) => !/\balt=["'][^"']+/i.test(i)).length,
    scripts: (html.match(/<script\b/gi) || []).length,
    htmlKB: Math.round(html.length / 1024),
    forms: (html.match(/<form\b/gi) || []).length,
    text: text.replace(/\s+/g, " ").slice(0, PAGE_TEXT_LIMIT),
  };
}

export const pageBlock = (p: Page) => `URL: ${p.url}
<title>: ${p.title || "(missing)"}
Meta description: ${p.description || "(missing)"}
OG title/description/image: ${p.ogTitle || "-"} / ${p.ogDescription || "-"} / ${p.ogImage ? "yes" : "no"}
Mobile viewport tag: ${p.viewport ? "yes" : "NO"}
H1: ${JSON.stringify(p.h1)}
H2: ${JSON.stringify(p.h2)}
H3: ${JSON.stringify(p.h3)}
Buttons/CTAs: ${JSON.stringify(p.buttons)}
Images: ${p.images} (missing alt: ${p.imagesMissingAlt}); script tags: ${p.scripts}; HTML size: ${p.htmlKB}KB; forms: ${p.forms}
Visible text (truncated):
"""${p.text}"""`;

export async function readPage(url: string): Promise<Page> {
  const r = await fetchWithTimeout(
    url,
    { headers: { "User-Agent": "collector-full-roast" }, cache: "no-store" },
    PAGE_TIMEOUT_S,
  );
  const html = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return extract(html, r.url || url);
}

export async function askClaude(key: string, system: string, block: string, base = ANTHROPIC) {
  const r = await fetchWithTimeout(
    `${base}/v1/messages`,
    {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: ROAST_MODEL,
        max_tokens: ROAST_MAX_TOKENS,
        system,
        messages: [{ role: "user", content: block }],
      }),
    },
    AI_TIMEOUT_S,
  );
  const answer = (await r.json().catch(() => null)) as {
    content?: { text?: string }[];
    usage?: Record<string, number>;
    error?: { message?: string };
  } | null;
  if (!r.ok) throw new Error(`the model refused: ${answer?.error?.message || r.status}`);
  const text = (answer?.content || []).map((c) => c.text || "").join("");
  if (!text.trim()) throw new Error("the model answered nothing");
  return { text, usage: answer?.usage || {} };
}

export async function runFullRoast(cfg: Config, url: string, key: string, system: string) {
  const site = siteOf(cfg, url);
  if (!site) throw new Error(`${url} is not a service in config.json`);
  const page = await readPage(site.url);
  if (page.text.length < THIN_PAGE) {
    throw new Error("the page has almost no readable text (rendered by JavaScript, or behind a login)");
  }
  const { text, usage } = await askClaude(key, system, pageBlock(page));
  writeFullRoast(site.url, { at: Date.now(), model: ROAST_MODEL, text });
  return { site, page, usage };
}
