import { type FullRoast, teardownFixes, teardownScore, teardownScoreAfter } from "../full-roast";
import { config, type Service } from "./config";
import { readFullRoasts, readRoastTries, roastKey } from "./full-roast";
import { fetchWithTimeout, why } from "./http";
import { once } from "./store";

export const SLOW_SECONDS = 3;

export interface Checked {
  name: string;
  url: string;
  status: "online" | "slow" | "down";
  code: number | null;
  ms: number;
  error: string | null;
  checked_at: number;
  hosting: string | null;
  paid: boolean;
  checked?: "online" | "slow" | "down";
  full?: FullRoast | null;
  roast_failed?: string | null;
  [key: string]: unknown;
}

export function confirmDown(list: Checked[], prev: Checked[]): Checked[] {
  return list.map((s) => {
    const checked = s.status;
    if (checked !== "down") return { ...s, checked };
    const before = prev.find((p) => p.name === s.name && p.url === s.url);
    const failedBefore = (before?.checked ?? before?.status) === "down";
    return { ...s, checked, status: failedBefore ? "down" : "slow" };
  });
}

const HOST_HEADERS: [string, string][] = [
  ["x-vercel-id", "Vercel"],
  ["fly-request-id", "Fly.io"],
  ["x-nf-request-id", "Netlify"],
  ["x-railway-request-id", "Railway"],
  ["x-render-origin-server", "Render"],
];

export function hostFromHeaders(get: (name: string) => string | null | undefined): string | null {
  for (const [name, host] of HOST_HEADERS) if (get(name)) return host;
  return null;
}

const onCloudflare = (url: string) => /\.(?:workers|pages)\.dev$/i.test(new URL(url).hostname);

export async function check(service: Service): Promise<Checked> {
  const start = Date.now();
  let code: number | null = null;
  let error: string | null = null;
  let hosting: string | null = null;
  try {
    const r = await fetchWithTimeout(
      service.url,
      { headers: { "User-Agent": "collector-health-check", ...(service.headers || {}) }, cache: "no-store" },
      10,
    );
    code = r.status;
    hosting = onCloudflare(service.url) ? "Cloudflare" : hostFromHeaders((n) => r.headers.get(n));
    if (r.status >= 400) error = `HTTP ${r.status}`;
    await r.body?.cancel().catch(() => {});
  } catch (e) {
    error = why(e).slice(0, 140);
  }
  const ms = Date.now() - start;
  const { headers: _h, ...rest } = service;
  return {
    ...rest,
    status: error ? "down" : ms > SLOW_SECONDS * 1000 ? "slow" : "online",
    code,
    ms,
    error,
    checked_at: Math.floor(Date.now() / 1000),
    hosting,
    paid: service.paid === true,
  };
}

export function serviceLogLines(list: Checked[]): string[] {
  return list
    .filter((s) => s.status !== "online")
    .map((s) =>
      [
        "[services]",
        new Date(s.checked_at * 1000).toISOString(),
        s.name,
        s.status,
        `${s.ms} ms`,
        ...(s.error ? [s.error] : []),
      ].join(" "),
    );
}

const state = once("services", () => ({ list: [] as Checked[], busy: null as Promise<Checked[]> | null }));

const teardownOf = (url: string, e: { at: number; text: string }): FullRoast => ({
  url,
  at: e.at,
  score: teardownScore(e.text),
  after: teardownScoreAfter(e.text),
  fixes: teardownFixes(e.text),
});

export function checkServices(): Promise<Checked[]> {
  if (!state.busy) {
    state.busy = Promise.all((config().services || []).map(check))
      .then((list) => {
        for (const line of serviceLogLines(list)) console.log(line);
        const roasts = readFullRoasts();
        const tries = roastKey() ? readRoastTries() : {};
        state.list = confirmDown(list, state.list).map((s) => ({
          ...s,
          full: roasts[s.url] ? teardownOf(s.url, roasts[s.url]) : null,
          roast_failed: tries[s.url]?.why ?? null,
        }));
        return state.list;
      })
      .finally(() => {
        state.busy = null;
      });
  }
  return state.busy;
}

export const lastServices = () => state.list;
