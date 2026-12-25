import { weekOf } from "./history";

export const SOURCES = ["google", "google-ai", "bing", "youtube"] as const;
export type ChannelSource = (typeof SOURCES)[number];

export const CHANNELS = [
  { id: "google", label: "Google search", fill: "var(--ch-google)" },
  { id: "google-ai", label: "Google AI answers", fill: "var(--ch-google-ai)" },
  { id: "bing", label: "Bing", fill: "var(--ch-bing)" },
  { id: "youtube", label: "YouTube", fill: "var(--ch-youtube)" },
  { id: "ai", label: "ChatGPT and other AI", fill: "var(--ch-ai)" },
  { id: "x", label: "X", fill: "var(--ch-x)" },
  { id: "other", label: "Other sites", fill: "var(--ch-other)" },
  { id: "direct", label: "Direct / unknown", fill: "var(--ch-direct)" },
] as const;
export type ChannelId = (typeof CHANNELS)[number]["id"];

export type ChannelDay = {
  source: ChannelSource;
  site: string;
  day: string;
  impressions: number;
  clicks: number | null;
};
export type ChannelVisitors = { site: string; channel: ChannelId; visitors: number };
export type ChannelKey = ChannelVisitors & { key: string };
export type SearchTerm = {
  site: string;
  key: string;
  impressions: number;
  clicks: number;
  position: number | null;
};

export type ChannelReport = {
  from: string;
  to: string;
  days: ChannelDay[];
  visitors: ChannelVisitors[];
  pages: ChannelKey[];
  referrers: ChannelKey[];
  terms: SearchTerm[];
  errors: string[];
};

export type ChannelRow = {
  id: ChannelId;
  label: string;
  fill: string;
  impressions: number | null;
  clicks: number | null;
  visitors: number | null;
};

export const YOUTUBE_SITE = "youtube";
const TOP = 10;

export function channelSites(report: ChannelReport): string[] {
  const visitors = new Map<string, number>();
  for (const row of report.visitors) visitors.set(row.site, (visitors.get(row.site) ?? 0) + row.visitors);
  for (const row of report.days) if (row.site !== YOUTUBE_SITE) visitors.set(row.site, visitors.get(row.site) ?? 0);
  return [...visitors].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([site]) => site);
}

type Measured = { impressions: number; clicks: number | null };

function measured(report: ChannelReport, source: ChannelSource, site: string | null): Measured | null {
  const days = report.days.filter((d) => d.source === source && (site === null || d.site === site));
  if (!days.length) return null;
  const clicks = days.map((d) => d.clicks);
  return {
    impressions: days.reduce((sum, d) => sum + d.impressions, 0),
    clicks: clicks.includes(null) ? null : clicks.reduce<number>((sum, c) => sum + (c ?? 0), 0),
  };
}

const less = (whole: number | null, part: number | null | undefined) =>
  whole === null ? null : Math.max(0, whole - (part ?? 0));

export function channelRows(report: ChannelReport, site: string | null): ChannelRow[] {
  const ai = measured(report, "google-ai", site);
  const seen: Partial<Record<ChannelId, Measured | null>> = {
    google: measured(report, "google", site),
    "google-ai": ai,
    bing: measured(report, "bing", site),
    youtube: measured(report, "youtube", site),
  };
  if (seen.google && ai) {
    seen.google = {
      impressions: less(seen.google.impressions, ai.impressions) ?? 0,
      clicks: less(seen.google.clicks, ai.clicks),
    };
  }
  return CHANNELS.map(({ id, label, fill }) => ({
    id,
    label,
    fill,
    impressions: seen[id]?.impressions ?? null,
    clicks: seen[id]?.clicks ?? null,
    visitors:
      id === "google-ai"
        ? null
        : report.visitors
            .filter((v) => v.channel === id && (site === null || v.site === site))
            .reduce((sum, v) => sum + v.visitors, 0),
  }));
}

export type Totals = { impressions: number; clicks: number; seen: number; visitors: number };

export function channelTotals(rows: ChannelRow[]): Totals {
  const clicked = rows.filter((r) => r.clicks !== null);
  const sum = (list: ChannelRow[], key: "impressions" | "clicks" | "visitors") =>
    list.reduce((total, r) => total + (r[key] ?? 0), 0);
  return {
    impressions: sum(rows, "impressions"),
    clicks: sum(clicked, "clicks"),
    seen: sum(clicked, "impressions"),
    visitors: sum(rows, "visitors"),
  };
}

export function shareText(part: number, whole: number): string {
  if (whole <= 0) return "–";
  const share = (part / whole) * 100;
  if (part > 0 && share < 0.1) return "<0.1%";
  return `${share.toFixed(1)}%`;
}

export const throughDay = (report: ChannelReport, source: ChannelSource): string | null =>
  report.days.reduce<string | null>(
    (last, d) => (d.source === source && (last === null || d.day > last) ? d.day : last),
    null,
  );

export type Detail = { site: string; key: string; visitors: number };

export function topKeys(rows: ChannelKey[], channel: ChannelId, site: string | null): Detail[] {
  return rows
    .filter((r) => r.channel === channel && (site === null || r.site === site))
    .sort((a, b) => b.visitors - a.visitors || a.key.localeCompare(b.key))
    .slice(0, TOP);
}

export const topTerms = (report: ChannelReport, site: string | null): SearchTerm[] =>
  report.terms
    .filter((t) => site === null || t.site === site)
    .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks)
    .slice(0, TOP);

export type Slice = { id: ChannelId; start: number; length: number };

export function ringSlices(values: { id: ChannelId; value: number }[], gap: number): Slice[] {
  const some = values.filter((v) => v.value > 0);
  const total = some.reduce((sum, v) => sum + v.value, 0);
  const space = some.length > 1 ? gap : 0;
  let at = 0;
  return some.map(({ id, value }) => {
    const share = (value / total) * 100;
    const slice = { id, start: at + space / 2, length: Math.max(0.3, share - space) };
    at += share;
    return slice;
  });
}

export function wholeWeeks<T extends { week: string }>(weeks: T[], from: string, through: string): T[] {
  return weeks.filter((w) => w.week >= from && sundayOf(w.week) <= through);
}

export function sundayOf(monday: string): string {
  const day = new Date(`${monday}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 6);
  return day.toISOString().slice(0, 10);
}

export type ImpressionWeek = { week: string; impressions: number; bySite: Record<string, number> };
export type Impressions = { weeks: ImpressionWeek[]; from: string; through: string | null };

const COUNTED: ChannelSource[] = SOURCES.filter((source) => source !== "google-ai");

function sharedSpan(report: ChannelReport): { from: string; through: string | null } {
  let from = report.from;
  let through: string | null = null;
  for (const source of COUNTED) {
    const days = report.days.filter((d) => d.source === source).map((d) => d.day);
    if (!days.length) continue;
    days.sort();
    const last = days[days.length - 1];
    if (weekOf(days[0]) > from) from = days[0];
    if (through === null || last < through) through = last;
  }
  return { from, through };
}

export function impressionWeeks(report: ChannelReport): Impressions {
  const byWeek = new Map<string, ImpressionWeek>();
  for (const { source, site, day, impressions } of report.days) {
    if (!COUNTED.includes(source)) continue;
    const week = weekOf(day);
    const was = byWeek.get(week) ?? { week, impressions: 0, bySite: {} };
    was.impressions += impressions;
    was.bySite[site] = (was.bySite[site] ?? 0) + impressions;
    byWeek.set(week, was);
  }
  return {
    weeks: [...byWeek.values()].sort((a, b) => a.week.localeCompare(b.week)),
    ...sharedSpan(report),
  };
}
