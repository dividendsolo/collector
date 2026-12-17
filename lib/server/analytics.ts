import { swr } from "./cache";
import { type AnalyticsSource, config } from "./config";
import { secret } from "./env";
import { bearer, getJson, HttpError, why } from "./http";

export const WINDOWS = [7, 28, 91] as const;
export type WindowDays = (typeof WINDOWS)[number];

const LIMIT = 20;

export type Group = { key: string; visitors: number; pageviews: number | null };
export type Goal = { name: string; count: number; visitors: number };
export type Day = { day: string; visitors: number; pageviews: number };

export type FunnelStep = {
  name: string;
  kind: string;
  value: string | null;
  visitors: number;
  conversion: number;
  dropoff: number | null;
};

export type Funnel = {
  site: string;
  funnel: string;
  steps: FunnelStep[];
  totals: { entered: number; completed: number; conversion: number | null };
};

export type RevenueAmount = {
  currency: string;
  amount: number;
  payments: number;
  gross: number;
  refunded: number;
  paid: number;
  refunds: number;
};

export type Revenue = { amounts: RevenueAmount[] };

export interface SiteStats {
  funnels: Funnel[];
  revenue?: Revenue;
  totals: { visitors: number; pageviews: number };
  bots: { visitors: number; pageviews: number };
  goals_total: number;
  daily: Day[];
  pages: Group[];
  referrers: Group[];
  goals: Goal[];
  countries: Group[];
  devices: Group[];
  browsers: Group[];
  imported: string[];
}

export interface SiteRead {
  site: string;
  error?: string;
  stats?: SiteStats;
}

export interface SourceRead {
  name: string;
  from: string;
  to: string;
  error?: string;
  sites: SiteRead[];
}

export interface Analytics {
  days: WindowDays;
  sources: SourceRead[];
  repos?: Record<string, string>;
}

export function siteRepos(sources: Pick<AnalyticsSource, "repos">[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of sources)
    for (const [site, repo] of Object.entries(s.repos || {}))
      if (typeof repo === "string") out[site.trim().toLowerCase()] = repo;
  return out;
}

export const pickWindow = (v: unknown): WindowDays =>
  (WINDOWS as readonly number[]).includes(Number(v)) ? (Number(v) as WindowDays) : 7;

export function dayIn(tz: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    now,
  );
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function windowFor(days: WindowDays, tz: string, now: Date): { from: string; to: string } {
  const to = dayIn(tz, now);
  return { from: addDays(to, -(days - 1)), to };
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const nullableNum = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const rows = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const groups = (v: unknown): Group[] =>
  rows(v).map((g) => ({
    key: String(g?.key ?? ""),
    visitors: num(g?.visitors),
    pageviews: g?.pageviews === null ? null : num(g?.pageviews),
  }));

const funnelsOf = (v: unknown): Funnel[] =>
  rows(v).map((f) => ({
    site: String(f?.site ?? ""),
    funnel: String(f?.funnel ?? ""),
    steps: rows(f?.steps).map((s) => ({
      name: String(s?.name ?? ""),
      kind: String(s?.kind ?? ""),
      value: typeof s?.value === "string" ? s.value : null,
      visitors: num(s?.visitors),
      conversion: num(s?.conversion),
      dropoff: nullableNum(s?.dropoff),
    })),
    totals: {
      entered: num(f?.totals?.entered),
      completed: num(f?.totals?.completed),
      conversion: nullableNum(f?.totals?.conversion),
    },
  }));

const revenueOf = (v: unknown): Revenue | undefined => {
  if (!v || typeof v !== "object") return undefined;
  return {
    amounts: rows((v as { amounts?: unknown }).amounts).map((a) => ({
      currency: String(a?.currency ?? "").toLowerCase(),
      amount: num(a?.amount),
      payments: num(a?.payments),
      gross: num(a?.gross),
      refunded: num(a?.refunded),
      paid: num(a?.paid),
      refunds: num(a?.refunds),
    })),
  };
};

export function readStats(body: any, from: string, to: string): SiteStats {
  const counted = new Map(rows(body?.days).map((d) => [String(d?.day), d]));
  const daily: Day[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const d = counted.get(day);
    daily.push({ day, visitors: num(d?.visitors), pageviews: num(d?.pageviews) });
  }
  const goals = rows(body?.goals).map((g) => ({
    name: String(g?.name ?? ""),
    count: num(g?.count),
    visitors: num(g?.visitors),
  }));
  return {
    funnels: funnelsOf(body?.funnels),
    revenue: revenueOf(body?.revenue),
    totals: { visitors: num(body?.totals?.visitors), pageviews: num(body?.totals?.pageviews) },
    bots: { visitors: num(body?.bots?.visitors), pageviews: num(body?.bots?.pageviews) },
    goals_total: goals.reduce((sum, g) => sum + g.count, 0),
    daily,
    pages: groups(body?.pages),
    referrers: groups(body?.referrers),
    goals,
    countries: groups(body?.countries),
    devices: groups(body?.devices),
    browsers: groups(body?.browsers),
    imported: rows(body?.days)
      .filter((d) => d?.imported === true)
      .map((d) => String(d.day)),
  };
}

const errorText = (e: unknown) => (e instanceof HttpError ? `HTTP ${e.code}` : why(e));

export async function readSource(
  source: AnalyticsSource,
  days: WindowDays,
  now: Date = new Date(),
  token: (key: string) => string = secret,
): Promise<SourceRead> {
  const tz = source.tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { from, to } = windowFor(days, tz, now);
  const name = source.name || source.url;
  const sites = (source.sites || []).filter((s): s is string => typeof s === "string");
  const t = token(source.key);
  if (!t) return { name, from, to, error: `no token: set ${source.key} in .env`, sites: [] };
  const base = source.url.replace(/\/+$/, "");
  const read = async (site: string): Promise<SiteRead> => {
    const q = new URLSearchParams({ site, from, to, limit: String(LIMIT) });
    try {
      return { site, stats: readStats(await getJson(`${base}/api/stats?${q}`, bearer(t), 15), from, to) };
    } catch (e) {
      return { site, error: errorText(e) };
    }
  };
  return { name, from, to, sites: await Promise.all(sites.map(read)) };
}

export const analyticsSources = (): AnalyticsSource[] =>
  (config().analytics || []).filter((s) => typeof s?.url === "string" && /^https?:\/\//.test(s.url));

const caches = Object.fromEntries(
  WINDOWS.map((days) => [
    days,
    swr<Analytics>(`analytics:${days}`, 300_000, async () => ({
      days,
      sources: await Promise.all(analyticsSources().map((s) => readSource(s, days))),
      repos: siteRepos(analyticsSources()),
    })),
  ]),
) as Record<WindowDays, ReturnType<typeof swr<Analytics>>>;

export const analytics = (days: WindowDays) => caches[days].get();
