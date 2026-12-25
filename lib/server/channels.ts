import {
  CHANNELS,
  type ChannelDay,
  type ChannelId,
  type ChannelKey,
  type ChannelReport,
  SOURCES,
  YOUTUBE_SITE,
} from "../channels";
import { analyticsSources, WINDOWS, type WindowDays, windowFor } from "./analytics";
import { swr } from "./cache";
import type { AnalyticsSource } from "./config";
import { secret } from "./env";
import { bearer, getJson, HttpError, why } from "./http";

const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const text = (v: unknown) => (typeof v === "string" ? v : "");

const KNOWN = new Set<string>(CHANNELS.map((c) => c.id));
const channelId = (v: unknown): ChannelId => (KNOWN.has(text(v)) ? (v as ChannelId) : "other");

export function readChannels(body: any, sites: string[]): Omit<ChannelReport, "from" | "to" | "errors"> {
  const ours = new Set(sites);
  const mine = (v: unknown) => list(v).filter((row) => ours.has(text(row?.site)));
  const keys = (v: unknown): ChannelKey[] =>
    mine(v).map((row) => ({
      site: row.site,
      channel: channelId(row.channel),
      visitors: count(row.visitors),
      key: text(row.key),
    }));
  const days: ChannelDay[] = list(body?.days)
    .filter((row) => SOURCES.includes(row?.source) && (row.site === YOUTUBE_SITE || ours.has(row.site)))
    .map((row) => ({
      source: row.source,
      site: row.site,
      day: text(row.day),
      impressions: count(row.impressions),
      clicks: typeof row.clicks === "number" ? row.clicks : null,
    }));
  return {
    days,
    visitors: keys(body?.visitors).map(({ site, channel, visitors }) => ({ site, channel, visitors })),
    pages: keys(body?.pages),
    referrers: keys(body?.referrers),
    terms: mine(body?.terms).map((row) => ({
      site: row.site,
      key: text(row.key),
      impressions: count(row.impressions),
      clicks: count(row.clicks),
      position: typeof row.position === "number" ? row.position : null,
    })),
  };
}

export const sourceZone = (source: AnalyticsSource) => source.tz || Intl.DateTimeFormat().resolvedOptions().timeZone;

export async function readChannelRange(
  source: AnalyticsSource,
  range: { from: string; to: string },
  token: (key: string) => string = secret,
): Promise<ChannelReport> {
  const empty = { ...range, days: [], visitors: [], pages: [], referrers: [], terms: [] };
  const name = source.name || source.url;
  const t = token(source.key);
  if (!t) return { ...empty, errors: [`${name}: no token: set ${source.key} in .env`] };
  const sites = (source.sites || []).filter((s): s is string => typeof s === "string");
  const url = `${source.url.replace(/\/+$/, "")}/api/channels?${new URLSearchParams(range)}`;
  try {
    return { ...range, ...readChannels(await getJson(url, bearer(t), 15), sites), errors: [] };
  } catch (e) {
    return { ...empty, errors: [`${name}: ${e instanceof HttpError ? `HTTP ${e.code}` : why(e)}`] };
  }
}

export function joinReports(reports: ChannelReport[]): ChannelReport {
  const all = <K extends "days" | "visitors" | "pages" | "referrers" | "terms" | "errors">(key: K) =>
    reports.flatMap((r) => r[key] as unknown[]) as ChannelReport[K];
  return {
    from: reports[0]?.from ?? "",
    to: reports[0]?.to ?? "",
    days: all("days"),
    visitors: all("visitors"),
    pages: all("pages"),
    referrers: all("referrers"),
    terms: all("terms"),
    errors: all("errors"),
  };
}

const caches = Object.fromEntries(
  WINDOWS.map((days) => [
    days,
    swr<ChannelReport>(`channels:${days}`, 300_000, async () =>
      joinReports(
        await Promise.all(
          analyticsSources().map((s) => readChannelRange(s, windowFor(days, sourceZone(s), new Date()))),
        ),
      ),
    ),
  ]),
) as Record<WindowDays, ReturnType<typeof swr<ChannelReport>>>;

export const channels = (days: WindowDays) => caches[days].get();
