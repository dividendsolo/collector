import fs from "node:fs";
import { type Config, config, type Service } from "./config";
import { secret } from "./env";
import { fetchWithTimeout, HttpError, isRetryable } from "./http";
import { FULL_ROASTS_PATH, ROAST_TRIES_PATH } from "./paths";
import { withRetry } from "./retry";
import { saveStateFile } from "./state-file";

export const PAGEROAST_KEY = "PAGEROAST_ADMIN";
export const PAGEROAST_URL = "PAGEROAST_URL";

export const roastKey = (): string => secret(PAGEROAST_KEY);

function pageroast(): string {
  const url = secret(PAGEROAST_URL).replace(/\/+$/, "");
  if (!url.startsWith("https://")) throw new Error(`${PAGEROAST_URL} in .env is not an https address`);
  return url;
}

const START_TIMEOUT_S = 180;
const READ_TIMEOUT_S = 30;
const POLL_MS = 15_000;
const GIVE_UP_MS = 20 * 60_000;

export interface FullRoastEntry {
  at: number;
  model: string;
  text: string;
}

export type FullRoasts = Record<string, FullRoastEntry>;

const web = (v: unknown): v is string => typeof v === "string" && /^https?:\/\//i.test(v);

const HEALTH_PATH = /^\/(?:up|health|healthz|ping|status)\/?$/i;

const healthCheck = (url: string) => {
  try {
    return HEALTH_PATH.test(new URL(url).pathname);
  } catch {
    return true;
  }
};

export const roastSites = (cfg: Config = config()): Service[] =>
  (cfg.services || []).filter((s) => Boolean(s) && web(s.url) && !healthCheck(s.url));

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

export interface RoastTry {
  at: number;
  why: string | null;
}

export function readRoastTries(): Record<string, RoastTry> {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(ROAST_TRIES_PATH, "utf8"));
  } catch {
    return {};
  }
  const out: Record<string, RoastTry> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [url, v] of Object.entries(raw as Record<string, Partial<RoastTry> | null>)) {
    if (typeof v?.at !== "number" || !Number.isFinite(v.at)) continue;
    out[url] = { at: v.at, why: typeof v.why === "string" && v.why ? v.why : null };
  }
  return out;
}

function writeRoastTry(url: string, t: RoastTry): void {
  saveStateFile(ROAST_TRIES_PATH, { ...readRoastTries(), [url]: t });
}

interface Teardown {
  id?: string;
  status?: string;
  markdown?: string | null;
  error?: string;
}

async function ask(key: string, query: string, init: RequestInit, seconds: number): Promise<Teardown> {
  const r = await fetchWithTimeout(
    `${pageroast()}/api/teardown${query}`,
    { ...init, headers: { "content-type": "application/json", "x-admin": key }, cache: "no-store", redirect: "error" },
    seconds,
  );
  const answer = (await r.json().catch(() => null)) as Teardown | null;
  if (!r.ok) throw new HttpError(r.status, `PageRoast answered ${r.status}${answer?.error ? `: ${answer.error}` : ""}`);
  if (!answer) throw new Error("PageRoast's answer was not JSON");
  return answer;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function teardown(url: string, key: string, sleep: (ms: number) => Promise<void>): Promise<string> {
  const { id } = await ask(key, "", { method: "POST", body: JSON.stringify({ url }) }, START_TIMEOUT_S);
  if (!id) throw new Error("PageRoast started no teardown");
  for (let waited = 0; waited < GIVE_UP_MS; waited += POLL_MS) {
    await sleep(POLL_MS);
    const got = await withRetry(() => ask(key, `?id=${encodeURIComponent(id)}`, {}, READ_TIMEOUT_S), {
      retryOn: isRetryable,
      sleep,
    });
    if (got.status === "error") throw new Error("PageRoast could not finish the teardown");
    if (got.status !== "done") continue;
    if (!got.markdown?.trim()) throw new Error("PageRoast's teardown came back empty");
    return got.markdown;
  }
  throw new Error("PageRoast did not finish the teardown in 20 minutes");
}

export async function runFullRoast(cfg: Config, url: string, key: string, sleep = pause): Promise<Service> {
  const site = siteOf(cfg, url);
  if (!site) throw new Error(`${url} is not a page in config.json's services`);
  writeRoastTry(site.url, { at: Date.now(), why: null });
  try {
    const text = await teardown(site.url, key, sleep);
    writeFullRoast(site.url, { at: Date.now(), model: "pageroast", text });
    return site;
  } catch (e) {
    writeRoastTry(site.url, { at: Date.now(), why: (e as Error).message });
    throw e;
  }
}
